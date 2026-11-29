from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import LOCAL_API_ORIGINS, cors_origins
from app.errors import InternalErrorMiddleware, register_error_handlers
from app.limits import BodySizeLimitMiddleware
from app.middleware import NoStoreMiddleware, OriginCheckMiddleware
from app.openapi import use_contract_openapi
from app.routers import auth, balances, expenses, groups, members, participants, payments

# Falha na subida se a configuração for insegura.
CORS_ORIGINS = cors_origins()

# redirect_slashes=False: o contrato não tem barra no final, e essa URL responde 404.
app = FastAPI(title="Rachaí API", version="0.1.0", redirect_slashes=False)

register_error_handlers(app)

# A ordem importa: o último adicionado fica por fora. De fora para dentro: sem cache, CORS
# (para a tela ler qualquer erro), 500, tamanho do corpo (413) e origem (403).
app.add_middleware(OriginCheckMiddleware, allowed_origins=LOCAL_API_ORIGINS.union(CORS_ORIGINS))
app.add_middleware(BodySizeLimitMiddleware)
app.add_middleware(InternalErrorMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["*"],
    expose_headers=["Retry-After"],
)
app.add_middleware(NoStoreMiddleware)

app.include_router(auth.router)
app.include_router(groups.router)
app.include_router(members.router)
app.include_router(participants.router)
app.include_router(expenses.router)
app.include_router(balances.router)
app.include_router(payments.router)
use_contract_openapi(app)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
