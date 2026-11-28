from typing import Any

from fastapi import FastAPI


def use_contract_openapi(app: FastAPI) -> None:
    """Tira de `/docs` o `422` que o FastAPI acrescenta sozinho: nesta API ele é `400`."""
    generate = app.openapi

    def openapi() -> dict[str, Any]:
        schema = generate()  # o FastAPI guarda o resultado; remover de novo não muda nada
        for operations in schema["paths"].values():
            for operation in operations.values():
                operation["responses"].pop("422", None)
        for name in ("HTTPValidationError", "ValidationError"):
            schema.get("components", {}).get("schemas", {}).pop(name, None)
        return schema

    app.openapi = openapi
