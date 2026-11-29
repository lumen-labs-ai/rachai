"""O único lugar que confere o acesso a um grupo (ADR 0009).

Nenhuma rota abaixo de `/groups/{group_id}` busca o grupo por outro caminho.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from app.errors import GroupNotFoundError, OwnerRequiredError
from app.models import OWNER, Group, GroupMember


@dataclass(frozen=True)
class GroupAccess:
    """Quem pede e sobre qual grupo.

    A consulta só acontece quando o serviço chama `find`: assim os erros de formato (`400`)
    vêm antes do `404`, e quem lê um retrato único do banco pode defini-lo antes.
    """

    group_id: uuid.UUID
    user_id: uuid.UUID

    def find(self, session: Session) -> tuple[Group, str]:
        """O grupo e o papel da conta. Grupo sem acesso responde como grupo que não existe."""
        row = session.execute(
            select(Group, GroupMember.role)
            .join(
                GroupMember,
                and_(GroupMember.group_id == Group.id, GroupMember.user_id == self.user_id),
            )
            .where(Group.id == self.group_id)
        ).one_or_none()
        if row is None:
            raise GroupNotFoundError
        return row.Group, row.role

    def require_owner(self, session: Session) -> None:
        _, role = self.find(session)
        if role != OWNER:
            raise OwnerRequiredError
