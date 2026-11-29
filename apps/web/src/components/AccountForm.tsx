import { useId, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { ApiError, errorMessage, hasCode } from '../api/errors'
import type { Credentials } from '../api/types'
import { credentialText, emailProblem, passwordProblem } from '../lib/credentials'
import { styles } from './styles'

type Field = 'email' | 'password'
type Errors = Partial<Record<Field, string>>

interface AccountFormProps {
  mode: 'login' | 'register'
  mutation: {
    mutate: (credentials: Credentials, options: { onError: (error: unknown) => void }) => void
    isPending: boolean
  }
}

/** E-mail e senha, para entrar ou criar a conta. */
export function AccountForm({ mode, mutation }: AccountFormProps) {
  const registering = mode === 'register'
  const id = useId()
  const ids = { email: `${id}-email`, password: `${id}-password` }
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [message, setMessage] = useState<string | null>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  // O estado só muda na renderização seguinte; a referência barra o envio duplo.
  const sending = useRef(false)

  function show(found: Errors) {
    setErrors(found)
    if (found.email) emailRef.current?.focus()
    else if (found.password) passwordRef.current?.focus()
  }

  // No login não se aplicam as regras do cadastro, para não dizer o que está errado.
  function validate(): Errors {
    const code = (field: Field) => {
      if (registering) return field === 'email' ? emailProblem(email) : passwordProblem(password)
      return (field === 'email' ? email : password).trim() ? null : 'required'
    }
    const text = (field: Field) => {
      const found = code(field)
      return found ? credentialText(field, found) : undefined
    }
    return { email: text('email'), password: text('password') }
  }

  function reject(error: unknown) {
    const invalid = error instanceof ApiError && error.code === 'validation_error'
    if (registering && hasCode(error, 'email_taken')) return show({ email: errorMessage(error) })
    if (registering && invalid) {
      const found: Errors = {}
      for (const item of error.fields) {
        if (item.field === 'email' || item.field === 'password') {
          found[item.field] = credentialText(item.field, item.code) ?? item.message
        }
      }
      if (found.email || found.password) return show(found)
    }
    // Um dado recusado no login é só mais uma credencial errada.
    setMessage(
      !registering && invalid ? 'E-mail ou senha incorretos.' : errorMessage(error),
    )
    passwordRef.current?.focus()
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    if (sending.current) return

    setMessage(null)
    const found = validate()
    show(found)
    if (found.email || found.password) return

    sending.current = true
    mutation.mutate(
      { email, password },
      {
        onError: (error) => {
          sending.current = false
          reject(error)
        },
      },
    )
  }

  const describe = (field: Field, help?: string) => ({
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby':
      [errors[field] && `${ids[field]}-error`, help].filter(Boolean).join(' ') || undefined,
  })
  const fieldError = (field: Field) =>
    errors[field] && (
      <p id={`${ids[field]}-error`} role="alert" className={styles.fieldError}>
        {errors[field]}
      </p>
    )
  const border = (field: Field) => (errors[field] ? 'border-red-700' : 'border-slate-500')
  const help = `${ids.password}-help`

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.email} className="font-semibold">
          E-mail
        </label>
        <input
          {...describe('email')}
          ref={emailRef}
          id={ids.email}
          name="email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="next"
          value={email}
          readOnly={mutation.isPending}
          onChange={(event) => {
            setEmail(event.target.value)
            setErrors((current) => ({ ...current, email: undefined }))
            setMessage(null)
          }}
          className={`${styles.input} ${border('email')}`}
        />
        {fieldError('email')}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={ids.password} className="font-semibold">
          Senha
        </label>
        <div className="flex gap-2">
          <input
            {...describe('password', registering ? help : undefined)}
            ref={passwordRef}
            id={ids.password}
            name="password"
            type={visible ? 'text' : 'password'}
            autoComplete={registering ? 'new-password' : 'current-password'}
            autoCapitalize="none"
            spellCheck={false}
            value={password}
            readOnly={mutation.isPending}
            onChange={(event) => {
              setPassword(event.target.value)
              setErrors((current) => ({ ...current, password: undefined }))
              setMessage(null)
            }}
            className={`${styles.input} ${border('password')}`}
          />
          <button
            type="button"
            aria-pressed={visible}
            aria-label="Mostrar senha"
            onClick={() => setVisible((current) => !current)}
            className={`${styles.secondaryButton} shrink-0`}
          >
            {visible ? 'Ocultar' : 'Mostrar'}
          </button>
        </div>
        {registering && (
          <p id={help} className="text-sm text-slate-600">
            De 5 a 128 caracteres. Não precisa ser complexa, e pode ter espaços.
          </p>
        )}
        {fieldError('password')}
      </div>

      {message && (
        <p role="alert" className={styles.fieldError}>
          {message}
        </p>
      )}

      <button type="submit" disabled={mutation.isPending} className={styles.primaryButton}>
        {registering
          ? mutation.isPending
            ? 'Criando conta…'
            : 'Criar conta'
          : mutation.isPending
            ? 'Entrando…'
            : 'Entrar'}
      </button>
    </form>
  )
}
