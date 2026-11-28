"""Regras para nomes, sem banco. Os caracteres invisíveis aparecem sempre como escape."""

import pytest
from pydantic_core import PydanticCustomError

from app.schemas.names import normalize_name


def error_code(value: object, max_length: int = 80) -> str:
    with pytest.raises(PydanticCustomError) as error:
        normalize_name(value, max_length)
    return error.value.type


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Ana", "Ana"),
        ("  Ana  ", "Ana"),
        ("Ana    Maria", "Ana Maria"),
        ("\t Ana \r\n\t Maria \n", "Ana Maria"),
        # Outros espaços do Unicode: sem quebra, ideográfico, fino, de linha e NEL.
        ("\u00a0Ana\u3000\u2009Maria\u2028", "Ana Maria"),
        ("Ana\u0085Maria", "Ana Maria"),
        # NFC: letra seguida do acento combinante vira um caractere só.
        ("João", "João"),
        ("José", "José"),
        ("R2-D2", "R2-D2"),
        ("!!!", "!!!"),
        ("42", "42"),
        ("\U0001f389", "\U0001f389"),
        ("Straße", "Straße"),
        ("李雷", "李雷"),
    ],
)
def test_normalizes_valid_names(raw: str, expected: str) -> None:
    assert normalize_name(raw, 80) == expected


@pytest.mark.parametrize(
    "name",
    [
        "Ana \U0001f469\u200d\U0001f4bb",  # exemplo do contrato: emoji composto
        "Ana ❤\ufe0f",  # exemplo do contrato: U+FE0F depois de símbolo
        "\U0001f469\U0001f3fd\u200d\U0001f4bb",  # U+200D depois de tom de pele (Sk)
        "\U0001f3f3\ufe0f\u200d\U0001f308",  # U+200D depois de U+FE0F
        "\U0001f468\u200d\U0001f469\u200d\U0001f467",  # família, com dois U+200D
        "\U0001f469\u200d➕",  # o seguinte é Sm
        "©\ufe0f",  # menor valor aceito antes do U+FE0F
        "‼\ufe0f",  # U+FE0F depois de pontuação
        "1\ufe0f\u20e3",  # tecla numérica
        "#\ufe0f\u20e3",
        "*\ufe0f\u20e3",
    ],
)
def test_accepts_emoji_exceptions(name: str) -> None:
    assert normalize_name(name, 80) == name


@pytest.mark.parametrize(
    "name",
    [
        # Exemplos do contrato.
        "Ana\u200b",
        "Ana\u200d",
        "An\u00ada",
        "Ana\ufe0f",
        # U+200D fora de um emoji composto.
        "\u200dAna",
        "An\u200da",
        "\u200d",
        "\U0001f469\u200d",
        "\u200d\U0001f4bb",
        "\U0001f469\u200da",
        "a\u200d\U0001f4bb",
        "\U0001f469\u200d\u200d\U0001f4bb",
        "\U0001f469 \u200d\U0001f4bb",
        # U+FE0F fora das posições permitidas, e os outros seletores de variação.
        "\ufe0f",
        "1\ufe0f",
        "1\ufe0fa",
        "+\ufe0f",  # símbolo abaixo de U+00A9
        "!\ufe0f",
        "❤\ufe0f\ufe0f",
        "❤ \ufe0f",
        "❤︀",
        "Ana︎",
        # Controle (Cc), inclusive os que o Python trata como espaço.
        "Ana\x00",
        "Ana\x01Maria",
        "Ana\x1cMaria",
        "Ana\x1f",
        "Ana\x7f",
        "Ana\x9f",
        # Formato (Cf), surrogate (Cs), uso privado (Co) e não atribuído (Cn).
        "\ufeffAna",
        "Ana\u2060",
        "Ana\u202e",
        "Ana\u180e",
        "Ana\ud800",
        "Ana\ue000",
        "Ana\U000f0000",
        "Ana\u0378",
        "Ana\uffff",
        # Bandeira regional (Escócia): limite conhecido do contrato.
        "\U0001f3f4\U000e0067\U000e0062\U000e0073\U000e0063\U000e0074\U000e007f",
        # Invisíveis de outras categorias.
        "Ana\u034f",
        "Ana\u115f",
        "Anaᅠ",
        "Ana឴",
        "Ana឵",
        "Ana᠋",
        "Ana᠌",
        "Ana᠍",
        "Ana᠏",
        "Ana\u2800",
        "Ana\u3164",
        "Anaﾠ",
        "Ana\U000e0100",
        "Ana\U000e01ef",
    ],
)
def test_rejects_forbidden_characters(name: str) -> None:
    assert error_code(name) == "invalid_characters"


@pytest.mark.parametrize("name", ["́", "́̂", " \u20e3 "])
def test_rejects_name_without_letter_number_punctuation_or_symbol(name: str) -> None:
    assert error_code(name) == "invalid_characters"


@pytest.mark.parametrize("value", [None, "", "   ", "\t\r\n", "\u00a0\u3000"])
def test_requires_a_name(value: object) -> None:
    assert error_code(value) == "required"


@pytest.mark.parametrize("value", [123, 1.5, True, ["Ana"], {"name": "Ana"}])
def test_requires_text(value: object) -> None:
    assert error_code(value) == "invalid_type"


@pytest.mark.parametrize("max_length", [50, 80])
@pytest.mark.parametrize("char", ["a", "ã", "\U0001f389"])  # o limite conta code points
def test_limit_counts_code_points(max_length: int, char: str) -> None:
    assert normalize_name(char * max_length, max_length) == char * max_length
    assert error_code(char * (max_length + 1), max_length) == "too_long"


def test_limit_applies_after_normalization() -> None:
    decomposed = "ã" * 50  # 100 code points antes do NFC, 50 depois
    assert normalize_name(f"   {decomposed}   ", 50) == "ã" * 50
    assert normalize_name("a" * 24 + "     " + "b" * 25, 50) == "a" * 24 + " " + "b" * 25


def test_forbidden_character_is_reported_before_length() -> None:
    assert error_code("a" * 100 + "\u200b") == "invalid_characters"
