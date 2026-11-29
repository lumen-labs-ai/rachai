"""Regras para nomes de grupo e de participante (docs/api.md, "Regras para nomes")."""

import re
import unicodedata

from pydantic_core import PydanticCustomError

# Espaços em branco do Unicode (propriedade White_Space). `str.split()` não serve: ele também
# trata U+001C a U+001F como espaço, e esses são caracteres de controle que devem ser recusados.
_WHITESPACE_RUN = re.compile(
    "[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+"
)

# Limite do texto do jeito que chega, contando espaços (docs/api.md, "Texto bruto").
RAW_TEXT_MAX_LENGTH = 1000

_ZERO_WIDTH_JOINER = "\u200d"
_EMOJI_VARIATION_SELECTOR = "\ufe0f"
_COMBINING_KEYCAP = "\u20e3"
_KEYCAP_BASES = frozenset("#*0123456789")

# Seletores de variação e invisíveis que não estão nas categorias C.
_INVISIBLE_RANGES = (
    (0x034F, 0x034F),
    (0x115F, 0x1160),
    (0x17B4, 0x17B5),
    (0x180B, 0x180D),
    (0x180F, 0x180F),
    (0x2800, 0x2800),
    (0x3164, 0x3164),
    (0xFE00, 0xFE0F),
    (0xFFA0, 0xFFA0),
    (0xE0100, 0xE01EF),
)


def _is_allowed(name: str, index: int) -> bool:
    char = name[index]
    previous = name[index - 1] if index > 0 else ""
    following = name[index + 1] if index + 1 < len(name) else ""

    # U+200D só dentro de um emoji composto.
    if char == _ZERO_WIDTH_JOINER:
        if not previous or not following:
            return False
        joins_previous = previous == _EMOJI_VARIATION_SELECTOR or unicodedata.category(
            previous
        ) in ("So", "Sk")
        return joins_previous and unicodedata.category(following) in ("So", "Sm")

    # U+FE0F só depois de um símbolo ou pontuação a partir de U+00A9, ou em tecla numérica.
    if char == _EMOJI_VARIATION_SELECTOR:
        if not previous:
            return False
        if previous in _KEYCAP_BASES:
            return following == _COMBINING_KEYCAP
        return ord(previous) >= 0x00A9 and unicodedata.category(previous)[0] in "SP"

    if unicodedata.category(char).startswith("C"):
        return False
    return not any(start <= ord(char) <= end for start, end in _INVISIBLE_RANGES)


def normalize_name(value: object, max_length: int, subject: str = "O nome") -> str:
    """Valida e normaliza um nome, na ordem definida no contrato.

    `subject` é como o campo aparece nas mensagens de erro, com o artigo: a descrição da
    despesa segue as mesmas regras.
    """

    def invalid_characters() -> PydanticCustomError:
        return PydanticCustomError(
            "invalid_characters", f"{subject} tem caracteres não permitidos."
        )

    def required() -> PydanticCustomError:
        return PydanticCustomError("required", f"Informe {subject.lower()}.")

    def too_long() -> PydanticCustomError:
        # Sempre o limite do campo, também no texto bruto: é o número que a pessoa precisa saber.
        return PydanticCustomError(
            "too_long", f"{subject} pode ter no máximo {max_length} caracteres."
        )

    if value is None:
        raise required()
    if not isinstance(value, str):
        raise PydanticCustomError("invalid_type", f"{subject} precisa ser um texto.")
    # Antes de qualquer trabalho sobre o texto, para o custo da validação ter um teto.
    if len(value) > RAW_TEXT_MAX_LENGTH:
        raise too_long()

    name = unicodedata.normalize("NFC", value)
    # Depois da troca, só pode sobrar o espaço comum nas pontas.
    name = _WHITESPACE_RUN.sub(" ", name).strip(" ")

    if not all(_is_allowed(name, index) for index in range(len(name))):
        raise invalid_characters()
    if not name:
        raise required()
    if not any(unicodedata.category(char)[0] in "LNPS" for char in name):
        raise invalid_characters()
    if len(name) > max_length:  # `len` conta code points, como o contrato pede
        raise too_long()
    return name
