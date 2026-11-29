import { Link } from 'react-router'
import { useExpenses, useParticipants } from '../api/queries'
import { ExpenseForm } from '../components/ExpenseForm'
import { ExpenseList } from '../components/ExpenseList'
import { QueryList } from '../components/QueryList'
import { styles } from '../components/styles'
import { useGroupContext } from './groupContext'

export function ExpensesSection() {
  const { groupId } = useGroupContext()
  const participants = useParticipants(groupId)
  const expenses = useExpenses(groupId)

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
        <QueryList
          query={expenses}
          loadingMessage="Carregando despesas…"
          emptyMessage="Nenhuma despesa lançada ainda."
        >
          {(items) => (
            <ExpenseList labelledBy="expenses-title" expenses={items} participants={participants} />
          )}
        </QueryList>
      </section>
    </div>
  )
}
