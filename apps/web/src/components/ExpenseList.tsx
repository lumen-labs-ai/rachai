import { useEffect, useRef } from 'react'
import type { Expense, Participant } from '../api/types'
import { formatDateTime } from '../lib/dates'
import { formatCents } from '../lib/money'
import { styles } from './styles'

interface ExpenseListProps {
  labelledBy: string
  expenses: Expense[]
  participants: {
    data: Participant[] | undefined
    refetch: () => unknown
  }
}

export function ExpenseList({ labelledBy, expenses, participants }: ExpenseListProps) {
  const { data, refetch } = participants
  const names = new Map(data?.map((participant) => [participant.id, participant.name]))
  const nameOf = (id: string) => names.get(id) ?? 'Nome indisponível'

  // Id desconhecido: alguém entrou no grupo depois da busca. Busca de novo uma vez por id.
  const searched = useRef(new Set<string>())
  const unknown = data
    ? expenses
        .flatMap((expense) => [
          expense.paid_by_id,
          ...expense.shares.map((share) => share.participant_id),
        ])
        .filter((id) => !names.has(id))
    : []
  const unknownKey = [...new Set(unknown)].join()

  useEffect(() => {
    const fresh = unknownKey.split(',').filter((id) => id && !searched.current.has(id))
    if (fresh.length === 0) return
    fresh.forEach((id) => searched.current.add(id))
    void refetch()
  }, [unknownKey, refetch])

  return (
    <ul aria-labelledby={labelledBy} className="flex flex-col gap-3">
      {expenses.map((expense) => (
        <li key={expense.id} className={`flex flex-col gap-2 p-4 ${styles.card}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 className="min-w-0 font-semibold wrap-anywhere">{expense.description}</h3>
            <p className="ml-auto text-lg font-bold whitespace-nowrap">
              {formatCents(expense.amount_cents)}
            </p>
          </div>
          <p className="text-sm wrap-anywhere text-slate-600">
            Pago por {nameOf(expense.paid_by_id)} em {formatDateTime(expense.created_at)}
          </p>
          <ul
            aria-label={`Divisão de ${expense.description}`}
            className="divide-y divide-slate-200 border-t border-slate-200 text-sm"
          >
            {expense.shares.map((share) => (
              <li key={share.participant_id} className="flex justify-between gap-3 py-2">
                <span className="min-w-0 wrap-anywhere">{nameOf(share.participant_id)}</span>
                <span className="whitespace-nowrap tabular-nums">
                  {formatCents(share.share_cents)}
                </span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  )
}
