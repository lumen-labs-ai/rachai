import { Link, useLocation } from 'react-router'
import { useLogin } from '../api/session'
import { AccountForm } from '../components/AccountForm'
import { AccountPage } from '../components/AccountPage'
import { styles } from '../components/styles'

export function LoginPage() {
  const login = useLogin()
  const { state } = useLocation()

  return (
    <AccountPage title="Entrar">
      <AccountForm mode="login" mutation={login} />
      {/* `state`: o destino guardado vale também para quem vai criar a conta. */}
      <Link to="/cadastrar" state={state} className={styles.backLink}>
        Criar uma conta
      </Link>
    </AccountPage>
  )
}
