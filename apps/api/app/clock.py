from datetime import UTC, datetime


def utcnow() -> datetime:
    """A hora usada para criar e vencer sessões. Os testes trocam esta função."""
    return datetime.now(UTC)
