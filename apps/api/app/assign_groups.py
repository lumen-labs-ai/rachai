"""Entrega a uma conta os grupos criados antes do login, que ficaram sem dono.

Executado **somente à mão**: migração, subida do Compose, script e CI nunca o chamam.

    docker compose exec api python -m app.assign_groups --email conta@exemplo.com

Não apaga nada e não altera grupo que já tem dono.
"""

import argparse
import sys
import uuid
from collections.abc import Sequence

from sqlalchemy import exists, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import OWNER, Group, GroupMember
from app.schemas.auth import clean_email
from app.services.accounts import find_user_by_email


class AssignmentError(Exception):
    pass


def assign_ownerless_groups(session: Session, email: str, group_id: uuid.UUID | None = None) -> int:
    """Torna a conta dona de todos os grupos sem dono, ou de um só. Devolve quantos mudaram."""
    user = find_user_by_email(session, clean_email(email))
    if user is None:
        raise AssignmentError("Não há conta com o e-mail informado.")
    if group_id is not None and session.get(Group, group_id) is None:
        raise AssignmentError("Não há grupo com o identificador informado.")

    has_owner = exists().where(GroupMember.group_id == Group.id, GroupMember.role == OWNER)
    query = select(Group.id).where(~has_owner, Group.deleted_at.is_(None)).with_for_update()
    if group_id is not None:
        query = query.where(Group.id == group_id)
    ownerless = session.scalars(query).all()

    for target in ownerless:
        statement = insert(GroupMember).values(group_id=target, user_id=user.id, role=OWNER)
        session.execute(
            statement.on_conflict_do_update(
                index_elements=[GroupMember.group_id, GroupMember.user_id], set_={"role": OWNER}
            )
        )
    session.commit()
    return len(ownerless)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m app.assign_groups",
        description="Torna uma conta dona dos grupos que não têm dono. Não apaga nada.",
    )
    parser.add_argument("--email", required=True, help="e-mail de uma conta já cadastrada")
    parser.add_argument("--group-id", type=uuid.UUID, help="atribui somente este grupo")
    arguments = parser.parse_args(argv)

    with Session(get_engine()) as session:
        try:
            changed = assign_ownerless_groups(session, arguments.email, arguments.group_id)
        except AssignmentError as error:
            # Sem repetir o e-mail: a saída pode ir parar em um log.
            print(f"Erro: {error} Nada foi alterado.", file=sys.stderr)
            return 1
    print(f"Grupos atribuídos: {changed}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
