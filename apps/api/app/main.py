import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Origens do front em dev. Padrão: o web do docker-compose em localhost:5173.
DEFAULT_CORS_ORIGINS = "http://localhost:5173"

app = FastAPI(title="Rachaí API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS).split(",")
        if origin.strip()
    ],
    allow_methods=["GET"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
