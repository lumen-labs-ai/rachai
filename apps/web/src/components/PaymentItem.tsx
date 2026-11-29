import { useRef, useState } from 'react'
import { errorMessage, hasCode, mayHaveBeenSaved } from '../api/errors'
import { useCancelPayment, usePaymentData } from '../api/queries'
import type { Payment } from '../api/types'
import { formatDateTime } from '../lib/dates'
import { formatCents } from '../lib/money'
import { useBusyConfirmation, useConfirmations } from './confirmation'
import { ConfirmPanel } from './ConfirmPanel'
import { ReloadWarning } from './ReloadWarning'
import { styles } from './styles'
import { useReloadGate } from './useReloadGate'

interface PaymentItemProps {
  groupId: string
  payment: Payment
  nameOf: (id: string) => string
  onFinished: (message: string, failed: boolean) => void
  onOpen: () => void
}

/** Um pagamento da lista, com a confirmação para cancelá-lo. */
export function PaymentItem({ groupId, payment, nameOf, onFinished, onOpen }: PaymentItemProps) {
  const confirmations = useConfirmations()
  const key = `payment:${payment.id}`
  const cancelPayment = useCancelPayment(groupId)
  const data = usePaymentData(groupId)
  const gate = useReloadGate()
  const [error, setError] = useState<string | null>(null)
  const sending = useRef(false)
  const openRef = useRef<HTMLButtonElement>(null)

  const text = `${formatCents(payment.amount_cents)} de ${nameOf(payment.from_participant_id)} para ${nameOf(payment.to_participant_id)}`
  const open = confirmations.current === key && !payment.canceled_at
  const pending = cancelPayment.isPending || gate.state === 'loading'
  useBusyConfirmation(open && pending)

  function close() {
    confirmations.close(key)
  }

  function finish(message: string, failed = false) {
    close()
    onFinished(message, failed)
  }

  async function confirm() {
    if (sending.current) return
    sending.current = true
    setError(null)
    try {
      await cancelPayment.mutateAsync(payment.id)
      finish(`Pagamento de ${text} cancelado.`)
    } catch (failure) {
      if (hasCode(failure, 'payment_not_found')) {
        finish(errorMessage(failure), true)
      } else if (mayHaveBeenSaved(failure)) {
        void gate.run<Payment[]>(data.reload, (payments) => {
          const canceled = payments.find((item) => item.id === payment.id)?.canceled_at
          finish(
            canceled
              ? `Não houve resposta, mas o pagamento de ${text} aparece como cancelado.`
              : 'Não deu para confirmar o cancelamento, e o pagamento continua valendo. Você pode tentar de novo.',
            !canceled,
          )
        })
      } else {
        setError(errorMessage(failure))
      }
    } finally {
      sending.current = false
    }
  }

  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap justify-between gap-x-3">
        <span
          className={`min-w-0 wrap-anywhere ${payment.canceled_at ? 'text-slate-600 line-through' : ''}`}
        >
          <strong>{nameOf(payment.from_participant_id)}</strong> pagou para{' '}
          <strong>{nameOf(payment.to_participant_id)}</strong>
        </span>
        <span
          className={`ml-auto font-semibold whitespace-nowrap tabular-nums ${payment.canceled_at ? 'text-slate-600 line-through' : ''}`}
        >
          {formatCents(payment.amount_cents)}
        </span>
      </div>
      <p className="text-sm text-slate-600">
        {formatDateTime(payment.created_at)}
        {payment.canceled_at && (
          <>
            {' · '}
            <strong>cancelado</strong> em {formatDateTime(payment.canceled_at)}
          </>
        )}
      </p>
      {!payment.canceled_at &&
        (open ? (
          <ConfirmPanel
            title={`Cancelar o pagamento de ${text}?`}
            description="O valor volta a contar nos saldos. O registro continua na lista, marcado como cancelado."
            cancelLabel="Voltar"
            confirmLabel="Cancelar pagamento"
            pendingLabel="Cancelando…"
            pending={pending}
            blocked={gate.state !== 'idle'}
            error={error}
            onConfirm={() => void confirm()}
            onCancel={() => {
              close()
              requestAnimationFrame(() => openRef.current?.focus())
            }}
          >
            <ReloadWarning
              state={gate.state}
              reason="Não deu para confirmar o cancelamento."
              onRetry={gate.retry}
            />
          </ConfirmPanel>
        ) : (
          <button
            ref={openRef}
            type="button"
            onClick={() => {
              setError(null)
              onOpen()
              confirmations.open(key)
            }}
            disabled={confirmations.busy}
            aria-label={`Cancelar pagamento de ${text}`}
            className={`${styles.dangerOutlineButton} self-start`}
          >
            Cancelar pagamento
          </button>
        ))}
    </li>
  )
}
