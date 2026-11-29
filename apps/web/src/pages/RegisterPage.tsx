import { Link, useLocation } from 'react-router'
import { useRegister } from '../api/session'
import { AccountForm } from '../components/AccountForm'
import { AccountPage } from '../components/AccountPage'
import { styles } from '../components/styles'

export function RegisterPage() {
  const register = useRegister()
  const { state } = useLocation()

  return (
    <AccountPage title="Criar conta">
      <AccountForm mode="register" mutation={register} />
      <Link to="/entrar" state={state} className={styles.backLink}>
        Já tenho conta: entrar
      </Link>
    </AccountPage>
  )
}
