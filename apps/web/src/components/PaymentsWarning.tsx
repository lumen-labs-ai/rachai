import { usePayments } from '../api/queries'

export const PAYMENTS_WARNING =
  'Há pagamentos registrados neste grupo. Mudar despesas muda os saldos, e quem já pagou pode passar a ter a receber. Os pagamentos não mudam.'

/**
 * Antes de editar ou excluir uma despesa. Some só quando a lista confirma que não há
 * pagamento valendo: sem a lista, o aviso aparece mesmo assim.
 */
export function PaymentsWarning({ groupId }: { groupId: string }) {
  const { data, isError } = usePayments(groupId)
  if (data && !isError && data.every((payment) => payment.canceled_at)) return null

  return (
    <p
      role="note"
      className="rounded-lg border border-amber-700 bg-amber-50 p-3 text-sm font-medium text-amber-900"
    >
      {PAYMENTS_WARNING}
    </p>
  )
}
