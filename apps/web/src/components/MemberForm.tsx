import { useId, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { ApiError, errorMessage, hasCode } from '../api/errors'
import { useAddMember, useGroupCache } from '../api/queries'
import { credentialText, emailProblem } from '../lib/credentials'
import { styles } from './styles'

interface MemberFormProps {
  groupId: string
  /** A API recusou porque a conta não é (mais) a dona. */
  onOwnerRequired: (message: string) => void
}

/** O dono dá acesso ao grupo pelo e-mail de uma conta já cadastrada. */
export function MemberForm({ groupId, onOwnerRequired }: MemberFormProps) {
  const id = useId()
  const addMember = useAddMember(groupId)
  const cache = useGroupCache(groupId)
  const [email, setEmail] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const sending = useRef(false)

  function reject(error: unknown) {
    // O grupo pode ter sumido, ou o papel mudado.
    if (hasCode(error, 'group_not_found')) return cache.refresh()
    if (hasCode(error, 'owner_required')) {
      onOwnerRequired(errorMessage(error))
      return cache.refresh()
    }
    if (hasCode(error, 'user_not_found') || hasCode(error, 'already_member')) {
      return setFieldError(errorMessage(error))
    }
    const field = error instanceof ApiError ? error.fields.find((item) => item.field === 'email') : null
    if (field) return setFieldError(credentialText('email', field.code) ?? field.message)
    setFormError(errorMessage(error))
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    if (sending.current) return

    setSuccess('')
    setFormError(null)
    const problem = emailProblem(email)
    setFieldError(problem ? (credentialText('email', problem) ?? null) : null)
    inputRef.current?.focus()
    if (problem) return

    sending.current = true
    addMember.mutate(email, {
      onSuccess: (member) => {
        setEmail('')
        setSuccess(`Conta ${member.email} adicionada ao grupo.`)
      },
      onError: reject,
      onSettled: () => {
        sending.current = false
        inputRef.current?.focus()
      },
    })
  }

  const message = fieldError ?? formError

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-2">
      <label htmlFor={id} className="font-semibold">
        E-mail da pessoa
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          ref={inputRef}
          id={id}
          type="email"
          // É o e-mail de outra pessoa: não sugere o da própria conta.
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="done"
          value={email}
          readOnly={addMember.isPending}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={`${message ? `${id}-error ` : ''}${id}-help`}
          onChange={(event) => {
            setEmail(event.target.value)
            setFieldError(null)
            setFormError(null)
            setSuccess('')
          }}
          className={`${styles.input} ${fieldError ? 'border-red-700' : 'border-slate-500'}`}
        />
        <button
          type="submit"
          disabled={addMember.isPending}
          className={`${styles.primaryButton} shrink-0`}
        >
          {addMember.isPending ? 'Adicionando…' : 'Adicionar membro'}
        </button>
      </div>
      {message && (
        <p id={`${id}-error`} role="alert" className={styles.fieldError}>
          {message}
        </p>
      )}
      <p id={`${id}-help`} className="text-sm text-slate-600">
        A pessoa precisa ter conta. Combine com ela o e-mail antes: o Rachaí não confirma de
        quem ele é.
      </p>
      <p role="status" className="text-sm wrap-anywhere text-emerald-800">
        {success}
      </p>
    </form>
  )
}
