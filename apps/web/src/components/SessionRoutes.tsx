// Quem pode ver cada tela. A conferência de verdade é da API; aqui é só a navegação.
import { Navigate, Outlet, useLocation } from 'react-router'
import { useSession } from '../api/session'
import { errorMessage } from '../api/errors'
import { returnPath } from '../lib/returnPath'
import { styles } from './styles'

function CheckingSession() {
  return (
    <p role="status" className="text-slate-600">
      Carregando…
    </p>
  )
}

/** Telas que exigem sessão. Sem ela, leva para entrar e guarda o destino. */
export function RequireSession() {
  const { data, error, isFetching, refetch } = useSession()
  const { pathname, search } = useLocation()

  if (!data) {
    if (!error) return <CheckingSession />
    // Sem resposta não é o mesmo que sem sessão: não manda entrar de novo.
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className={styles.fieldError}>
          {errorMessage(error)}
        </p>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className={styles.secondaryButton}
        >
          {isFetching ? 'Tentando…' : 'Tentar de novo'}
        </button>
      </div>
    )
  }

  if (!data.user) {
    const state = data.loggedOut ? null : { from: pathname + search }
    return <Navigate to="/entrar" replace state={state} />
  }

  // `key`: com outra conta, as telas começam do zero.
  return <Outlet key={data.user.id} />
}

/** Entrar e cadastrar. Com sessão, segue para o destino guardado ou para os grupos. */
export function OnlyWithoutSession() {
  const { data, error } = useSession()
  const { state } = useLocation()

  if (!data && !error) return <CheckingSession />
  if (data?.user) return <Navigate to={returnPath(state)} replace />
  return <Outlet />
}
