"""Cria os pagamentos e a marca de grupo excluído.

Só acrescenta: nenhum dado existente muda, e os grupos que já existem continuam ativos.

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | Sequence[str] | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("groups", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "payments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("from_participant_id", sa.Uuid(), nullable=False),
        sa.Column("to_participant_id", sa.Uuid(), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("canceled_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "amount_cents BETWEEN 1 AND 100000000", name=op.f("ck_payments_amount_cents_range")
        ),
        sa.CheckConstraint(
            "from_participant_id <> to_participant_id",
            name=op.f("ck_payments_different_participants"),
        ),
        sa.ForeignKeyConstraint(
            ["group_id"], ["groups.id"], name=op.f("fk_payments_group_id_groups")
        ),
        sa.ForeignKeyConstraint(
            ["from_participant_id"],
            ["participants.id"],
            name=op.f("fk_payments_from_participant_id_participants"),
        ),
        sa.ForeignKeyConstraint(
            ["to_participant_id"],
            ["participants.id"],
            name=op.f("fk_payments_to_participant_id_participants"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payments")),
    )
    op.create_index("ix_payments_group_id_created_at", "payments", ["group_id", "created_at"])


def downgrade() -> None:
    # Voltar apaga os pagamentos e faz os grupos excluídos reaparecerem.
    op.drop_table("payments")
    op.drop_column("groups", "deleted_at")
