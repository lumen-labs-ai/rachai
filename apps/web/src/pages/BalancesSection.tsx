import { Link } from 'react-router'
import { useBalances, useParticipants } from '../api/queries'
import type { Balances } from '../api/types'
import { QueryState } from '../components/QueryState'
import { styles } from '../components/styles'
import { formatCents } from '../lib/money'
import { useParticipantNames } from '../lib/useParticipantNames'
import type { ParticipantsQuery } from '../lib/useParticipantNames'
import { useGroupContext } from './groupContext'

// O texto diz se a pessoa recebe ou deve; a cor só reforça.
function describe(cents: number) {
  if (cents > 0) return { text: `a receber ${formatCents(cents)}`, color: 'text-emerald-800' }
  if (cents < 0) return { text: `deve ${formatCents(-cents)}`, color: 'text-red-700' }
  return { text: 'quite', color: 'text-slate-600' }
}

function BalanceDetails({
  data,
  participants,
}: {
  data: Balances
  participants: ParticipantsQuery
}) {
  const nameOf = useParticipantNames(
    participants,
    data.balances.map((item) => item.participant_id),
  )

  // Toda despesa vale ao menos 1 centavo: se ninguém pagou nada, não há despesas.
  if (data.balances.every((item) => item.paid_cents === 0)) {
    return (
      <div className="flex flex-col gap-2">
        <p className={styles.empty}>Ainda não há despesas</p>
        <Link to="../despesas" relative="path" className={styles.backLink}>
          Lançar uma despesa
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="balances-title" className="flex flex-col gap-3">
        <h2 id="balances-title" className="text-lg font-semibold">
          Saldos
        </h2>
        <ul aria-labelledby="balances-title" className={`divide-y divide-slate-200 ${styles.card}`}>
          {data.balances.map((item) => {
            const balance = describe(item.balance_cents)
            return (
              <li key={item.participant_id} className="flex flex-col px-4 py-3">
                <div className="flex flex-wrap justify-between gap-x-3">
                  <span className="min-w-0 font-semibold wrap-anywhere">
                    {nameOf(item.participant_id)}
                  </span>
                  <span
                    className={`ml-auto font-semibold whitespace-nowrap tabular-nums ${balance.color}`}
                  >
                    {balance.text}
                  </span>
                </div>
                <span className="text-sm text-slate-600">
                  Pagou {formatCents(item.paid_cents)} · Parte {formatCents(item.share_cents)}
                </span>
              </li>
            )
          })}
        </ul>
      </section>

      <section aria-labelledby="transfers-title" className="flex flex-col gap-3">
        <h2 id="transfers-title" className="text-lg font-semibold">
          Quem paga quem
        </h2>
        {data.transfers.length === 0 ? (
          <p className={styles.empty}>Ninguém deve nada: as contas estão zeradas.</p>
        ) : (
          // A ordem é a da API.
          <ol aria-labelledby="transfers-title" className={`divide-y divide-slate-200 ${styles.card}`}>
            {data.transfers.map((transfer) => (
              <li
                key={`${transfer.from_participant_id}-${transfer.to_participant_id}`}
                className="flex flex-wrap justify-between gap-x-3 px-4 py-3"
              >
                <span className="min-w-0 wrap-anywhere">
                  <strong>{nameOf(transfer.from_participant_id)}</strong> paga para{' '}
                  <strong>{nameOf(transfer.to_participant_id)}</strong>
                </span>
                <span className="ml-auto font-semibold whitespace-nowrap tabular-nums">
                  {formatCents(transfer.amount_cents)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}

export function BalancesSection() {
  const { groupId } = useGroupContext()
  const participants = useParticipants(groupId)
  const balances = useBalances(groupId)

  return (
    <QueryState query={balances} loadingMessage="Carregando saldos…">
      {(data) => <BalanceDetails data={data} participants={participants} />}
    </QueryState>
  )
}
