import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { useBusyConfirmation } from './confirmation'
import { styles } from './styles'

interface ConfirmPanelProps {
  title: string
  description: string
  confirmLabel: string
  pendingLabel: string
  cancelLabel?: string
  pending: boolean
  /** Não pode confirmar: o resultado do envio anterior ainda não foi conferido. */
  blocked?: boolean
  /** Recusa ou falha do último envio. */
  error: string | null
  onConfirm: () => void
  onCancel: () => void
  /** Avisos e ações a mais, antes dos botões. */
  children?: ReactNode
}

/** Pede confirmação antes de uma ação que tira alguma coisa. */
export function ConfirmPanel({
  title,
  description,
  confirmLabel,
  pendingLabel,
  cancelLabel = 'Cancelar',
  pending,
  blocked = false,
  error,
  onConfirm,
  onCancel,
  children,
}: ConfirmPanelProps) {
  const id = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  useBusyConfirmation(pending)

  // A opção segura recebe o foco ao abrir e sempre que o painel volta a esperar uma escolha.
  useEffect(() => {
    if (!pending) cancelRef.current?.focus()
  }, [error, pending])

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
      {children}
      <div className="grid grid-cols-2 gap-2">
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          disabled={pending}
          className={styles.secondaryButton}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={pending || blocked}
          className={styles.dangerButton}
        >
          {pending ? pendingLabel : confirmLabel}
        </button>
      </div>
    </div>
  )
}
