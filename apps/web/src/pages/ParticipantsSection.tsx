import { useAddParticipant, useGroups, useParticipants } from '../api/queries'
import { NameForm } from '../components/NameForm'
import { Notice } from '../components/Notice'
import { ParticipantRow } from '../components/ParticipantRow'
import { QueryList } from '../components/QueryList'
import { styles } from '../components/styles'
import { useNotice } from '../components/useNotice'
import { PARTICIPANT_NAME_MAX } from '../lib/names'
import { useGroupContext } from './groupContext'

export function ParticipantsSection() {
  const { groupId } = useGroupContext()
  const participants = useParticipants(groupId)
  const addParticipant = useAddParticipant(groupId)
  const owner = useGroups().data?.find((group) => group.id === groupId)?.role === 'owner'
  const { notice, show, fail, clear } = useNotice()

  return (
    <div className="flex flex-col gap-6">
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
        <Notice notice={notice} />
        <QueryList
          query={participants}
          loadingMessage="Carregando participantes…"
          emptyMessage="Ninguém no grupo ainda. Adicione a primeira pessoa pelo campo acima."
        >
          {(items) => (
            <ul
              aria-labelledby="participants-title"
              className={`divide-y divide-slate-200 ${styles.card}`}
            >
              {items.map((participant) =>
                owner ? (
                  <ParticipantRow
                    key={participant.id}
                    groupId={groupId}
                    participant={participant}
                    onFinished={(message, failed) => (failed ? fail : show)(message)}
                    onOpen={clear}
                  />
                ) : (
                  <li key={participant.id} className="px-4 py-3 wrap-anywhere">
                    {participant.name}
                  </li>
                ),
              )}
            </ul>
          )}
        </QueryList>
      </section>
    </div>
  )
}
