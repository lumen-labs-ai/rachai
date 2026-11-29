"""Limite de tamanho do corpo da requisição (docs/api.md, "Limites de tamanho"; ADR 0007)."""

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.errors import error_response

MAX_BODY_BYTES = 65_536


def _declares_too_much(scope: Scope) -> bool:
    for name, value in scope["headers"]:
        if name == b"content-length" and value.isdigit():
            digits = value.lstrip(b"0") or b"0"
            # Compara o tamanho do texto antes: um número enorme nem precisa ser lido.
            if len(digits) > len(str(MAX_BODY_BYTES)) or int(digits) > MAX_BODY_BYTES:
                return True
    return False


async def _refuse(scope: Scope, receive: Receive, send: Send) -> None:
    response = error_response(
        413,
        "payload_too_large",
        "A requisição é grande demais.",
        # O resto do corpo não será lido: a conexão não pode ser reaproveitada.
        headers={"connection": "close"},
    )
    await response(scope, receive, send)


class BodySizeLimitMiddleware:
    """Responde `413` antes de qualquer outra verificação quando o corpo passa do limite.

    Com `Content-Length` acima do limite, responde sem ler o corpo. Sem ele (envio em
    partes), conta os bytes e para de ler assim que passa. O corpo aceito, de no máximo
    `MAX_BODY_BYTES`, é entregue inteiro à aplicação.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        if _declares_too_much(scope):
            await _refuse(scope, receive, send)
            return

        body = bytearray()
        more_body = True
        while more_body:
            message = await receive()
            if message["type"] != "http.request":  # o cliente desistiu no meio do envio
                return
            body += message.get("body", b"")
            if len(body) > MAX_BODY_BYTES:
                await _refuse(scope, receive, send)
                return
            more_body = message.get("more_body", False)

        delivered = False

        async def replay() -> Message:
            nonlocal delivered
            if delivered:
                return await receive()
            delivered = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        await self.app(scope, replay, send)
