// Saldos e transferências da API simulada, conforme "Saldos" em docs/api.md.
import type { Balances, Expense, Payment, Transfer } from './types'

/** `memberIds` na ordem de inclusão no grupo, que também desempata as transferências. */
export function computeBalances(
  memberIds: string[],
  expenses: Expense[],
  payments: Payment[] = [],
): Balances {
  const active = payments.filter((payment) => payment.canceled_at === null)
  const total = (items: Payment[]) => items.reduce((sum, item) => sum + item.amount_cents, 0)

  const balances = memberIds.map((participant_id) => {
    const paid_cents = expenses
      .filter((expense) => expense.paid_by_id === participant_id)
      .reduce((total, expense) => total + expense.amount_cents, 0)
    const share_cents = expenses
      .flatMap((expense) => expense.shares)
      .filter((share) => share.participant_id === participant_id)
      .reduce((total, share) => total + share.share_cents, 0)
    const sent_cents = total(active.filter((item) => item.from_participant_id === participant_id))
    const received_cents = total(
      active.filter((item) => item.to_participant_id === participant_id),
    )
    return {
      participant_id,
      paid_cents,
      share_cents,
      sent_cents,
      received_cents,
      balance_cents: paid_cents - share_cents + sent_cents - received_cents,
    }
  })
  return { balances, transfers: suggestTransfers(balances) }
}

/** O maior devedor paga ao maior credor o menor dos dois valores, até zerar. */
export function suggestTransfers(
  balances: { participant_id: string; balance_cents: number }[],
): Transfer[] {
  const open = balances.map((item) => ({ ...item }))
  const transfers: Transfer[] = []
  if (open.length === 0) return transfers

  for (;;) {
    // Em empate, `reduce` mantém quem vem primeiro, ou seja, quem entrou antes.
    const from = open.reduce((worst, item) =>
      item.balance_cents < worst.balance_cents ? item : worst,
    )
    const to = open.reduce((best, item) => (item.balance_cents > best.balance_cents ? item : best))
    const amount = Math.min(-from.balance_cents, to.balance_cents)
    if (amount <= 0) return transfers

    transfers.push({
      from_participant_id: from.participant_id,
      to_participant_id: to.participant_id,
      amount_cents: amount,
    })
    from.balance_cents += amount
    to.balance_cents -= amount
  }
}
