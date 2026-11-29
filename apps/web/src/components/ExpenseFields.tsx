import type { Participant } from '../api/types'
import { styles } from './styles'
import type { ExpenseDraft, Field } from './useExpenseDraft'

interface ExpenseFieldsProps {
  draft: ExpenseDraft
  participants: Participant[]
  /** Durante o envio: os campos não mudam. */
  locked: boolean
  onEdit?: () => void
}

export function ExpenseFields({ draft, participants, locked, onEdit }: ExpenseFieldsProps) {
  const { ids, errors } = draft
  const errorId = (field: Field) => `${ids[field]}-error`

  const describe = (field: Field) => ({
    'data-field': field,
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? errorId(field) : undefined,
  })

  const fieldError = (field: Field) =>
    errors[field] && (
      <p id={errorId(field)} role="alert" className={styles.fieldError}>
        {errors[field]}
      </p>
    )

  const border = (field: Field) => (errors[field] ? 'border-red-700' : 'border-slate-500')

  return (
    <>
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.description} className="font-semibold">
          Descrição
        </label>
        <input
          {...describe('description')}
          id={ids.description}
          type="text"
          autoComplete="off"
          autoCapitalize="sentences"
          enterKeyHint="next"
          value={draft.description}
          readOnly={locked}
          onChange={(event) => {
            draft.changeDescription(event.target.value)
            onEdit?.()
          }}
          className={`${styles.input} ${border('description')}`}
        />
        {fieldError('description')}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={ids.amount_cents} className="font-semibold">
          Valor (R$)
        </label>
        <input
          {...describe('amount_cents')}
          id={ids.amount_cents}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          value={draft.amount}
          readOnly={locked}
          onChange={(event) => {
            draft.changeAmount(event.target.value)
            onEdit?.()
          }}
          className={`${styles.input} ${border('amount_cents')}`}
        />
        {fieldError('amount_cents')}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={ids.paid_by_id} className="font-semibold">
          Quem pagou
        </label>
        <div className="relative">
          <select
            {...describe('paid_by_id')}
            id={ids.paid_by_id}
            value={draft.payerId}
            disabled={locked}
            onChange={(event) => {
              draft.changePayer(event.target.value)
              onEdit?.()
            }}
            // Sem a aparência nativa, que no Safari deixa o campo cinza, como desativado.
            className={`${styles.input} appearance-none pr-10 ${border('paid_by_id')}`}
          >
            <option value="">Escolha uma pessoa</option>
            {participants.map((participant) => (
              <option key={participant.id} value={participant.id}>
                {participant.name}
              </option>
            ))}
          </select>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-slate-600"
          >
            ▾
          </span>
        </div>
        {fieldError('paid_by_id')}
      </div>

      <fieldset
        disabled={locked}
        aria-describedby={errors.split_between_ids ? errorId('split_between_ids') : undefined}
        className="flex min-w-0 flex-col gap-1"
      >
        <legend className="mb-1 font-semibold">Quem divide</legend>
        <div
          className={`divide-y divide-slate-200 rounded-lg border bg-white ${errors.split_between_ids ? 'border-red-700' : 'border-slate-300'}`}
        >
          {participants.map((participant, index) => (
            <label key={participant.id} className="flex min-h-11 items-center gap-3 px-3 py-2">
              <input
                // O foco do erro vai para a primeira caixa.
                data-field={index === 0 ? 'split_between_ids' : undefined}
                type="checkbox"
                checked={draft.isChecked(participant.id)}
                onChange={() => {
                  draft.toggle(participant.id)
                  onEdit?.()
                }}
                className={`size-5 shrink-0 accent-emerald-700 ${styles.focusRing}`}
              />
              <span className="min-w-0 wrap-anywhere">{participant.name}</span>
            </label>
          ))}
        </div>
        {fieldError('split_between_ids')}
      </fieldset>
    </>
  )
}
