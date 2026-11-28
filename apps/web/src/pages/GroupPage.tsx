import { useParams } from 'react-router'
import { isGroupNotFound } from '../api/errors'
import { useAddParticipant, useGroups, useParticipants } from '../api/queries'
import { BackLink } from '../components/BackLink'
import { NameForm } from '../components/NameForm'
import { QueryList } from '../components/QueryList'
import { PARTICIPANT_NAME_MAX } from '../lib/names'
import { useDocumentTitle } from '../lib/useDocumentTitle'

function GroupDetails({ groupId }: { groupId: string }) {
  // Não há rota para um grupo só: o nome vem da lista de grupos.
  const groups = useGroups()
  const participants = useParticipants(groupId)
  const addParticipant = useAddParticipant(groupId)

  const notFound = isGroupNotFound(participants.error) || isGroupNotFound(addParticipant.error)
  const name = groups.data?.find((group) => group.id === groupId)?.name
  const title = notFound
    ? 'Grupo não encontrado'
    : (name ?? (groups.isFetching ? 'Carregando grupo…' : 'Grupo'))
  useDocumentTitle(title)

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

      <NameForm
        label="Nome do participante"
        submitLabel="Adicionar"
        pendingLabel="Adicionando…"
        requiredMessage="Digite o nome do participante."
        maxChars={PARTICIPANT_NAME_MAX}
        successMessage={(added) => `“${added}” entrou no grupo.`}
        mutation={addParticipant}
      />

      <section aria-labelledby="participants-title" className="flex flex-col gap-3">
        <h2 id="participants-title" className="text-lg font-semibold">
          Participantes{participants.data ? ` (${participants.data.length})` : ''}
        </h2>
        <QueryList
          query={participants}
          loadingMessage="Carregando participantes…"
          emptyMessage="Ninguém no grupo ainda. Adicione a primeira pessoa pelo campo acima."
        >
          {(items) => (
            <ul
              aria-labelledby="participants-title"
              className="divide-y divide-slate-200 rounded-lg border border-slate-300 bg-white"
            >
              {items.map((participant) => (
                <li key={participant.id} className="px-4 py-3 wrap-anywhere">
                  {participant.name}
                </li>
              ))}
            </ul>
          )}
        </QueryList>
      </section>
    </div>
  )
}

export function GroupPage() {
  const { groupId = '' } = useParams()
  // `key`: ao trocar de grupo, o formulário e os erros começam do zero.
  return <GroupDetails key={groupId} groupId={groupId} />
}
