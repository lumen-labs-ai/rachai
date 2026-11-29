import { useState } from 'react'
import { useParticipantNames } from '../lib/useParticipantNames'
import type { ParticipantsQuery } from '../lib/useParticipantNames'
import { ExpenseCard } from './ExpenseCard'
import type { ExpenseCardProps, Panel } from './ExpenseCard'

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
  // Só uma confirmação de exclusão por vez: abrir outra fecha a anterior.
  const [deletion, setDeletion] = useState<Panel | null>(null)
  const [deleting, setDeleting] = useState(false)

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
          deletion={deletion?.base.id === expense.id ? deletion : null}
          deleteDisabled={deleting}
          onDeletionChange={setDeletion}
          onDeletionBusy={setDeleting}
        />
      ))}
    </ul>
  )
}
