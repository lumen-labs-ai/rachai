import { useEffect, useId, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { ApiError, errorMessage, hasCode, mayHaveBeenSaved } from '../api/errors'
import {
  useDeleteParticipant,
  useGroupCache,
  useReloadParticipants,
  useRenameParticipant,
} from '../api/queries'
import type { Participant } from '../api/types'
import { PARTICIPANT_NAME_MAX, textError } from '../lib/names'
import { useBusyConfirmation, useConfirmations } from './confirmation'
import { ConfirmPanel } from './ConfirmPanel'
import { ReloadWarning } from './ReloadWarning'
import { styles } from './styles'
import { useReloadGate } from './useReloadGate'

interface ParticipantProps {
  groupId: string
  participant: Participant
  /** Aviso que continua na tela mesmo que a pessoa saia da lista. */
  onFinished: (message: string, failed: boolean) => void
  onOpen: () => void
}

/** O participante não existe mais, ou a conta deixou de ser a dona. */
const outdated = (error: unknown) =>
  hasCode(error, 'participant_not_found') || hasCode(error, 'owner_required')

function RenameForm({
  groupId,
  participant,
  onFinished,
  onClose,
}: Omit<ParticipantProps, 'onOpen'> & { onClose: () => void }) {
  const id = useId()
  const rename = useRenameParticipant(groupId)
  const cache = useGroupCache(groupId)
  const [name, setName] = useState(participant.name)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const sending = useRef(false)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    if (sending.current) return

    setFormError(null)
    const problem = textError(name, PARTICIPANT_NAME_MAX, 'Digite o nome do participante.')
    setFieldError(problem)
    inputRef.current?.focus()
    if (problem) return

    sending.current = true
    rename.mutate(
      { id: participant.id, name },
      {
        onSuccess: (renamed) => {
          onFinished(`Nome alterado para “${renamed.name}”.`, false)
          onClose()
        },
        onError: (error) => {
          if (outdated(error)) {
            onFinished(errorMessage(error), true)
            cache.refresh()
            return onClose()
          }
          const field =
            error instanceof ApiError ? error.fields.find((item) => item.field === 'name') : null
          if (hasCode(error, 'participant_name_taken')) setFieldError(errorMessage(error))
          else if (field) setFieldError(field.message)
          else setFormError(errorMessage(error))
          cache.refresh()
        },
        onSettled: () => {
          sending.current = false
        },
      },
    )
  }

  const message = fieldError ?? formError

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !rename.isPending) onClose()
      }}
      noValidate
      className="flex flex-col gap-2"
    >
      <label htmlFor={id} className="font-semibold wrap-anywhere">
        Novo nome de {participant.name}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="text"
        autoComplete="off"
        autoCapitalize="words"
        enterKeyHint="done"
        value={name}
        readOnly={rename.isPending}
        aria-invalid={fieldError ? true : undefined}
        aria-describedby={message ? `${id}-error` : undefined}
        onChange={(event) => {
          setName(event.target.value)
          setFieldError(null)
          setFormError(null)
        }}
        className={`${styles.input} ${fieldError ? 'border-red-700' : 'border-slate-500'}`}
      />
      {message && (
        <p id={`${id}-error`} role="alert" className={styles.fieldError}>
          {message}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={rename.isPending}
          className={styles.secondaryButton}
        >
          Cancelar
        </button>
        <button type="submit" disabled={rename.isPending} className={styles.primaryButton}>
          {rename.isPending ? 'Salvando…' : 'Salvar nome'}
        </button>
      </div>
    </form>
  )
}

function DeletePanel({
  groupId,
  participant,
  onFinished,
  onClose,
}: Omit<ParticipantProps, 'onOpen'> & { onClose: () => void }) {
  const remove = useDeleteParticipant(groupId)
  const cache = useGroupCache(groupId)
  const reload = useReloadParticipants(groupId)
  const gate = useReloadGate()
  const [error, setError] = useState<string | null>(null)
  const sending = useRef(false)
  const pending = remove.isPending || gate.state === 'loading'
  useBusyConfirmation(pending)

  function finish(message: string, failed = false) {
    onClose()
    onFinished(message, failed)
  }

  async function confirm() {
    if (sending.current) return
    sending.current = true
    setError(null)
    const deleted = `“${participant.name}” saiu do grupo.`
    try {
      await remove.mutateAsync(participant.id)
      finish(deleted)
    } catch (failure) {
      if (outdated(failure)) {
        finish(errorMessage(failure), true)
        cache.refresh()
      } else if (mayHaveBeenSaved(failure)) {
        void gate.run(reload, (list) => {
          if (!list.some((item) => item.id === participant.id)) return finish(deleted)
          setError(
            'Não deu para confirmar a exclusão, e o participante continua na lista. Você pode tentar de novo.',
          )
        })
      } else {
        setError(errorMessage(failure))
      }
    } finally {
      sending.current = false
    }
  }

  return (
    <ConfirmPanel
      title={`Excluir o participante “${participant.name}”?`}
      description="Só é possível excluir quem nunca apareceu em despesas ou pagamentos. Não dá para desfazer."
      confirmLabel="Excluir"
      pendingLabel="Excluindo…"
      pending={pending}
      blocked={gate.state !== 'idle'}
      error={error}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      <ReloadWarning
        state={gate.state}
        reason="Não deu para confirmar a exclusão."
        onRetry={gate.retry}
      />
    </ConfirmPanel>
  )
}

/** Um participante, com as ações do dono. */
export function ParticipantRow({ onOpen, ...props }: ParticipantProps) {
  const { participant } = props
  const confirmations = useConfirmations()
  const key = `participant:${participant.id}`
  const [renaming, setRenaming] = useState(false)
  const renameRef = useRef<HTMLButtonElement>(null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const focusNext = useRef<'rename' | 'delete' | null>(null)
  const deleting = confirmations.current === key

  useEffect(() => {
    if (renaming || deleting || !focusNext.current) return
    const target = focusNext.current === 'rename' ? renameRef : deleteRef
    target.current?.focus()
    focusNext.current = null
  }, [renaming, deleting])

  if (renaming) {
    return (
      <li className="px-4 py-3">
        <RenameForm
          {...props}
          onClose={() => {
            focusNext.current = 'rename'
            setRenaming(false)
          }}
        />
      </li>
    )
  }

  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="min-w-0 wrap-anywhere">{participant.name}</span>
        {!deleting && (
          <span className="ml-auto flex gap-2">
            <button
              ref={renameRef}
              type="button"
              onClick={() => {
                onOpen()
                setRenaming(true)
              }}
              aria-label={`Editar participante ${participant.name}`}
              className={styles.secondaryButton}
            >
              Editar
            </button>
            <button
              ref={deleteRef}
              type="button"
              onClick={() => {
                onOpen()
                confirmations.open(key)
              }}
              disabled={confirmations.busy}
              aria-label={`Excluir participante ${participant.name}`}
              className={styles.dangerOutlineButton}
            >
              Excluir
            </button>
          </span>
        )}
      </div>
      {deleting && (
        <DeletePanel
          {...props}
          onClose={() => {
            focusNext.current = 'delete'
            confirmations.close(key)
          }}
        />
      )}
    </li>
  )
}
