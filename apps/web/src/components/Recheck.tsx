import { styles } from './styles'
import type { Reason } from './useExpenseChange'
import { Warning } from './Warning'

interface RecheckProps {
  messages: Record<Reason, string>
  recheck: { reason: Reason; failed: boolean }
  onRetry: () => void
}

/** Aviso enquanto a despesa é recarregada; se a lista não vier, oferece tentar de novo. */
export function Recheck({ messages, recheck, onRetry }: RecheckProps) {
  return (
    <Warning message={messages[recheck.reason]}>
      {recheck.failed && (
        <button type="button" onClick={onRetry} className={styles.secondaryButton}>
          Recarregar a lista
        </button>
      )}
    </Warning>
  )
}
