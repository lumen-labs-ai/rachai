import { useEffect, useId, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { ApiError, errorMessage, hasCode, mayHaveBeenSaved } from '../api/errors'
import { useCreatePayment, usePaymentData } from '../api/queries'
import type { Payment, Transfer } from '../api/types'
import { formatAmountInput, formatCents, parseAmount } from '../lib/money'
import { useBusyConfirmation } from './confirmation'
import { ReloadWarning } from './ReloadWarning'
import { styles } from './styles'
import { useReloadGate } from './useReloadGate'
import { Warning } from './Warning'

const EXCEEDS = 'Este valor passa do que está em aberto'
const NOT_CHECKED =
  'Não deu para conferir os pagamentos já registrados, então nada foi enviado. Tente de novo.'

interface RegisterPaymentProps {
  groupId: string
  /** A transferência sugerida. */
  transfer: Transfer
  /** O máximo que a API aceita: o que um deve e o outro tem a receber. */
  maxCents: number
  nameOf: (id: string) => string
  onCancel: () => void
  /** O painel fecha, e o aviso fica na tela. */
  onFinished: (message: string, failed: boolean) => void
}

const samePair = (a: Transfer, b: Transfer) =>
  a.from_participant_id === b.from_participant_id && a.to_participant_id === b.to_participant_id

/** Confirmação para registrar um pagamento, com o valor que pode ser reduzido. */
export function RegisterPayment({
  groupId,
  transfer,
  maxCents,
  nameOf,
  onCancel,
  onFinished,
}: RegisterPaymentProps) {
  const id = useId()
  const createPayment = useCreatePayment(groupId)
  const data = usePaymentData(groupId)
  const gate = useReloadGate()
  const [amount, setAmount] = useState(formatAmountInput(transfer.amount_cents))
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [step, setStep] = useState<'idle' | 'checking' | 'sending'>('idle')
  const [reason, setReason] = useState('')
  // Pagamentos iguais já mostrados no aviso: com eles, um segundo toque envia.
  const [repeated, setRepeated] = useState<string[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const locked = useRef(false)

  const busy = step !== 'idle' || gate.state === 'loading'
  useBusyConfirmation(busy)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const from = nameOf(transfer.from_participant_id)
  const to = nameOf(transfer.to_participant_id)

  /** Recusa por saldo velho ou falta de resposta: recarrega antes de liberar outro envio. */
  function recover(why: 'exceeds' | 'unknown', cents: number, known: Set<string>) {
    setReason(why === 'exceeds' ? `${EXCEEDS}.` : 'Não deu para confirmar o pagamento.')
    void gate.run<Payment[]>(data.reload, (payments) => {
      if (why === 'exceeds') {
        onFinished(`${EXCEEDS}. Os saldos foram atualizados: confira antes de tentar de novo.`, true)
        return
      }
      const appeared = payments.some(
        (item) =>
          !known.has(item.id) && samePair(item, transfer) && item.amount_cents === cents,
      )
      onFinished(
        appeared
          ? `Não houve resposta, mas o pagamento de ${formatCents(cents)} de ${from} para ${to} aparece na lista.`
          : 'Não deu para confirmar o pagamento, e ele não aparece na lista recarregada. Confira antes de registrar de novo.',
        !appeared,
      )
    })
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault()
    if (locked.current || gate.state !== 'idle') return

    setMessage(null)
    const parsed = parseAmount(amount)
    const problem =
      'error' in parsed ? parsed.error : parsed.cents > maxCents ? EXCEEDS : null
    setFieldError(problem)
    if (problem || 'error' in parsed) {
      inputRef.current?.focus()
      return
    }
    const { cents } = parsed

    locked.current = true
    setStep('checking')
    // Logo antes de enviar: sem a lista, não envia.
    const payments = await data.reloadPayments()
    if (!payments) {
      locked.current = false
      setStep('idle')
      setMessage(NOT_CHECKED)
      return
    }
    const equal = payments.filter(
      (item) => !item.canceled_at && samePair(item, transfer) && item.amount_cents === cents,
    )
    if (equal.some((item) => !repeated.includes(item.id))) {
      locked.current = false
      setStep('idle')
      setRepeated(equal.map((item) => item.id))
      return
    }

    setStep('sending')
    try {
      await createPayment.mutateAsync({
        from_participant_id: transfer.from_participant_id,
        to_participant_id: transfer.to_participant_id,
        amount_cents: cents,
      })
      onFinished(`Pagamento de ${formatCents(cents)} de ${from} para ${to} registrado.`, false)
    } catch (error) {
      if (hasCode(error, 'payment_exceeds_balance')) {
        recover('exceeds', cents, new Set())
      } else if (mayHaveBeenSaved(error)) {
        recover('unknown', cents, new Set(payments.map((item) => item.id)))
      } else {
        const field = error instanceof ApiError ? error.fields[0]?.message : undefined
        setMessage(field ?? errorMessage(error))
        data.refresh()
      }
    } finally {
      locked.current = false
      setStep('idle')
    }
  }

  const described = `${fieldError ? `${id}-error ` : ''}${id}-help`

  return (
    <form
      onSubmit={(event) => void submit(event)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busy) onCancel()
      }}
      noValidate
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3 rounded-lg border-2 border-emerald-700 bg-emerald-50 p-3"
    >
      <h3 id={`${id}-title`} className="font-semibold wrap-anywhere">
        Registrar pagamento de {from} para {to}
      </h3>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-amount`} className="font-semibold">
          Valor pago (R$)
        </label>
        <input
          ref={inputRef}
          id={`${id}-amount`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          readOnly={busy}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={described}
          onChange={(event) => {
            setAmount(event.target.value)
            setFieldError(null)
            setMessage(null)
            setRepeated([])
          }}
          className={`${styles.input} ${fieldError ? 'border-red-700' : 'border-slate-500'}`}
        />
        {fieldError && (
          <p id={`${id}-error`} role="alert" className={styles.fieldError}>
            {fieldError}
          </p>
        )}
        <p id={`${id}-help`} className="text-sm text-slate-700">
          Até {formatCents(maxCents)}. O Rachaí só registra: nenhum dinheiro é movido.
        </p>
      </div>

      {repeated.length > 0 && (
        <Warning
          message={`Já há um pagamento registrado com o mesmo valor, de ${from} para ${to}, que não foi cancelado. Registre outro só se for um pagamento novo.`}
        />
      )}
      {message && (
        <p role="alert" className={styles.fieldError}>
          {message}
        </p>
      )}
      <ReloadWarning state={gate.state} reason={reason} onRetry={gate.retry} />

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} disabled={busy} className={styles.secondaryButton}>
          Cancelar
        </button>
        <button type="submit" disabled={busy || gate.state !== 'idle'} className={styles.primaryButton}>
          {step === 'checking'
            ? 'Conferindo…'
            : step === 'sending'
              ? 'Registrando…'
              : repeated.length > 0
                ? 'Registrar mesmo assim'
                : 'Confirmar pagamento'}
        </button>
      </div>
    </form>
  )
}
