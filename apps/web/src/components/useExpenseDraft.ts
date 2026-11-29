import { useId, useRef, useState } from 'react'
import { ApiError, errorMessage } from '../api/errors'
import type { Expense, NewExpense, Participant } from '../api/types'
import { formatAmountInput, parseAmount } from '../lib/money'
import { DESCRIPTION_MAX, textError } from '../lib/names'

/** Máximo de `split_between_ids`. O limite vale para a lista enviada, não para o grupo. */
const SPLIT_MAX = 500

// Campos do contrato, na ordem em que aparecem na tela.
const FIELDS = ['description', 'amount_cents', 'paid_by_id', 'split_between_ids'] as const
export type Field = (typeof FIELDS)[number]
type Errors = Partial<Record<Field, string>>

/**
 * Campos de uma despesa: valores, conferência e erros. Com `base`, começa preenchido com a
 * despesa, para editar; sem ela, é uma despesa nova.
 */
export function useExpenseDraft(participants: Participant[], base?: Expense) {
  const id = useId()
  const ids: Record<Field, string> = {
    description: `${id}-description`,
    amount_cents: `${id}-amount`,
    paid_by_id: `${id}-payer`,
    split_between_ids: `${id}-split`,
  }

  const [description, setDescription] = useState(base?.description ?? '')
  const [amount, setAmount] = useState(base ? formatAmountInput(base.amount_cents) : '')
  const [payerId, setPayerId] = useState(base?.paid_by_id ?? '')
  // Guarda quem teve a caixa trocada. Assim, em uma despesa nova todos começam marcados,
  // inclusive quem entrar depois; na edição, só quem já divide.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  const [errors, setErrors] = useState<Errors>({})
  const formRef = useRef<HTMLFormElement>(null)

  const original = base?.shares.map((share) => share.participant_id)
  const isChecked = (participantId: string) =>
    (original?.includes(participantId) ?? true) !== toggled.has(participantId)

  function focusField(field: Field) {
    formRef.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus()
  }

  function splitError(selected: string[]): string | undefined {
    // Na edição, uma divisão igual à atual não é enviada: não há o que conferir.
    if (original && toggled.size === 0) return undefined
    if (selected.length === 0) return 'Marque ao menos uma pessoa para dividir.'
    if (!original) return undefined
    // Sem o nome de alguém que divide, a lista nova deixaria essa pessoa de fora.
    if (original.some((item) => !participants.some((participant) => participant.id === item))) {
      return 'A lista de participantes está desatualizada. Recarregue a página.'
    }
    if (selected.length > SPLIT_MAX) return `Uma divisão nova aceita no máximo ${SPLIT_MAX} pessoas.`
    return undefined
  }

  /** Confere os campos. Devolve a despesa a enviar, ou `null` depois de mostrar os erros. */
  function validate(): NewExpense | null {
    const parsed = parseAmount(amount)
    const selected = participants.map((participant) => participant.id).filter(isChecked)
    const found: Errors = {
      description:
        textError(description, DESCRIPTION_MAX, 'Digite a descrição.', 'A descrição') ?? undefined,
      amount_cents: 'error' in parsed ? parsed.error : undefined,
      paid_by_id: participants.some((participant) => participant.id === payerId)
        ? undefined
        : 'Escolha quem pagou.',
      split_between_ids: splitError(selected),
    }
    setErrors(found)
    const first = FIELDS.find((field) => found[field])
    if (first) focusField(first)
    if (first || 'error' in parsed) return null

    // Na edição, só envia a divisão se ela mudou. Na criação, envia quem está marcado na
    // tela e só omite a lista quando todos estão marcados e ela passaria do limite.
    const omitSplit = original
      ? toggled.size === 0
      : selected.length === participants.length && selected.length > SPLIT_MAX
    return {
      description,
      amount_cents: parsed.cents,
      paid_by_id: payerId,
      ...(omitSplit ? {} : { split_between_ids: selected }),
    }
  }

  /** Mostra uma recusa da API nos campos. Devolve a mensagem que não é de nenhum deles. */
  function showApiError(error: unknown): string | null {
    const found: Errors = {}
    let other: string | null = null
    for (const item of error instanceof ApiError ? error.fields : []) {
      const field = FIELDS.find((name) => name === item.field)
      if (field) found[field] = item.message
      else other ??= item.message
    }
    setErrors(found)
    return other ?? (Object.keys(found).length > 0 ? null : errorMessage(error))
  }

  const clear = (field: Field) => setErrors((current) => ({ ...current, [field]: undefined }))

  return {
    ids,
    formRef,
    errors,
    description,
    amount,
    payerId,
    isChecked,
    validate,
    showApiError,
    focus: focusField,
    changeDescription(value: string) {
      setDescription(value)
      clear('description')
    },
    changeAmount(value: string) {
      setAmount(value)
      clear('amount_cents')
    },
    changePayer(value: string) {
      setPayerId(value)
      clear('paid_by_id')
    },
    toggle(participantId: string) {
      setToggled((current) => {
        const next = new Set(current)
        if (!next.delete(participantId)) next.add(participantId)
        return next
      })
      clear('split_between_ids')
    },
    reset() {
      setDescription('')
      setAmount('')
      setPayerId('')
      setToggled(new Set())
      setErrors({})
    },
  }
}

export type ExpenseDraft = ReturnType<typeof useExpenseDraft>
