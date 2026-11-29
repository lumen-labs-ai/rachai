import { useEffect, useId, useRef, useState } from 'react'
import { errorMessage } from '../api/errors'
import { useDeleteExpense, useExpenseList } from '../api/queries'
import type { Expense } from '../api/types'
import { formatCents } from '../lib/money'
import { PaymentsWarning } from './PaymentsWarning'
import { Recheck } from './Recheck'
import { styles } from './styles'
import { Warning } from './Warning'
import type { Reason } from './useExpenseChange'
import { useExpenseChange } from './useExpenseChange'

const RECHECKING = {
  changed: 'Esta despesa mudou depois que você a abriu. Recarregando…',
  unknown: 'Não deu para confirmar se a despesa foi excluída. Recarregando a lista…',
}

const FAILED = {
  changed:
    'Esta despesa mudou depois que você a abriu, e a lista não carregou. Recarregue a lista para continuar.',
  unknown:
    'Não deu para confirmar se a despesa foi excluída, e a lista não carregou. Recarregue a lista para poder confirmar de novo.',
}

interface DeleteExpenseProps {
  groupId: string
  /** A despesa como estava quando a confirmação foi pedida. */
  base: Expense
  /** Aviso sobre a despesa recarregada. */
  notice: string | null
  /** Avisa quando está enviando ou recarregando, e quando para. */
  onBusyChange: (busy: boolean) => void
  onCancel: () => void
  onDeleted: () => void
  onGone: (reason: Reason | 'not_found') => void
  onReloaded: (current: Expense, notice: string) => void
}

/** Confirmação de exclusão. Nada é enviado antes de a pessoa escolher "Excluir". */
export function DeleteExpense({
  groupId,
  base,
  notice,
  onBusyChange,
  onCancel,
  onDeleted,
  onGone,
  onReloaded,
}: DeleteExpenseProps) {
  const remove = useDeleteExpense(groupId)
  const expenseList = useExpenseList(groupId)
  const [message, setMessage] = useState<string | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const id = useId()

  const change = useExpenseChange(groupId, {
    base,
    onDone: async () => {
      onDeleted()
      await expenseList.remove(base.id)
    },
    onGone,
    onReloaded: (why, current) => {
      onReloaded(
        current,
        why === 'changed'
          ? 'Esta despesa mudou, e nada foi excluído. Confira os dados atuais e confirme de novo se ainda quiser excluir.'
          : 'Não deu para confirmar a exclusão. A lista foi recarregada e a despesa continua lá: confirme de novo se ainda quiser excluir.',
      )
    },
    onRejected: (error) => setMessage(errorMessage(error)),
  })

  const { busy } = change
  useEffect(() => {
    onBusyChange(busy)
    // O cartão some quando a exclusão dá certo: a lista volta a ficar livre.
    return () => onBusyChange(false)
  }, [busy, onBusyChange])

  // A opção segura recebe o foco ao abrir e sempre que o painel volta a esperar uma escolha:
  // despesa recarregada, lista que não carregou ou recusa da API.
  const failed = change.recheck?.failed ?? false
  useEffect(() => {
    cancelRef.current?.focus()
  }, [base.version, notice, failed, message])

  return (
    <div
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !change.busy) onCancel()
      }}
      className="flex flex-col gap-3 rounded-lg border-2 border-red-700 bg-red-50 p-3"
    >
      <h4 id={`${id}-title`} className="font-semibold wrap-anywhere">
        Excluir “{base.description}”?
      </h4>
      <p id={`${id}-text`} className="text-sm">
        A despesa de {formatCents(base.amount_cents)} sai da lista e dos saldos. Não dá para
        desfazer.
      </p>
      {notice && !change.recheck && <Warning message={notice} />}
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
      <div className="grid grid-cols-2 gap-2">
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          disabled={change.busy}
          className={styles.secondaryButton}
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => {
            setMessage(null)
            void change.send(() => remove.mutateAsync({ id: base.id, version: base.version }))
          }}
          disabled={change.blocked}
          className={styles.dangerButton}
        >
          {change.sending ? 'Excluindo…' : 'Excluir'}
        </button>
      </div>
    </div>
  )
}
