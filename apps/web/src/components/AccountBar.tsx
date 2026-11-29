import { errorMessage } from '../api/errors'
import { useLogout, useSession } from '../api/session'
import type { User } from '../api/types'
import { styles } from './styles'

/** Conta da sessão e o botão "Sair", no topo de todas as telas. */
export function AccountBar() {
  const user = useSession().data?.user
  // `key`: o aviso de uma saída que falhou não passa para outra conta.
  return user ? <Account key={user.id} user={user} /> : null
}

function Account({ user }: { user: User }) {
  const logout = useLogout()

  return (
    <div className="flex min-w-0 flex-col items-end">
      <div className="flex max-w-full items-center gap-2">
        <span className="min-w-0 truncate text-sm text-slate-600" title={user.email}>
          {user.email}
        </span>
        <button
          type="button"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
          className={`${styles.secondaryButton} shrink-0`}
        >
          {logout.isPending ? 'Saindo…' : 'Sair'}
        </button>
      </div>
      {logout.error && (
        <p role="alert" className={`${styles.fieldError} text-right`}>
          Não foi possível sair. {errorMessage(logout.error)}
        </p>
      )}
    </div>
  )
}
