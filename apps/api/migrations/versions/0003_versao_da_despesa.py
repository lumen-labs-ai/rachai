"""Adiciona a versão da despesa, para o controle de edições simultâneas.

Revision ID: 0003
Revises: 0002
Create Date: 2026-11-28
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # O padrão do banco preenche com 1 as despesas que já existem.
    op.add_column(
        "expenses", sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False)
    )
    op.create_check_constraint(op.f("ck_expenses_version_positive"), "expenses", "version >= 1")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_expenses_version_positive"), "expenses", type_="check")
    op.drop_column("expenses", "version")
