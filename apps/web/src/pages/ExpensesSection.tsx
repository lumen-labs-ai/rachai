import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useExpenses, useParticipants, usePayments } from '../api/queries'
import { ExpenseForm } from '../components/ExpenseForm'
import { ExpenseList } from '../components/ExpenseList'
import { QueryList } from '../components/QueryList'
import { styles } from '../components/styles'
import { useGroupContext } from './groupContext'

export function ExpensesSection() {
  const { groupId } = useGroupContext()
  const participants = useParticipants(groupId)
  const expenses = useExpenses(groupId)
  // Já busca os pagamentos: editar ou excluir precisa saber se há algum.
  usePayments(groupId)
  // Aviso sobre uma despesa que saiu da lista. Objeto novo a cada vez, para focar de novo.
  const [notice, setNotice] = useState<{ message: string } | null>(null)
  const noticeRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="new-expense-title" className="flex flex-col gap-3">
        <h2 id="new-expense-title" className="text-lg font-semibold">
          Nova despesa
        </h2>
        {/* O formulário continua na tela se uma nova busca dos participantes falhar. */}
        {participants.data && participants.data.length > 0 ? (
          <ExpenseForm
            groupId={groupId}
            participants={participants.data}
            reloadParticipants={participants.refetch}
          />
        ) : (
          <>
            <QueryList
              query={participants}
              loadingMessage="Carregando participantes…"
              emptyMessage="Adicione participantes ao grupo antes de lançar uma despesa."
            >
              {() => null}
            </QueryList>
            {participants.data?.length === 0 && (
              <Link to=".." relative="path" className={styles.backLink}>
                Adicionar participantes
              </Link>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="expenses-title" className="flex flex-col gap-3">
        <h2 id="expenses-title" className="text-lg font-semibold">
          Despesas{expenses.data ? ` (${expenses.data.length})` : ''}
        </h2>
        <p
          ref={noticeRef}
          role="status"
          tabIndex={-1}
          className={
            notice
              ? 'rounded-lg border border-emerald-700 bg-emerald-50 p-3 text-sm font-medium wrap-anywhere text-emerald-900'
              : 'sr-only'
          }
        >
          {notice?.message}
        </p>
        <QueryList
          query={expenses}
          loadingMessage="Carregando despesas…"
          emptyMessage="Nenhuma despesa lançada ainda."
        >
          {(items) => (
            <ExpenseList
              labelledBy="expenses-title"
              groupId={groupId}
              expenses={items}
              participants={participants}
              stale={expenses.isError}
              onNotice={(message) => setNotice({ message })}
            />
          )}
        </QueryList>
      </section>
    </div>
  )
}
