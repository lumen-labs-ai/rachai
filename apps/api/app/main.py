import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.errors import InternalErrorMiddleware, register_error_handlers
from app.limits import BodySizeLimitMiddleware
from app.openapi import use_contract_openapi
from app.routers import balances, expenses, groups, participants

# Origens do front em dev. Padrão: o web do docker-compose em localhost:5173.
DEFAULT_CORS_ORIGINS = "http://localhost:5173"

# redirect_slashes=False: o contrato não tem barra no final, e essa URL responde 404.
app = FastAPI(title="Rachaí API", version="0.1.0", redirect_slashes=False)

register_error_handlers(app)

# A ordem importa: o último adicionado fica por fora. Assim o 413 e o 500 também passam
# pelo CORS, e o limite de tamanho vem antes de qualquer outra verificação.
app.add_middleware(BodySizeLimitMiddleware)
app.add_middleware(InternalErrorMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS).split(",")
        if origin.strip()
    ],
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["*"],
)

app.include_router(groups.router)
app.include_router(participants.router)
app.include_router(expenses.router)
app.include_router(balances.router)
use_contract_openapi(app)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
