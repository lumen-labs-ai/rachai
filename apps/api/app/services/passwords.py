"""Senhas, somente como hash Argon2id (ADR 0008)."""

import secrets

from argon2 import PasswordHasher, Type
from argon2.exceptions import VerifyMismatchError

# O mínimo recomendado pela OWASP: 19 MiB, 2 iterações, paralelismo 1.
_hasher = PasswordHasher(time_cost=2, memory_cost=19_456, parallelism=1, type=Type.ID)

# Conferido quando não há conta, para o tempo não revelar se o e-mail existe.
_FAKE_HASH = _hasher.hash(secrets.token_urlsafe(32))


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, stored_hash: str | None) -> bool:
    """Faz o mesmo cálculo com ou sem conta; sem conta, a resposta é sempre `False`."""
    # `surrogatepass`: um surrogate solto no login é só uma senha errada, e não uma falha.
    secret = password.encode("utf-8", "surrogatepass")
    try:
        _hasher.verify(stored_hash or _FAKE_HASH, secret)
    except VerifyMismatchError:
        return False
    return stored_hash is not None


def needs_rehash(stored_hash: str) -> bool:
    """`True` se os parâmetros mudaram desde que o hash foi gravado."""
    return _hasher.check_needs_rehash(stored_hash)
