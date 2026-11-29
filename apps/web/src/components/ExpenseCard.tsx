import { useEffect, useRef, useState } from 'react'
import type { Expense, Participant } from '../api/types'
import { formatDateTime } from '../lib/dates'
import { formatCents } from '../lib/money'
import { DeleteExpense } from './DeleteExpense'
import { EditExpenseForm } from './EditExpenseForm'
import { styles } from './styles'

// O que está aberto no cartão, com a despesa como a tela a mostrava ao abrir.
type Panel = { kind: 'edit' | 'delete'; base: Expense; notice: string | null } | null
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
}

export function ExpenseCard({
  groupId,
  expense,
  participants,
  nameOf,
  stale,
  reloadParticipants,
  onNotice,
}: ExpenseCardProps) {
  const [panel, setPanel] = useState<Panel>(null)
  const [saved, setSaved] = useState('')
  const editRef = useRef<HTMLButtonElement>(null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const savedRef = useRef<HTMLParagraphElement>(null)
  const focusNext = useRef<FocusTarget | null>(null)

  // Ao fechar o painel, o foco volta para onde a pessoa estava.
  useEffect(() => {
    if (panel || !focusNext.current) return
    const refs = { edit: editRef, delete: deleteRef, saved: savedRef }
    refs[focusNext.current].current?.focus()
    focusNext.current = null
  }, [panel])

  function open(kind: 'edit' | 'delete') {
    setSaved('')
    setPanel({ kind, base: expense, notice: null })
  }

  function close(focus: FocusTarget) {
    focusNext.current = focus
    setPanel(null)
  }

  if (panel?.kind === 'edit') {
    return (
      <li className={`p-4 ${styles.card}`}>
        <EditExpenseForm
          // Com outra versão, o formulário começa de novo com os dados atuais.
          key={panel.base.version}
          groupId={groupId}
          base={panel.base}
          notice={panel.notice}
          participants={participants}
          reloadParticipants={reloadParticipants}
          onSaved={() => {
            setSaved('Alterações salvas.')
            close('saved')
          }}
          onCancel={() => close('edit')}
          onGone={() =>
            onNotice(
              `A despesa “${panel.base.description}” não existe mais, então a alteração não foi salva. A lista foi atualizada.`,
            )
          }
          onReloaded={(base, notice) => setPanel({ kind: 'edit', base, notice })}
        />
      </li>
    )
  }

  // Na confirmação, mostra a despesa que será excluída.
  const shown = panel?.base ?? expense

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

      {panel ? (
        <DeleteExpense
          groupId={groupId}
          base={panel.base}
          notice={panel.notice}
          onCancel={() => close('delete')}
          onDeleted={() => onNotice(`Despesa “${panel.base.description}” excluída.`)}
          onGone={(reason) =>
            onNotice(
              reason === 'unknown'
                ? `Despesa “${panel.base.description}” excluída.`
                : `A despesa “${panel.base.description}” já tinha sido excluída. A lista foi atualizada.`,
            )
          }
          onReloaded={(base, notice) => setPanel({ kind: 'delete', base, notice })}
        />
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            ref={editRef}
            type="button"
            onClick={() => open('edit')}
            disabled={stale}
            aria-label={`Editar despesa ${expense.description}`}
            className={styles.secondaryButton}
          >
            Editar
          </button>
          <button
            ref={deleteRef}
            type="button"
            onClick={() => open('delete')}
            disabled={stale}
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
