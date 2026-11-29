"""Cria as tabelas de despesas e das partes de cada pessoa.

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-28
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | Sequence[str] | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "expenses",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("paid_by_id", sa.Uuid(), nullable=False),
        sa.Column("description", sa.String(length=100), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("description <> ''", name=op.f("ck_expenses_description_not_empty")),
        sa.CheckConstraint(
            "amount_cents BETWEEN 1 AND 100000000", name=op.f("ck_expenses_amount_cents_range")
        ),
        sa.ForeignKeyConstraint(
            ["group_id"], ["groups.id"], name=op.f("fk_expenses_group_id_groups")
        ),
        sa.ForeignKeyConstraint(
            ["paid_by_id"], ["participants.id"], name=op.f("fk_expenses_paid_by_id_participants")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_expenses")),
    )
    op.create_index("ix_expenses_group_id_created_at", "expenses", ["group_id", "created_at"])
    op.create_table(
        "expense_shares",
        sa.Column("expense_id", sa.Uuid(), nullable=False),
        sa.Column("participant_id", sa.Uuid(), nullable=False),
        sa.Column("share_cents", sa.BigInteger(), nullable=False),
        sa.CheckConstraint(
            "share_cents >= 0", name=op.f("ck_expense_shares_share_cents_not_negative")
        ),
        sa.ForeignKeyConstraint(
            ["expense_id"], ["expenses.id"], name=op.f("fk_expense_shares_expense_id_expenses")
        ),
        sa.ForeignKeyConstraint(
            ["participant_id"],
            ["participants.id"],
            name=op.f("fk_expense_shares_participant_id_participants"),
        ),
        sa.PrimaryKeyConstraint("expense_id", "participant_id", name=op.f("pk_expense_shares")),
    )


def downgrade() -> None:
    op.drop_table("expense_shares")
    op.drop_index("ix_expenses_group_id_created_at", table_name="expenses")
    op.drop_table("expenses")
