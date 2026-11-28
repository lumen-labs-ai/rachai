import { Link } from 'react-router'
import { styles } from './styles'

export function BackLink() {
  return (
    <Link to="/" className={styles.backLink}>
      Voltar para os grupos
    </Link>
  )
}
