import { useParticipantNames } from '../lib/useParticipantNames'
import type { ParticipantsQuery } from '../lib/useParticipantNames'
import { ExpenseCard } from './ExpenseCard'
import type { ExpenseCardProps } from './ExpenseCard'

interface ExpenseListProps extends Pick<ExpenseCardProps, 'groupId' | 'stale' | 'onNotice'> {
  labelledBy: string
  expenses: ExpenseCardProps['expense'][]
  participants: ParticipantsQuery
}

export function ExpenseList({ labelledBy, expenses, participants, ...card }: ExpenseListProps) {
  const nameOf = useParticipantNames(
    participants,
    expenses.flatMap((expense) => [
      expense.paid_by_id,
      ...expense.shares.map((share) => share.participant_id),
    ]),
  )

  return (
    <ul aria-labelledby={labelledBy} className="flex flex-col gap-3">
      {expenses.map((expense) => (
        <ExpenseCard
          key={expense.id}
          {...card}
          expense={expense}
          participants={participants.data ?? []}
          reloadParticipants={participants.refetch}
          nameOf={nameOf}
        />
      ))}
    </ul>
  )
}
