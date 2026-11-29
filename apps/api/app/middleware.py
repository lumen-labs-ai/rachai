"""Conferência de origem e cabeçalhos comuns (docs/api.md, "Origem das requisições")."""

from collections.abc import Collection

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.errors import error_response

_CHANGING_METHODS = frozenset({"POST", "PUT", "DELETE"})


class OriginCheckMiddleware:
    """Recusa, com `403` e sem efeito, a mudança pedida por uma página de outra origem.

    A comparação é exata. Sem o cabeçalho `Origin` (clientes que não são navegador), não há
    conferência. O cabeçalho `Host` não é usado.
    """

    def __init__(self, app: ASGIApp, allowed_origins: Collection[str]) -> None:
        self.app = app
        self.allowed = frozenset(origin.encode("latin-1") for origin in allowed_origins)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] in _CHANGING_METHODS:
            origins = [value for name, value in scope["headers"] if name == b"origin"]
            if any(origin not in self.allowed for origin in origins):
                response = error_response(403, "origin_not_allowed", "Origem não aceita.")
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


class NoStoreMiddleware:
    """Nenhuma resposta da API pode ficar guardada em cache: há dados de cada conta."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_without_cache(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["cache-control"] = "no-store"
            await send(message)

        await self.app(scope, receive, send_without_cache)
