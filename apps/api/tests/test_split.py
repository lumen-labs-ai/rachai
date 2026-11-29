"""A função de divisão, sem banco."""

import pytest

from app.services.split import split_evenly


@pytest.mark.parametrize(
    ("total", "people", "expected"),
    [
        (1, 3, [1, 0, 0]),
        (1000, 3, [334, 333, 333]),
        (1001, 3, [334, 334, 333]),
        (999, 3, [333, 333, 333]),
        (100, 7, [15, 15, 14, 14, 14, 14, 14]),
        (1000, 2, [500, 500]),
        (5000, 1, [5000]),
        (2, 3, [1, 1, 0]),
        (0, 2, [0, 0]),
    ],
)
def test_splits_in_equal_parts(total: int, people: int, expected: list[int]) -> None:
    assert split_evenly(total, people) == expected


@pytest.mark.parametrize("people", [*range(1, 11), 499, 500, 501])
def test_parts_always_add_up_to_the_total(people: int) -> None:
    totals = [*range(1, 1201), 99_999, 123_456, 33_333_333, 99_999_999, 100_000_000]
    for total in totals:
        shares = split_evenly(total, people)

        assert len(shares) == people
        assert sum(shares) == total
        assert all(type(share) is int and share >= 0 for share in shares)
        assert max(shares) - min(shares) <= 1
        assert shares == sorted(shares, reverse=True)  # as sobras vão para os primeiros


@pytest.mark.parametrize(("total", "people"), [(100, 0), (100, -1), (-1, 2)])
def test_refuses_impossible_division(total: int, people: int) -> None:
    with pytest.raises(ValueError):
        split_evenly(total, people)
