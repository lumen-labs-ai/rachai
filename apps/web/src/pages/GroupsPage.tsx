import { Link } from 'react-router'
import { useCreateGroup, useGroups } from '../api/queries'
import { NameForm } from '../components/NameForm'
import { QueryList } from '../components/QueryList'
import { styles } from '../components/styles'
import { formatDateTime } from '../lib/dates'
import { GROUP_NAME_MAX } from '../lib/names'
import { useDocumentTitle } from '../lib/useDocumentTitle'

export function GroupsPage() {
  useDocumentTitle('Grupos')
  const groups = useGroups()
  const createGroup = useCreateGroup()

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Grupos</h1>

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
          Todos os grupos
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
                      Criado em {formatDateTime(group.created_at)}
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
