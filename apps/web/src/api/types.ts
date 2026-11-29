// Formatos definidos em docs/api.md. Os nomes dos campos são os da API.
/** Papel da conta no grupo. */
export type Role = 'owner' | 'member'

export interface Group {
  id: string
  name: string
  created_at: string
  /** Papel da conta que pediu. */
  role: Role
}

export interface User {
  id: string
  email: string
  created_at: string
}

export interface Member {
  user_id: string
  email: string
  role: Role
  /** Quando passou a ter acesso ao grupo. */
  created_at: string
}

export interface Credentials {
  email: string
  password: string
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
  /** Sobe a cada edição. Vai junto ao editar ou excluir. */
  version: number
}

export interface NewExpense {
  description: string
  amount_cents: number
  paid_by_id: string
  /** Ausente: todos os participantes que o grupo tem no momento. */
  split_between_ids?: string[]
}

/** Na edição, `split_between_ids` ausente mantém as pessoas que já estão na divisão. */
export interface ExpenseChanges extends NewExpense {
  version: number
}

export interface Balance {
  participant_id: string
  paid_cents: number
  share_cents: number
  /** Pagamentos feitos e recebidos, sem os cancelados. */
  sent_cents: number
  received_cents: number
  /** Positivo: tem a receber. Negativo: deve. */
  balance_cents: number
}

export interface Transfer {
  from_participant_id: string
  to_participant_id: string
  amount_cents: number
}

export interface Balances {
  balances: Balance[]
  transfers: Transfer[]
}

export interface NewPayment {
  from_participant_id: string
  to_participant_id: string
  amount_cents: number
}

export interface Payment extends NewPayment {
  id: string
  group_id: string
  created_at: string
  /** Quando foi desfeito; `null` se vale. */
  canceled_at: string | null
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
