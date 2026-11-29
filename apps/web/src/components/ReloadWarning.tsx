import { styles } from './styles'
import { Warning } from './Warning'

interface ReloadWarningProps {
  state: 'idle' | 'loading' | 'failed'
  /** O que aconteceu, em uma frase. */
  reason: string
  onRetry: () => void
}

/** Aviso enquanto os dados são recarregados; se não vierem, oferece tentar de novo. */
export function ReloadWarning({ state, reason, onRetry }: ReloadWarningProps) {
  if (state === 'idle') return null

  return (
    <Warning
      message={
        state === 'loading'
          ? `${reason} Recarregando…`
          : `${reason} Os dados não carregaram: recarregue para continuar.`
      }
    >
      {state === 'failed' && (
        <button type="button" onClick={onRetry} className={styles.secondaryButton}>
          Recarregar
        </button>
      )}
    </Warning>
  )
}
