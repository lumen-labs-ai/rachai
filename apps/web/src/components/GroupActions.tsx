import { useEffect, useId, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { useNavigate } from 'react-router'
import { ApiError, errorMessage, hasCode, mayHaveBeenSaved } from '../api/errors'
import { useDeleteGroup, useGroupCache, useReloadGroups, useRenameGroup } from '../api/queries'
import type { Group } from '../api/types'
import { GROUP_NAME_MAX, textError } from '../lib/names'
import { useBusyConfirmation, useConfirmations } from './confirmation'
import { ConfirmPanel } from './ConfirmPanel'
import { ReloadWarning } from './ReloadWarning'
import { styles } from './styles'
import { useReloadGate } from './useReloadGate'

const DELETE_KEY = 'group'

function RenameForm({ group, onClose }: { group: Group; onClose: (saved: boolean) => void }) {
  const id = useId()
  const rename = useRenameGroup(group.id)
  const cache = useGroupCache(group.id)
  const [name, setName] = useState(group.name)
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
    const problem = textError(name, GROUP_NAME_MAX, 'Digite o nome do grupo.')
    setFieldError(problem)
    inputRef.current?.focus()
    if (problem) return

    sending.current = true
    rename.mutate(name, {
      onSuccess: () => onClose(true),
      onError: (error) => {
        const field =
          error instanceof ApiError ? error.fields.find((item) => item.field === 'name') : null
        if (field) setFieldError(field.message)
        else setFormError(errorMessage(error))
        // O grupo pode ter sumido, ou o papel mudado.
        cache.refresh()
      },
      onSettled: () => {
        sending.current = false
      },
    })
  }

  const message = fieldError ?? formError

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !rename.isPending) onClose(false)
      }}
      noValidate
      className={`flex flex-col gap-2 p-3 ${styles.card}`}
    >
      <label htmlFor={id} className="font-semibold">
        Novo nome do grupo
      </label>
      <input
        ref={inputRef}
        id={id}
        type="text"
        autoComplete="off"
        autoCapitalize="sentences"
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
          onClick={() => onClose(false)}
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

function DeleteGroup({ group, onClose }: { group: Group; onClose: () => void }) {
  const remove = useDeleteGroup(group.id)
  const cache = useGroupCache(group.id)
  const reloadGroups = useReloadGroups()
  const gate = useReloadGate()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const sending = useRef(false)
  const pending = remove.isPending || gate.state === 'loading'
  useBusyConfirmation(pending)

  function deleted() {
    // A lista apaga o que estava guardado do grupo, já com esta tela fechada.
    const state = { notice: 'deleted', name: group.name, groupId: group.id }
    void navigate('/', { replace: true, state })
  }

  async function confirm() {
    if (sending.current) return
    sending.current = true
    setError(null)
    try {
      await remove.mutateAsync()
      deleted()
    } catch (failure) {
      if (hasCode(failure, 'group_not_found')) {
        deleted()
      } else if (mayHaveBeenSaved(failure)) {
        void gate.run(reloadGroups, (groups) => {
          if (!groups.some((item) => item.id === group.id)) return deleted()
          setError(
            'Não deu para confirmar a exclusão, e o grupo continua na lista. Você pode tentar de novo.',
          )
        })
      } else {
        setError(errorMessage(failure))
        cache.refresh()
      }
    } finally {
      sending.current = false
    }
  }

  return (
    <ConfirmPanel
      title={`Excluir o grupo “${group.name}”?`}
      description="O grupo deixa de aparecer para todos os membros, inclusive você. Não dá para desfazer pela tela."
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

/** Renomear e excluir o grupo: só o dono. */
export function GroupActions({ group }: { group: Group }) {
  const confirmations = useConfirmations()
  const [renaming, setRenaming] = useState(false)
  const [saved, setSaved] = useState('')
  const renameRef = useRef<HTMLButtonElement>(null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const focusNext = useRef<'rename' | 'delete' | null>(null)
  const deleting = confirmations.current === DELETE_KEY

  // Ao fechar, o foco volta para o botão que abriu.
  useEffect(() => {
    if (renaming || deleting || !focusNext.current) return
    const target = focusNext.current === 'rename' ? renameRef : deleteRef
    target.current?.focus()
    focusNext.current = null
  }, [renaming, deleting])

  if (renaming) {
    return (
      <RenameForm
        group={group}
        onClose={(done) => {
          focusNext.current = 'rename'
          setSaved(done ? 'Nome do grupo alterado.' : '')
          setRenaming(false)
        }}
      />
    )
  }

  if (deleting) {
    return (
      <DeleteGroup
        group={group}
        onClose={() => {
          focusNext.current = 'delete'
          confirmations.close(DELETE_KEY)
        }}
      />
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-2 gap-2">
        <button
          ref={renameRef}
          type="button"
          onClick={() => {
            setSaved('')
            setRenaming(true)
          }}
          className={styles.secondaryButton}
        >
          Editar grupo
        </button>
        <button
          ref={deleteRef}
          type="button"
          onClick={() => {
            setSaved('')
            confirmations.open(DELETE_KEY)
          }}
          disabled={confirmations.busy}
          className={styles.dangerOutlineButton}
        >
          Excluir grupo
        </button>
      </div>
      <p role="status" className="text-sm text-emerald-800">
        {saved}
      </p>
    </div>
  )
}
