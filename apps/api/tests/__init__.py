"""Testes da API."""

import os

# A lista de origens é lida quando a aplicação é importada. Os testes não dependem do valor do
# ambiente em que rodam (o modo celular, por exemplo, acrescenta o IP da rede).
os.environ["CORS_ORIGINS"] = "http://localhost:5173"
