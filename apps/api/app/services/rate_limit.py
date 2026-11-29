"""Limite de tentativas em janela móvel, na memória da API (docs/api.md; ADR 0008).

Vale para um processo só e zera quando ele reinicia.
"""

import math
import threading
import time
from collections import deque
from collections.abc import Callable, Hashable
from dataclasses import dataclass

from app.errors import TooManyAttemptsError


@dataclass(frozen=True)
class Rule:
    limit: int
    window_seconds: int


LOGIN_BY_EMAIL_AND_IP = Rule(limit=5, window_seconds=15 * 60)
LOGIN_BY_IP = Rule(limit=50, window_seconds=15 * 60)
REGISTER_BY_IP = Rule(limit=20, window_seconds=60 * 60)
ADD_MEMBER_BY_ACCOUNT = Rule(limit=30, window_seconds=60 * 60)

_LONGEST_WINDOW = 60 * 60
_SWEEP_EVERY = 60


@dataclass(frozen=True)
class Attempt:
    """Uma tentativa contada, que pode ser retirada da contagem."""

    keys: tuple[Hashable, ...]
    at: float


class RateLimiter:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self._lock = threading.Lock()
        self._attempts: dict[Hashable, deque[float]] = {}
        self._last_sweep = -math.inf

    def count(self, *checks: tuple[Hashable, Rule]) -> Attempt:
        """Conta a tentativa em todas as chaves, ou recusa sem contar em nenhuma.

        Conferir e contar acontecem juntos, sob a trava: tentativas simultâneas não passam
        do limite. Levanta `TooManyAttemptsError`.
        """
        with self._lock:
            now = self.clock()
            self._sweep(now)
            wait = 0.0
            for key, rule in checks:
                attempts = self._attempts.get(key)
                if attempts is None:
                    continue
                while attempts and now - attempts[0] >= rule.window_seconds:
                    attempts.popleft()
                if len(attempts) >= rule.limit:
                    freed_at = attempts[len(attempts) - rule.limit] + rule.window_seconds
                    wait = max(wait, freed_at - now)
            if wait > 0:
                raise TooManyAttemptsError(retry_after=max(1, math.ceil(wait)))
            for key, _ in checks:
                self._attempts.setdefault(key, deque()).append(now)
            return Attempt(tuple(key for key, _ in checks), now)

    def undo(self, attempt: Attempt, key: Hashable) -> None:
        """Retira uma tentativa de uma chave, como um login que deu certo."""
        with self._lock:
            attempts = self._attempts.get(key)
            if attempts and attempt.at in attempts:
                attempts.remove(attempt.at)

    def reset(self, key: Hashable) -> None:
        with self._lock:
            self._attempts.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._attempts.clear()
            self._last_sweep = -math.inf

    def _sweep(self, now: float) -> None:
        """Descarta chaves paradas, para a memória não crescer sem fim."""
        if now - self._last_sweep < _SWEEP_EVERY:
            return
        self._last_sweep = now
        stale = [
            key
            for key, attempts in self._attempts.items()
            if not attempts or now - attempts[-1] >= _LONGEST_WINDOW
        ]
        for key in stale:
            del self._attempts[key]


limiter = RateLimiter()
