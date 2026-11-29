import { useEffect, useRef, useState } from 'react'
import type { Expense, Participant } from '../api/types'
import { formatDateTime } from '../lib/dates'
import { formatCents } from '../lib/money'
import { DeleteExpense } from './DeleteExpense'
import { EditExpenseForm } from './EditExpenseForm'
import { styles } from './styles'

/** Um painel aberto, com a despesa como a tela a mostrava ao abrir. */
export interface Panel {
  base: Expense
  /** Aviso sobre a despesa recarregada. */
  notice: string | null
}

type FocusTarget = 'edit' | 'delete' | 'saved'

export interface ExpenseCardProps {
  groupId: string
  expense: Expense
  participants: Participant[]
  nameOf: (id: string) => string
  /** A lista não pôde ser atualizada: não se edita nem exclui sobre dados velhos. */
  stale: boolean
  reloadParticipants: () => unknown
  /** Aviso que continua na tela depois que o cartão some. */
  onNotice: (message: string) => void
  /** A confirmação de exclusão deste cartão. Quem controla é a lista: só há uma aberta. */
  deletion: Panel | null
  /** A confirmação aberta está enviando ou recarregando: não dá para trocar de despesa. */
  deleteDisabled: boolean
  onDeletionChange: (deletion: Panel | null) => void
  onDeletionBusy: (busy: boolean) => void
}

export function ExpenseCard({
  groupId,
  expense,
  participants,
  nameOf,
  stale,
  reloadParticipants,
  onNotice,
  deletion,
  deleteDisabled,
  onDeletionChange,
  onDeletionBusy,
}: ExpenseCardProps) {
  const [editing, setEditing] = useState<Panel | null>(null)
  const [saved, setSaved] = useState('')
  const editRef = useRef<HTMLButtonElement>(null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const savedRef = useRef<HTMLParagraphElement>(null)
  const focusNext = useRef<FocusTarget | null>(null)

  // Ao fechar o painel, o foco volta para onde a pessoa estava.
  useEffect(() => {
    if (editing || deletion || !focusNext.current) return
    const refs = { edit: editRef, delete: deleteRef, saved: savedRef }
    refs[focusNext.current].current?.focus()
    focusNext.current = null
  }, [editing, deletion])

  function openEdit() {
    setSaved('')
    setEditing({ base: expense, notice: null })
  }

  function openDeletion() {
    setSaved('')
    onDeletionChange({ base: expense, notice: null })
  }

  function closeEdit(focus: 'edit' | 'saved') {
    focusNext.current = focus
    setEditing(null)
  }

  if (editing) {
    return (
      <li className={`p-4 ${styles.card}`}>
        <EditExpenseForm
          // Com outra versão, o formulário começa de novo com os dados atuais.
          key={editing.base.version}
          groupId={groupId}
          base={editing.base}
          notice={editing.notice}
          participants={participants}
          reloadParticipants={reloadParticipants}
          onSaved={() => {
            setSaved('Alterações salvas.')
            closeEdit('saved')
          }}
          onCancel={() => closeEdit('edit')}
          onGone={() =>
            onNotice(
              `A despesa “${editing.base.description}” não existe mais, então a alteração não foi salva. A lista foi atualizada.`,
            )
          }
          onReloaded={(base, notice) => setEditing({ base, notice })}
        />
      </li>
    )
  }

  // Na confirmação, mostra a despesa que será excluída.
  const shown = deletion?.base ?? expense

  return (
    <li className={`flex flex-col gap-2 p-4 ${styles.card}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="min-w-0 font-semibold wrap-anywhere">{shown.description}</h3>
        <p className="ml-auto text-lg font-bold whitespace-nowrap">
          {formatCents(shown.amount_cents)}
        </p>
      </div>
      <p className="text-sm wrap-anywhere text-slate-600">
        Pago por {nameOf(shown.paid_by_id)} em {formatDateTime(shown.created_at)}
      </p>
      <ul
        aria-label={`Divisão de ${shown.description}`}
        className="divide-y divide-slate-200 border-t border-slate-200 text-sm"
      >
        {shown.shares.map((share) => (
          <li key={share.participant_id} className="flex justify-between gap-3 py-2">
            <span className="min-w-0 wrap-anywhere">{nameOf(share.participant_id)}</span>
            <span className="whitespace-nowrap tabular-nums">{formatCents(share.share_cents)}</span>
          </li>
        ))}
      </ul>

      {deletion ? (
        <DeleteExpense
          groupId={groupId}
          base={deletion.base}
          notice={deletion.notice}
          onBusyChange={onDeletionBusy}
          onCancel={() => {
            focusNext.current = 'delete'
            onDeletionChange(null)
          }}
          onDeleted={() => onNotice(`Despesa “${deletion.base.description}” excluída.`)}
          onGone={(reason) =>
            onNotice(
              reason === 'unknown'
                ? `Despesa “${deletion.base.description}” excluída.`
                : `A despesa “${deletion.base.description}” já tinha sido excluída. A lista foi atualizada.`,
            )
          }
          onReloaded={(base, notice) => onDeletionChange({ base, notice })}
        />
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            ref={editRef}
            type="button"
            onClick={openEdit}
            disabled={stale}
            aria-label={`Editar despesa ${expense.description}`}
            className={styles.secondaryButton}
          >
            Editar
          </button>
          <button
            ref={deleteRef}
            type="button"
            onClick={openDeletion}
            disabled={stale || deleteDisabled}
            aria-label={`Excluir despesa ${expense.description}`}
            className={styles.dangerOutlineButton}
          >
            Excluir
          </button>
        </div>
      )}
      <p ref={savedRef} role="status" tabIndex={-1} className="text-sm text-emerald-800">
        {saved}
      </p>
    </li>
  )
}
