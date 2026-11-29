import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useCreateGroup, useForgetGroup, useGroups } from '../api/queries'
import { NameForm } from '../components/NameForm'
import { QueryList } from '../components/QueryList'
import { styles } from '../components/styles'
import { formatDateTime } from '../lib/dates'
import { GROUP_NAME_MAX } from '../lib/names'
import { useDocumentTitle } from '../lib/useDocumentTitle'

/** Aviso trazido por quem levou até a lista: grupo sem acesso ou saída de um grupo. */
function Arrival() {
  const location = useLocation()
  const navigate = useNavigate()
  const [arrival] = useState(
    () => location.state as { notice?: string; name?: string; groupId?: string } | null,
  )
  const forgetGroup = useForgetGroup()

  useEffect(() => {
    if (!arrival) return
    if (arrival.groupId) forgetGroup(arrival.groupId)
    // O aviso aparece uma vez: não volta ao recarregar a página.
    void navigate('.', { replace: true, state: null })
  }, [arrival, navigate, forgetGroup])

  if (arrival?.notice === 'group_not_found') {
    return (
      <p role="alert" className="rounded-lg border border-red-700 bg-red-50 p-3 text-sm font-medium text-red-800">
        Grupo não encontrado. Ele não existe ou você não tem acesso a ele.
      </p>
    )
  }
  if (arrival?.notice === 'left' || arrival?.notice === 'deleted') {
    const name = arrival.name ? ` “${arrival.name}”` : ''
    return (
      <p role="status" className="rounded-lg border border-emerald-700 bg-emerald-50 p-3 text-sm font-medium wrap-anywhere text-emerald-900">
        {arrival.notice === 'left' ? `Você saiu do grupo${name}.` : `Grupo${name} excluído.`}
      </p>
    )
  }
  return null
}

export function GroupsPage() {
  useDocumentTitle('Grupos')
  const groups = useGroups()
  const createGroup = useCreateGroup()

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Grupos</h1>
      <Arrival />

      <NameForm
        label="Nome do novo grupo"
        submitLabel="Criar grupo"
        pendingLabel="Criando…"
        requiredMessage="Digite o nome do grupo."
        maxChars={GROUP_NAME_MAX}
        successMessage={(name) => `Grupo “${name}” criado.`}
        mutation={createGroup}
      />

      <section aria-labelledby="groups-title" className="flex flex-col gap-3">
        <h2 id="groups-title" className="text-lg font-semibold">
          Seus grupos
        </h2>
        <QueryList
          query={groups}
          loadingMessage="Carregando grupos…"
          emptyMessage="Nenhum grupo ainda. Crie o primeiro pelo campo acima."
        >
          {(items) => (
            <ul aria-labelledby="groups-title" className="flex flex-col gap-2">
              {items.map((group) => (
                <li key={group.id}>
                  <Link
                    to={`/grupos/${group.id}`}
                    className={`flex min-h-14 flex-col justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 hover:border-emerald-700 ${styles.focusRing}`}
                  >
                    <span className="font-semibold wrap-anywhere">{group.name}</span>
                    {/* Nomes podem se repetir: a data ajuda a diferenciar. */}
                    <span className="text-sm text-slate-600">
                      {group.role === 'owner' ? 'Você é o dono' : 'Você é membro'} · criado em{' '}
                      {formatDateTime(group.created_at)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </QueryList>
      </section>
    </div>
  )
}
