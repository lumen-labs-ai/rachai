// Formatos definidos em docs/api.md. Os nomes dos campos são os da API.
export interface Group {
  id: string
  name: string
  created_at: string
}

export interface Participant {
  id: string
  group_id: string
  name: string
  created_at: string
}

export interface Share {
  participant_id: string
  share_cents: number
}

export interface Expense {
  id: string
  group_id: string
  description: string
  amount_cents: number
  paid_by_id: string
  shares: Share[]
  created_at: string
}

export interface NewExpense {
  description: string
  amount_cents: number
  paid_by_id: string
  /** Ausente: todos os participantes que o grupo tem no momento. */
  split_between_ids?: string[]
}

export interface FieldError {
  field: string
  code: string
  message: string
}

export interface ErrorBody {
  error: {
    code: string
    message: string
    fields: FieldError[]
  }
}
