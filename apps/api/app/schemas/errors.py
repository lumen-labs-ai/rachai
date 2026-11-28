from pydantic import BaseModel


class FieldError(BaseModel):
    field: str
    code: str
    message: str


class ErrorDetail(BaseModel):
    code: str
    message: str
    fields: list[FieldError]


class ErrorResponse(BaseModel):
    error: ErrorDetail
