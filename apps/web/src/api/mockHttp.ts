// Peças comuns da API simulada: armazenamento, respostas e leitura do corpo.
import type { Expense, FieldError, Group, Member, Participant, Payment, User } from './types'

export const MOCK_STORAGE_KEY = 'rachai-mock-v1'

export type MockStorage = Pick<Storage, 'getItem' | 'setItem'>

export interface Database {
  users: (User & { password_digest: string })[]
  /** Faz o papel do cookie `HttpOnly` da sessão, que só existe com a API real. */
  session: { user_id: string; expires_at: number } | null
  /** O papel da conta (`role`) não é do grupo: vem de `members`. */
  groups: (Omit<Group, 'role'> & { deleted_at?: string })[]
  members: (Omit<Member, 'email'> & { group_id: string })[]
  participants: Participant[]
  expenses: Expense[]
  payments: Payment[]
}

export function load(storage: MockStorage): Database {
  const saved = storage.getItem(MOCK_STORAGE_KEY)
  const data = saved ? (JSON.parse(saved) as Partial<Database>) : {}
  // Dados salvos por versões anteriores não têm todas as listas, nem a versão da despesa.
  const db: Database = {
    users: [],
    session: null,
    groups: [],
    members: [],
    participants: [],
    expenses: [],
    payments: [],
    ...data,
  }
  db.expenses = db.expenses.map((expense) => ({ ...expense, version: expense.version ?? 1 }))
  return db
}

export function save(storage: MockStorage, db: Database): void {
  storage.setItem(MOCK_STORAGE_KEY, JSON.stringify(db))
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// `crypto.randomUUID` não existe em página aberta por http em um endereço de rede, como no
// celular. `getRandomValues` existe.
export function uuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
}

type Created = { created_at: string }

/** Agora, sempre depois do último registro: itens do mesmo milissegundo mantêm a ordem. */
export function timestamp(db: Database): string {
  const records: Created[] = [
    ...db.users,
    ...db.groups,
    ...db.members,
    ...db.participants,
    ...db.expenses,
    ...db.payments,
  ]
  const last = records.reduce((max, item) => Math.max(max, Date.parse(item.created_at)), 0)
  return new Date(Math.max(Date.now(), last + 1)).toISOString()
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export const noContent = () => new Response(null, { status: 204 })

export function failure(status: number, code: string, message: string, fields: FieldError[] = []) {
  return json(status, { error: { code, message, fields } })
}

export const methodNotAllowed = () => failure(405, 'method_not_allowed', 'Método não aceito.')

export function invalidFields(fields: FieldError[]) {
  return failure(400, 'validation_error', 'Dados inválidos.', fields)
}

export function invalid(field: string, code: string, message: string) {
  return invalidFields([{ field, code, message }])
}

export const problem = (field: string, code: string, message: string): FieldError => ({
  field,
  code,
  message,
})

/** Lê o corpo como objeto, ou devolve a resposta de erro. */
export function readObject(body: unknown): Record<string, unknown> | Response {
  if (typeof body !== 'string') return invalid('body', 'required', 'Envie os dados.')

  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return invalid('body', 'invalid_json', 'O corpo não é um JSON válido.')
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return invalid('body', 'invalid_type', 'O corpo precisa ser um objeto.')
  }
  return data as Record<string, unknown>
}

export const unknownFields = (data: object, accepted: string[]) =>
  Object.keys(data)
    .filter((key) => !accepted.includes(key))
    .map((key) => problem(key, 'unknown_field', 'Campo não aceito.'))
