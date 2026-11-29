import { useState } from 'react'
import { useParticipantNames } from '../lib/useParticipantNames'
import type { ParticipantsQuery } from '../lib/useParticipantNames'
import { useConfirmations } from './confirmation'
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
  // Só uma confirmação por vez no grupo: abrir outra fecha a anterior.
  const [deletion, setDeletion] = useState<Panel | null>(null)
  const confirmations = useConfirmations()
  const keyOf = (id: string) => `expense:${id}`

  function change(id: string, next: Panel | null) {
    setDeletion(next)
    if (next) confirmations.open(keyOf(id))
    else confirmations.close(keyOf(id))
  }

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
          deletion={
            deletion?.base.id === expense.id && confirmations.current === keyOf(expense.id)
              ? deletion
              : null
          }
          deleteDisabled={confirmations.busy}
          onDeletionChange={(next) => change(expense.id, next)}
          onDeletionBusy={confirmations.setBusy}
        />
      ))}
    </ul>
  )
}
