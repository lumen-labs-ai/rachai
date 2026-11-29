import { useEffect, useState } from 'react'
import type { SubmitEvent } from 'react'
import { useExpenseList, useUpdateExpense } from '../api/queries'
import type { Expense, Participant } from '../api/types'
import { ExpenseFields } from './ExpenseFields'
import { PaymentsWarning } from './PaymentsWarning'
import { Recheck } from './Recheck'
import { styles } from './styles'
import { Warning } from './Warning'
import { useExpenseChange } from './useExpenseChange'
import { useExpenseDraft } from './useExpenseDraft'

const RECHECKING = {
  changed: 'Esta despesa mudou enquanto você editava. Recarregando…',
  unknown: 'Não deu para confirmar se a alteração foi salva. Recarregando a lista…',
}

const FAILED = {
  changed:
    'Esta despesa mudou enquanto você editava, e a lista não carregou. Recarregue a lista para continuar.',
  unknown:
    'Não deu para confirmar se a alteração foi salva, e a lista não carregou. Recarregue a lista para poder reenviar.',
}

interface EditExpenseFormProps {
  groupId: string
  /** A despesa como estava quando o formulário foi preenchido. */
  base: Expense
  /** Aviso sobre a despesa recarregada. */
  notice: string | null
  participants: Participant[]
  reloadParticipants: () => unknown
  onSaved: (saved: Expense) => void
  onCancel: () => void
  onGone: () => void
  onReloaded: (current: Expense, notice: string) => void
}

export function EditExpenseForm({
  groupId,
  base,
  notice,
  participants,
  reloadParticipants,
  onSaved,
  onCancel,
  onGone,
  onReloaded,
}: EditExpenseFormProps) {
  const update = useUpdateExpense(groupId)
  const expenseList = useExpenseList(groupId)
  const draft = useExpenseDraft(participants, base)
  const [message, setMessage] = useState<string | null>(null)
  const titleId = `${draft.ids.description}-title`

  const change = useExpenseChange(groupId, {
    base,
    onDone: async (result) => {
      const saved = result as Expense
      await expenseList.replace(saved)
      onSaved(saved)
    },
    onGone,
    onReloaded: (why, current) => {
      if (why === 'changed') {
        onReloaded(
          current,
          'Esta despesa mudou enquanto você editava, e a sua alteração não foi salva. Os campos mostram a versão atual: refaça a alteração.',
        )
      } else if (current.version !== base.version) {
        onReloaded(
          current,
          'Não deu para confirmar se a alteração foi salva. A despesa foi recarregada e está diferente: confira os campos antes de enviar de novo.',
        )
      } else {
        onReloaded(
          base,
          'Não deu para confirmar se a alteração foi salva. A lista foi recarregada e a despesa continua como antes: você pode enviar de novo.',
        )
      }
    },
    onRejected: (error) => {
      void reloadParticipants()
      setMessage(draft.showApiError(error))
    },
  })

  // Ao abrir (ou reabrir com a despesa atual), o foco vai para o primeiro campo.
  const { focus } = draft
  useEffect(() => {
    focus('description')
    // Só na montagem: depois o foco é de quem está digitando.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    if (change.blocked) return

    setMessage(null)
    const changes = draft.validate()
    if (!changes) return

    void change.send(() =>
      update.mutateAsync({ id: base.id, changes: { ...changes, version: base.version } }),
    )
  }

  return (
    <form
      ref={draft.formRef}
      onSubmit={handleSubmit}
      noValidate
      aria-labelledby={titleId}
      className="flex flex-col gap-4"
    >
      <h3 id={titleId} className="font-semibold wrap-anywhere">
        Editar “{base.description}”
      </h3>
      {notice && !change.recheck && <Warning message={notice} />}

      <ExpenseFields draft={draft} participants={participants} locked={change.busy} />

      {message && (
        <p role="alert" className={styles.fieldError}>
          {message}
        </p>
      )}
      {change.recheck && (
        <Recheck
          messages={change.recheck.failed ? FAILED : RECHECKING}
          recheck={change.recheck}
          onRetry={change.retry}
        />
      )}

      <PaymentsWarning groupId={groupId} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={change.busy}
          className={styles.secondaryButton}
        >
          Cancelar
        </button>
        <button type="submit" disabled={change.blocked} className={styles.primaryButton}>
          {change.sending ? 'Salvando…' : 'Salvar alterações'}
        </button>
      </div>
    </form>
  )
}
