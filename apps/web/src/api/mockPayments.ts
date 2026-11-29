// Pagamentos da API simulada, conforme "Pagamentos" em docs/api.md.
import { computeBalances } from './mockBalances'
import { checkAmount, checkId } from './mockChecks'
import {
  failure,
  invalid,
  invalidFields,
  json,
  methodNotAllowed,
  problem,
  readObject,
  timestamp,
  unknownFields,
  UUID,
  uuid,
} from './mockHttp'
import type { Database } from './mockHttp'
import type { Expense, FieldError, Payment } from './types'

interface Context {
  groupId: string
  /** O grupo existe e a conta tem acesso. */
  exists: boolean
  /** Presente em `payments/{id}/cancel`. */
  rawPaymentId: string | undefined
  method: string
  body: unknown
  memberIds: string[]
  expenses: Expense[]
  persist: () => void
}

function readPayment(body: unknown) {
  const data = readObject(body)
  if (data instanceof Response) return data

  const from = checkId(data.from_participant_id, 'from_participant_id')
  const to = checkId(data.to_participant_id, 'to_participant_id')
  const amount = checkAmount(data.amount_cents)
  const errors: FieldError[] = [from, to, amount].filter((item) => typeof item === 'object')
  if (typeof from === 'string' && from === to) {
    errors.push(problem('to_participant_id', 'same_participant', 'Escolha outra pessoa.'))
  }
  errors.push(
    ...unknownFields(data, ['from_participant_id', 'to_participant_id', 'amount_cents']),
  )
  if (
    errors.length > 0 ||
    typeof from !== 'string' ||
    typeof to !== 'string' ||
    typeof amount !== 'number'
  ) {
    return invalidFields(errors)
  }
  return { from_participant_id: from, to_participant_id: to, amount_cents: amount }
}

export function handlePayments(db: Database, context: Context): Response {
  const { groupId, exists, rawPaymentId, method, persist } = context
  const groupNotFound = () => failure(404, 'group_not_found', 'Grupo não encontrado.')
  const payments = db.payments.filter((item) => item.group_id === groupId)

  if (rawPaymentId) {
    if (!UUID.test(rawPaymentId)) {
      return invalid('payment_id', 'invalid_format', 'Identificador inválido.')
    }
    if (!exists) return groupNotFound()
    const payment = payments.find((item) => item.id === rawPaymentId.toLowerCase())
    if (!payment) return failure(404, 'payment_not_found', 'Pagamento não encontrado.')
    // Desfazer de novo não muda nada.
    payment.canceled_at ??= timestamp(db)
    persist()
    return json(200, payment)
  }

  if (method === 'GET') {
    if (!exists) return groupNotFound()
    const items = payments.sort(
      (a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
    )
    return json(200, { items })
  }
  if (method !== 'POST') return methodNotAllowed()

  const read = readPayment(context.body)
  if (read instanceof Response) return read
  if (!exists) return groupNotFound()

  const outsiders = (['from_participant_id', 'to_participant_id'] as const)
    .filter((field) => !context.memberIds.includes(read[field]))
    .map((field) => problem(field, 'not_in_group', 'Escolha um participante do grupo.'))
  if (outsiders.length > 0) return invalidFields(outsiders)

  const { balances } = computeBalances(context.memberIds, context.expenses, payments)
  const balanceOf = (id: string) =>
    balances.find((item) => item.participant_id === id)!.balance_cents
  const open = Math.min(-balanceOf(read.from_participant_id), balanceOf(read.to_participant_id))
  if (read.amount_cents > open) {
    return failure(
      409,
      'payment_exceeds_balance',
      'O valor passa do que está em aberto entre essas pessoas.',
    )
  }
  const payment: Payment = {
    id: uuid(),
    group_id: groupId,
    ...read,
    created_at: timestamp(db),
    canceled_at: null,
  }
  db.payments.push(payment)
  persist()
  return json(201, payment)
}
