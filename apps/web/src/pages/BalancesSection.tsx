import { Link } from 'react-router'
import { useBalances, useParticipants, usePayments } from '../api/queries'
import type { Balances, Transfer } from '../api/types'
import { useConfirmations } from '../components/confirmation'
import { Notice } from '../components/Notice'
import { PaymentItem } from '../components/PaymentItem'
import { QueryList } from '../components/QueryList'
import { QueryState } from '../components/QueryState'
import { RegisterPayment } from '../components/RegisterPayment'
import { styles } from '../components/styles'
import { useNotice } from '../components/useNotice'
import { formatCents } from '../lib/money'
import { useParticipantNames } from '../lib/useParticipantNames'
import { useGroupContext } from './groupContext'

// O texto diz se a pessoa recebe ou deve; a cor só reforça.
function describe(cents: number) {
  if (cents > 0) return { text: `a receber ${formatCents(cents)}`, color: 'text-emerald-800' }
  if (cents < 0) return { text: `deve ${formatCents(-cents)}`, color: 'text-red-700' }
  return { text: 'quite', color: 'text-slate-600' }
}

// Toda despesa e todo pagamento valem ao menos 1 centavo.
const nothingYet = (data: Balances) =>
  data.balances.every(
    (item) => item.paid_cents === 0 && item.sent_cents === 0 && item.received_cents === 0,
  )

function NoExpenses() {
  return (
    <div className="flex flex-col gap-2">
      <p className={styles.empty}>Ainda não há despesas</p>
      <Link to="../despesas" relative="path" className={styles.backLink}>
        Lançar uma despesa
      </Link>
    </div>
  )
}

interface BalanceDetailsProps {
  groupId: string
  data: Balances
  nameOf: (id: string) => string
  onFinished: (message: string, failed: boolean) => void
  onOpen: () => void
}

function BalanceDetails({ groupId, data, nameOf, onFinished, onOpen }: BalanceDetailsProps) {
  const confirmations = useConfirmations()
  const balanceOf = (id: string) =>
    data.balances.find((item) => item.participant_id === id)?.balance_cents ?? 0
  const keyOf = (transfer: Transfer) =>
    `pay:${transfer.from_participant_id}:${transfer.to_participant_id}`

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
                  {item.sent_cents > 0 && ` · Enviou ${formatCents(item.sent_cents)}`}
                  {item.received_cents > 0 && ` · Recebeu ${formatCents(item.received_cents)}`}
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
            {data.transfers.map((transfer) => {
              const key = keyOf(transfer)
              const from = nameOf(transfer.from_participant_id)
              const to = nameOf(transfer.to_participant_id)
              return (
                <li key={key} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap justify-between gap-x-3">
                    <span className="min-w-0 wrap-anywhere">
                      <strong>{from}</strong> paga para <strong>{to}</strong>
                    </span>
                    <span className="ml-auto font-semibold whitespace-nowrap tabular-nums">
                      {formatCents(transfer.amount_cents)}
                    </span>
                  </div>
                  {confirmations.current === key ? (
                    <RegisterPayment
                      groupId={groupId}
                      transfer={transfer}
                      maxCents={Math.min(
                        -balanceOf(transfer.from_participant_id),
                        balanceOf(transfer.to_participant_id),
                      )}
                      nameOf={nameOf}
                      onCancel={() => confirmations.close(key)}
                      onFinished={(message, failed) => {
                        confirmations.close(key)
                        onFinished(message, failed)
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onOpen()
                        confirmations.open(key)
                      }}
                      disabled={confirmations.busy}
                      aria-label={`Registrar pagamento de ${from} para ${to}`}
                      className={`${styles.secondaryButton} self-start`}
                    >
                      Registrar pagamento
                    </button>
                  )}
                </li>
              )
            })}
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
  const payments = usePayments(groupId)
  const { notice, show, fail, clear } = useNotice()
  const nameOf = useParticipantNames(participants, [
    ...(balances.data?.balances.map((item) => item.participant_id) ?? []),
    ...(payments.data?.flatMap((item) => [item.from_participant_id, item.to_participant_id]) ??
      []),
  ])

  const finished = (message: string, failed: boolean) => (failed ? fail : show)(message)
  const empty = balances.data ? nothingYet(balances.data) : false

  return (
    <div className="flex flex-col gap-6">
      <Notice notice={notice} />
      <QueryState query={balances} loadingMessage="Carregando saldos…">
        {(data) =>
          nothingYet(data) ? (
            <NoExpenses />
          ) : (
            <BalanceDetails
              groupId={groupId}
              data={data}
              nameOf={nameOf}
              onFinished={finished}
              onOpen={clear}
            />
          )
        }
      </QueryState>

      {/* Sem despesas nem pagamentos, só a mensagem acima. */}
      {(!empty || (payments.data?.length ?? 0) > 0) && (
        <section aria-labelledby="payments-title" className="flex flex-col gap-3">
          <h2 id="payments-title" className="text-lg font-semibold">
            Pagamentos
          </h2>
          <QueryList
            query={payments}
            loadingMessage="Carregando pagamentos…"
            emptyMessage="Nenhum pagamento registrado."
          >
            {(items) => (
              <ul aria-labelledby="payments-title" className={`divide-y divide-slate-200 ${styles.card}`}>
                {items.map((payment) => (
                  <PaymentItem
                    key={payment.id}
                    groupId={groupId}
                    payment={payment}
                    nameOf={nameOf}
                    onFinished={finished}
                    onOpen={clear}
                  />
                ))}
              </ul>
            )}
          </QueryList>
        </section>
      )}
    </div>
  )
}
