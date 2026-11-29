import { useEffect, useId, useRef } from 'react'
import { styles } from './styles'

interface ConfirmPanelProps {
  title: string
  description: string
  confirmLabel: string
  pendingLabel: string
  pending: boolean
  /** Recusa ou falha do último envio. */
  error: string | null
  onConfirm: () => void
  onCancel: () => void
}

/** Pede confirmação antes de uma ação que tira alguma coisa. */
export function ConfirmPanel({
  title,
  description,
  confirmLabel,
  pendingLabel,
  pending,
  error,
  onConfirm,
  onCancel,
}: ConfirmPanelProps) {
  const id = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)

  // A opção segura recebe o foco ao abrir e depois de uma falha.
  useEffect(() => {
    cancelRef.current?.focus()
  }, [error])

  return (
    <div
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !pending) onCancel()
      }}
      className="flex flex-col gap-3 rounded-lg border-2 border-red-700 bg-red-50 p-3"
    >
      <h3 id={`${id}-title`} className="font-semibold wrap-anywhere">
        {title}
      </h3>
      <p id={`${id}-text`} className="text-sm wrap-anywhere">
        {description}
      </p>
      {error && (
        <p role="alert" className={styles.fieldError}>
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          disabled={pending}
          className={styles.secondaryButton}
        >
          Cancelar
        </button>
        <button type="button" onClick={onConfirm} disabled={pending} className={styles.dangerButton}>
          {pending ? pendingLabel : confirmLabel}
        </button>
      </div>
    </div>
  )
}
