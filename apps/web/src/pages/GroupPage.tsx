import { NavLink, Outlet, useMatch, useParams } from 'react-router'
import { isGroupNotFound } from '../api/errors'
import { useGroups, useParticipants } from '../api/queries'
import { BackLink } from '../components/BackLink'
import { styles } from '../components/styles'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import type { GroupContext } from './groupContext'

function GroupDetails({ groupId }: { groupId: string }) {
  // Não há rota para um grupo só: o nome vem da lista de grupos.
  const groups = useGroups()
  // As duas seções usam os participantes, e é por eles que se sabe se o grupo existe.
  const participants = useParticipants(groupId)
  const onExpenses = useMatch('/grupos/:groupId/despesas') !== null
  const onBalances = useMatch('/grupos/:groupId/saldos') !== null
  const section = onExpenses ? 'Despesas' : onBalances ? 'Saldos' : null

  const notFound = isGroupNotFound(participants.error)
  const name = groups.data?.find((group) => group.id === groupId)?.name
  const title = notFound
    ? 'Grupo não encontrado'
    : (name ?? (groups.isFetching ? 'Carregando grupo…' : 'Grupo'))
  useDocumentTitle(section && !notFound ? `${section} · ${title}` : title)

  if (notFound) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p role="alert">Este grupo não existe. Confira o endereço ou escolha outro na lista.</p>
        <BackLink />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <BackLink />
        <h1 className="text-2xl font-bold wrap-anywhere">{title}</h1>
      </div>

      <nav aria-label="Seções do grupo" className="flex flex-wrap gap-2">
        <NavLink to="." end className={styles.tab}>
          Participantes
        </NavLink>
        <NavLink to="despesas" className={styles.tab}>
          Despesas
        </NavLink>
        <NavLink to="saldos" className={styles.tab}>
          Saldos
        </NavLink>
      </nav>

      <Outlet context={{ groupId } satisfies GroupContext} />
    </div>
  )
}

export function GroupPage() {
  // A API devolve os identificadores em minúsculas.
  const groupId = (useParams().groupId ?? '').toLowerCase()
  // `key`: ao trocar de grupo, os formulários e os erros começam do zero.
  return <GroupDetails key={groupId} groupId={groupId} />
}
