"""Configuração que vem do ambiente."""

import os

# Origens do front em dev. Padrão: o web do docker-compose em localhost:5173.
DEFAULT_CORS_ORIGINS = "http://localhost:5173"

# Endereços da própria API aceitos na conferência de origem, para `/docs` funcionar. A lista é
# fixa de propósito: o cabeçalho `Host` é escolhido por quem faz a requisição.
LOCAL_API_ORIGINS = frozenset({"http://localhost:8000", "http://127.0.0.1:8000"})


def cors_origins() -> list[str]:
    value = os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS)
    origins = [origin.strip() for origin in value.split(",") if origin.strip()]
    if any("*" in origin for origin in origins):
        # Com cookies, `*` deixaria qualquer site agir em nome de quem está logado.
        raise RuntimeError("CORS_ORIGINS não aceita '*': liste cada origem.")
    return origins


def session_cookie_secure() -> bool:
    """`Secure` vem por padrão; só `SESSION_COOKIE_SECURE=false` (HTTP local) o omite."""
    return os.getenv("SESSION_COOKIE_SECURE", "true").strip().lower() != "false"
