import { useEffect } from 'react'
import { NavLink, Outlet, useMatch, useNavigate, useParams } from 'react-router'
import { isGroupNotFound } from '../api/errors'
import { useGroupCache, useGroups, useParticipants } from '../api/queries'
import { BackLink } from '../components/BackLink'
import { ConfirmationProvider } from '../components/ConfirmationProvider'
import { GroupActions } from '../components/GroupActions'
import { styles } from '../components/styles'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import type { GroupContext } from './groupContext'

/** O grupo não existe, ou a conta não tem acesso: avisa na lista de grupos. */
function GroupGone({ groupId }: { groupId: string }) {
  const navigate = useNavigate()
  const { forget } = useGroupCache(groupId)

  useEffect(() => {
    void navigate('/', { replace: true, state: { notice: 'group_not_found' } })
    forget()
    // Só uma vez, ao descobrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <p role="status">Grupo não encontrado.</p>
}

function GroupDetails({ groupId }: { groupId: string }) {
  // Não há rota para um grupo só: o nome vem da lista de grupos.
  const groups = useGroups()
  // As duas seções usam os participantes, e é por eles que se sabe se o grupo existe.
  const participants = useParticipants(groupId)
  const onExpenses = useMatch('/grupos/:groupId/despesas') !== null
  const onBalances = useMatch('/grupos/:groupId/saldos') !== null
  const onMembers = useMatch('/grupos/:groupId/membros') !== null
  const section = onExpenses
    ? 'Despesas'
    : onBalances
      ? 'Saldos'
      : onMembers
        ? 'Membros'
        : null

  const notFound = isGroupNotFound(participants.error)
  const group = groups.data?.find((item) => item.id === groupId)
  const name = group?.name
  const title = name ?? (groups.isFetching ? 'Carregando grupo…' : 'Grupo')
  useDocumentTitle(section ? `${section} · ${title}` : title)

  if (notFound) return <GroupGone groupId={groupId} />

  return (
    // Uma confirmação por vez no grupo inteiro.
    <ConfirmationProvider>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <BackLink />
          <h1 className="text-2xl font-bold wrap-anywhere">{title}</h1>
        </div>

        {group?.role === 'owner' && <GroupActions group={group} />}

        <nav aria-label="Seções do grupo" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <NavLink to="." end className={styles.tab}>
            Participantes
          </NavLink>
          <NavLink to="despesas" className={styles.tab}>
            Despesas
          </NavLink>
          <NavLink to="saldos" className={styles.tab}>
            Saldos
          </NavLink>
          <NavLink to="membros" className={styles.tab}>
            Membros
          </NavLink>
        </nav>

        <Outlet context={{ groupId } satisfies GroupContext} />
      </div>
    </ConfirmationProvider>
  )
}

export function GroupPage() {
  // A API devolve os identificadores em minúsculas.
  const groupId = (useParams().groupId ?? '').toLowerCase()
  // `key`: ao trocar de grupo, os formulários e os erros começam do zero.
  return <GroupDetails key={groupId} groupId={groupId} />
}
