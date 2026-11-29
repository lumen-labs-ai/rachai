import { useId, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { ApiError, errorMessage, mayHaveBeenSaved } from '../api/errors'
import { useCreateExpense, useReloadExpenses } from '../api/queries'
import type { NewExpense, Participant } from '../api/types'
import { parseAmount } from '../lib/money'
import { DESCRIPTION_MAX, textError } from '../lib/names'
import { styles } from './styles'

/** Máximo de `split_between_ids`. O limite vale para a lista enviada, não para o grupo. */
const SPLIT_MAX = 500

// Campos do contrato, na ordem em que aparecem na tela.
const FIELDS = ['description', 'amount_cents', 'paid_by_id', 'split_between_ids'] as const
type Field = (typeof FIELDS)[number]
type Errors = Partial<Record<Field, string>>

// Depois de um envio sem resposta clara: só libera o reenvio com a lista recarregada.
type Check = 'reloading' | 'failed' | 'done' | null

const CHECK_MESSAGES = {
  reloading: 'Não deu para confirmar se a despesa foi salva. Recarregando a lista…',
  failed:
    'Não deu para confirmar se a despesa foi salva, e a lista não carregou. Recarregue a lista para poder reenviar.',
  done: 'Não deu para confirmar se a despesa foi salva. A lista foi recarregada: confira se ela já entrou antes de enviar de novo.',
}

function apiErrors(error: unknown): { errors: Errors; message: string | null } {
  const errors: Errors = {}
  let other: string | null = null
  for (const item of error instanceof ApiError ? error.fields : []) {
    const field = FIELDS.find((name) => name === item.field)
    if (field) errors[field] = item.message
    else other ??= item.message
  }
  const hasFieldError = Object.keys(errors).length > 0
  return { errors, message: other ?? (hasFieldError ? null : errorMessage(error)) }
}

interface ExpenseFormProps {
  groupId: string
  participants: Participant[]
  /** Busca os participantes de novo: a recusa pode vir de uma lista desatualizada. */
  reloadParticipants: () => unknown
}

export function ExpenseForm({ groupId, participants, reloadParticipants }: ExpenseFormProps) {
  const id = useId()
  const ids: Record<Field, string> = {
    description: `${id}-description`,
    amount_cents: `${id}-amount`,
    paid_by_id: `${id}-payer`,
    split_between_ids: `${id}-split`,
  }
  const errorId = (field: Field) => `${ids[field]}-error`

  const createExpense = useCreateExpense(groupId)
  const reloadExpenses = useReloadExpenses(groupId)

  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [payerId, setPayerId] = useState('')
  // Guarda quem foi desmarcado: todos começam marcados, inclusive quem entrar depois.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const [errors, setErrors] = useState<Errors>({})
  const [message, setMessage] = useState<string | null>(null)
  const [success, setSuccess] = useState('')
  const [check, setCheck] = useState<Check>(null)

  const formRef = useRef<HTMLFormElement>(null)
  const successRef = useRef<HTMLParagraphElement>(null)
  // O estado só muda na renderização seguinte; a referência barra o envio duplo.
  const locked = useRef(false)

  const pending = createExpense.isPending
  const buttonDisabled = pending || check === 'reloading' || check === 'failed'
  const selected = participants.filter((participant) => !excluded.has(participant.id))

  function focusField(field: Field) {
    const target = formRef.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)
    target?.focus()
  }

  function edit(field: Field) {
    setErrors((current) => ({ ...current, [field]: undefined }))
    setSuccess('')
  }

  async function reload() {
    locked.current = true
    setCheck('reloading')
    const loaded = await reloadExpenses()
    setCheck(loaded ? 'done' : 'failed')
    locked.current = !loaded
  }

  function validate(): { expense: NewExpense } | { found: Errors } {
    const parsed = parseAmount(amount)
    const found: Errors = {
      description:
        textError(description, DESCRIPTION_MAX, 'Digite a descrição.', 'A descrição') ?? undefined,
      amount_cents: 'error' in parsed ? parsed.error : undefined,
      paid_by_id: participants.some((participant) => participant.id === payerId)
        ? undefined
        : 'Escolha quem pagou.',
      split_between_ids:
        selected.length === 0 ? 'Marque ao menos uma pessoa para dividir.' : undefined,
    }
    if ('error' in parsed || FIELDS.some((field) => found[field])) return { found }

    // Envia quem está marcado na tela. Só omite a lista quando todos estão marcados e ela
    // passaria do limite.
    const everyone = selected.length === participants.length && selected.length > SPLIT_MAX
    return {
      expense: {
        description,
        amount_cents: parsed.cents,
        paid_by_id: payerId,
        ...(everyone ? {} : { split_between_ids: selected.map((participant) => participant.id) }),
      },
    }
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    if (locked.current) return

    setSuccess('')
    setMessage(null)
    setCheck(null)
    const result = validate()
    if ('found' in result) {
      setErrors(result.found)
      const first = FIELDS.find((field) => result.found[field])
      if (first) focusField(first)
      return
    }

    setErrors({})
    locked.current = true
    createExpense.mutate(result.expense, {
      onSuccess: (created) => {
        locked.current = false
        setDescription('')
        setAmount('')
        setPayerId('')
        setExcluded(new Set())
        setSuccess(`Despesa “${created.description}” lançada.`)
        // Foco na confirmação: no celular, não abre o teclado em cima da lista.
        successRef.current?.focus()
      },
      onError: (error) => {
        void reloadParticipants()
        if (mayHaveBeenSaved(error)) {
          void reload()
          return
        }
        locked.current = false
        const rejected = apiErrors(error)
        setErrors(rejected.errors)
        setMessage(rejected.message)
      },
    })
  }

  const describe = (field: Field) => ({
    'data-field': field,
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? errorId(field) : undefined,
  })

  const fieldError = (field: Field) =>
    errors[field] && (
      <p id={errorId(field)} role="alert" className={styles.fieldError}>
        {errors[field]}
      </p>
    )

  const border = (field: Field) => (errors[field] ? 'border-red-700' : 'border-slate-500')

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.description} className="font-semibold">
          Descrição
        </label>
        <input
          {...describe('description')}
          id={ids.description}
          type="text"
          autoComplete="off"
          autoCapitalize="sentences"
          enterKeyHint="next"
          value={description}
          readOnly={pending}
          onChange={(event) => {
            setDescription(event.target.value)
            edit('description')
          }}
          className={`${styles.input} ${border('description')}`}
        />
        {fieldError('description')}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={ids.amount_cents} className="font-semibold">
          Valor (R$)
        </label>
        <input
          {...describe('amount_cents')}
          id={ids.amount_cents}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          value={amount}
          readOnly={pending}
          onChange={(event) => {
            setAmount(event.target.value)
            edit('amount_cents')
          }}
          className={`${styles.input} ${border('amount_cents')}`}
        />
        {fieldError('amount_cents')}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={ids.paid_by_id} className="font-semibold">
          Quem pagou
        </label>
        <select
          {...describe('paid_by_id')}
          id={ids.paid_by_id}
          value={payerId}
          disabled={pending}
          onChange={(event) => {
            setPayerId(event.target.value)
            edit('paid_by_id')
          }}
          className={`${styles.input} ${border('paid_by_id')}`}
        >
          <option value="">Escolha uma pessoa</option>
          {participants.map((participant) => (
            <option key={participant.id} value={participant.id}>
              {participant.name}
            </option>
          ))}
        </select>
        {fieldError('paid_by_id')}
      </div>

      <fieldset
        disabled={pending}
        aria-describedby={errors.split_between_ids ? errorId('split_between_ids') : undefined}
        className="flex min-w-0 flex-col gap-1"
      >
        <legend className="mb-1 font-semibold">Quem divide</legend>
        <div
          className={`divide-y divide-slate-200 rounded-lg border bg-white ${errors.split_between_ids ? 'border-red-700' : 'border-slate-300'}`}
        >
          {participants.map((participant, index) => (
            <label key={participant.id} className="flex min-h-11 items-center gap-3 px-3 py-2">
              <input
                // O foco do erro vai para a primeira caixa.
                data-field={index === 0 ? 'split_between_ids' : undefined}
                type="checkbox"
                checked={!excluded.has(participant.id)}
                onChange={(event) => {
                  const next = new Set(excluded)
                  if (event.target.checked) next.delete(participant.id)
                  else next.add(participant.id)
                  setExcluded(next)
                  edit('split_between_ids')
                }}
                className={`size-5 shrink-0 accent-emerald-700 ${styles.focusRing}`}
              />
              <span className="min-w-0 wrap-anywhere">{participant.name}</span>
            </label>
          ))}
        </div>
        {fieldError('split_between_ids')}
      </fieldset>

      {message && (
        <p role="alert" className={styles.fieldError}>
          {message}
        </p>
      )}
      {check && (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-amber-700 bg-amber-50 p-3">
          <p role="alert" className="text-sm font-medium text-amber-900">
            {CHECK_MESSAGES[check]}
          </p>
          {check === 'failed' && (
            <button type="button" onClick={() => void reload()} className={styles.secondaryButton}>
              Recarregar a lista
            </button>
          )}
        </div>
      )}

      <button type="submit" disabled={buttonDisabled} className={styles.primaryButton}>
        {pending ? 'Salvando…' : check === 'reloading' ? 'Conferindo a lista…' : 'Salvar despesa'}
      </button>
      {/* Sempre presente, para o leitor de tela anunciar quando o texto aparece. */}
      <p
        ref={successRef}
        role="status"
        tabIndex={-1}
        className="text-sm wrap-anywhere text-emerald-800"
      >
        {success}
      </p>
    </form>
  )
}
