"""O único lugar que confere o acesso a um grupo (ADR 0009).

Nenhuma rota abaixo de `/groups/{group_id}` busca o grupo por outro caminho. Toda escrita
dentro de um grupo começa por aqui, bloqueando a linha dele (ADR 0011).
"""

import enum
import uuid
from dataclasses import dataclass

from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from app.errors import GroupNotFoundError, OwnerRequiredError
from app.models import OWNER, Group, GroupMember


class GroupLock(enum.Enum):
    """O bloqueio da linha do grupo. Escolha o certo logo na primeira busca: pedir o
    compartilhado e depois o exclusivo causa impasse."""

    #: `FOR SHARE`: escritas que podem acontecer ao mesmo tempo umas que as outras.
    SHARED = "shared"
    #: `FOR NO KEY UPDATE`: escritas que dependem de nada mais mudar no grupo.
    EXCLUSIVE = "exclusive"


@dataclass(frozen=True)
class GroupAccess:
    """Quem pede e sobre qual grupo.

    A consulta só acontece quando o serviço chama `find`: assim os erros de formato (`400`)
    vêm antes do `404`, e quem lê um retrato único do banco pode defini-lo antes.
    """

    group_id: uuid.UUID
    user_id: uuid.UUID

    def find(self, session: Session, lock: GroupLock | None = None) -> tuple[Group, str]:
        """O grupo e o papel da conta.

        Grupo excluído ou sem acesso responde como grupo que não existe. Com `lock`, quem
        espera uma exclusão terminar também recebe esse `404`.
        """
        query = (
            select(Group, GroupMember.role)
            .join(
                GroupMember,
                and_(GroupMember.group_id == Group.id, GroupMember.user_id == self.user_id),
            )
            .where(Group.id == self.group_id, Group.deleted_at.is_(None))
        )
        if lock is GroupLock.SHARED:
            query = query.with_for_update(read=True, of=Group)
        elif lock is GroupLock.EXCLUSIVE:
            query = query.with_for_update(key_share=True, of=Group)
        row = session.execute(query).one_or_none()
        if row is None:
            raise GroupNotFoundError
        return row.Group, row.role

    def require_owner(self, session: Session, lock: GroupLock | None = None) -> Group:
        group, role = self.find(session, lock)
        if role != OWNER:
            raise OwnerRequiredError
        return group
