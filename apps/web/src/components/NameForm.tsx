import { useId, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { ApiError, errorMessage } from '../api/errors'
import { textError } from '../lib/names'
import { styles } from './styles'

interface NameFormProps {
  label: string
  submitLabel: string
  pendingLabel: string
  requiredMessage: string
  maxChars: number
  successMessage: (name: string) => string
  mutation: {
    mutate: (
      name: string,
      options: { onSuccess: (created: { name: string }) => void; onSettled: () => void },
    ) => void
    reset: () => void
    isPending: boolean
    error: unknown
  }
}

// Erros sobre o nome digitado aparecem ligados ao campo.
function nameFieldMessage(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null
  if (error.code === 'participant_name_taken') return errorMessage(error)
  return error.fields.find((item) => item.field === 'name')?.message ?? null
}

// Os demais aparecem abaixo do formulário. A mensagem de um campo explica melhor que a geral.
function formMessage(error: unknown): string {
  return (error instanceof ApiError && error.fields[0]?.message) || errorMessage(error)
}

export function NameForm({
  label,
  submitLabel,
  pendingLabel,
  requiredMessage,
  maxChars,
  successMessage,
  mutation,
}: NameFormProps) {
  const id = useId()
  const errorId = `${id}-error`
  const inputRef = useRef<HTMLInputElement>(null)
  // `isPending` só muda na renderização seguinte; a referência barra o envio duplo.
  const sending = useRef(false)
  const [value, setValue] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const [success, setSuccess] = useState('')

  const invalidName = localError ?? nameFieldMessage(mutation.error)
  const message = invalidName ?? (mutation.error ? formMessage(mutation.error) : null)

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    if (sending.current) return

    setSuccess('')
    mutation.reset()
    const error = textError(value, maxChars, requiredMessage)
    setLocalError(error)
    inputRef.current?.focus()
    if (error) return

    sending.current = true
    mutation.mutate(value, {
      onSuccess: (created) => {
        setValue('')
        setSuccess(successMessage(created.name))
      },
      onSettled: () => {
        sending.current = false
        inputRef.current?.focus()
      },
    })
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-2">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          ref={inputRef}
          id={id}
          type="text"
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="done"
          value={value}
          // `readOnly` em vez de `disabled`: o campo não perde o foco durante o envio.
          readOnly={mutation.isPending}
          aria-invalid={invalidName ? true : undefined}
          aria-describedby={message ? errorId : undefined}
          onChange={(event) => {
            if (sending.current) return
            setValue(event.target.value)
            setLocalError(null)
            setSuccess('')
            mutation.reset()
          }}
          className={`${styles.input} ${invalidName ? 'border-red-700' : 'border-slate-500'}`}
        />
        <button
          type="submit"
          disabled={mutation.isPending}
          className={`${styles.primaryButton} shrink-0`}
        >
          {mutation.isPending ? pendingLabel : submitLabel}
        </button>
      </div>
      {message && (
        <p id={errorId} role="alert" className="text-sm font-medium text-red-700">
          {message}
        </p>
      )}
      {/* Sempre presente, para o leitor de tela anunciar quando o texto aparece. */}
      <p role="status" className="text-sm wrap-anywhere text-emerald-800">
        {success}
      </p>
    </form>
  )
}
