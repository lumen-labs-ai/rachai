import { useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { mayHaveBeenSaved } from '../api/errors'
import { useCreateExpense, useExpenseList } from '../api/queries'
import type { Participant } from '../api/types'
import { ExpenseFields } from './ExpenseFields'
import { styles } from './styles'
import { Warning } from './Warning'
import { useExpenseDraft } from './useExpenseDraft'

// Depois de um envio sem resposta clara: só libera o reenvio com a lista recarregada.
type Check = 'reloading' | 'failed' | 'done' | null

const CHECK_MESSAGES = {
  reloading: 'Não deu para confirmar se a despesa foi salva. Recarregando a lista…',
  failed:
    'Não deu para confirmar se a despesa foi salva, e a lista não carregou. Recarregue a lista para poder reenviar.',
  done: 'Não deu para confirmar se a despesa foi salva. A lista foi recarregada: confira se ela já entrou antes de enviar de novo.',
}

interface ExpenseFormProps {
  groupId: string
  participants: Participant[]
  /** Busca os participantes de novo: a recusa pode vir de uma lista desatualizada. */
  reloadParticipants: () => unknown
}

/** Formulário de lançamento de uma despesa nova. */
export function ExpenseForm({ groupId, participants, reloadParticipants }: ExpenseFormProps) {
  const createExpense = useCreateExpense(groupId)
  const expenseList = useExpenseList(groupId)
  const draft = useExpenseDraft(participants)
  const [message, setMessage] = useState<string | null>(null)
  const [success, setSuccess] = useState('')
  const [check, setCheck] = useState<Check>(null)

  const successRef = useRef<HTMLParagraphElement>(null)
  // O estado só muda na renderização seguinte; a referência barra o envio duplo.
  const locked = useRef(false)

  const pending = createExpense.isPending
  const buttonDisabled = pending || check === 'reloading' || check === 'failed'

  async function reload() {
    locked.current = true
    setCheck('reloading')
    const loaded = (await expenseList.reload()) !== null
    setCheck(loaded ? 'done' : 'failed')
    locked.current = !loaded
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    if (locked.current) return

    setSuccess('')
    setMessage(null)
    setCheck(null)
    const expense = draft.validate()
    if (!expense) return

    locked.current = true
    createExpense.mutate(expense, {
      onSuccess: (created) => {
        locked.current = false
        draft.reset()
        setSuccess(`Despesa “${created.description}” lançada.`)
        // Foco na confirmação: no celular, não abre o teclado em cima da lista.
        successRef.current?.focus()
      },
      onError: (error) => {
        void reloadParticipants()
        if (mayHaveBeenSaved(error)) {
          void reload()
          return
        }
        locked.current = false
        setMessage(draft.showApiError(error))
      },
    })
  }

  return (
    <form
      ref={draft.formRef}
      onSubmit={handleSubmit}
      noValidate
      aria-labelledby="new-expense-title"
      className="flex flex-col gap-4"
    >
      <ExpenseFields
        draft={draft}
        participants={participants}
        locked={pending}
        onEdit={() => setSuccess('')}
      />

      {message && (
        <p role="alert" className={styles.fieldError}>
          {message}
        </p>
      )}
      {check && (
        <Warning message={CHECK_MESSAGES[check]}>
          {check === 'failed' && (
            <button type="button" onClick={() => void reload()} className={styles.secondaryButton}>
              Recarregar a lista
            </button>
          )}
        </Warning>
      )}

      <button type="submit" disabled={buttonDisabled} className={styles.primaryButton}>
        {pending ? 'Salvando…' : check === 'reloading' ? 'Conferindo a lista…' : 'Salvar despesa'}
      </button>
      {/* Sempre presente, para o leitor de tela anunciar quando o texto aparece. */}
      <p
        ref={successRef}
        role="status"
        tabIndex={-1}
        className="text-sm wrap-anywhere text-emerald-800"
      >
        {success}
      </p>
    </form>
  )
}
