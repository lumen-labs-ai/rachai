from typing import Annotated, Any

from fastapi import Depends
from sqlalchemy.orm import Session

from app.db import get_session
from app.schemas.errors import ErrorResponse

SessionDep = Annotated[Session, Depends(get_session)]


def error_docs(*status_codes: int) -> dict[int | str, dict[str, Any]]:
    """Respostas de erro mostradas em `/docs`."""
    return {status_code: {"model": ErrorResponse} for status_code in status_codes}
