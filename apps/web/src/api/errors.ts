import type { FieldError } from './types'

export const GENERIC_ERROR_MESSAGE =
  'Não foi possível falar com o servidor. Verifique a conexão e tente de novo.'

/** Erro de uma chamada à API. A tela decide o que fazer pelo `code`, que é estável. */
export class ApiError extends Error {
  /** `null` quando não houve resposta (rede fora ou tempo esgotado). */
  readonly status: number | null
  readonly code: string
  readonly fields: FieldError[]

  constructor(status: number | null, code: string, message: string, fields: FieldError[] = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
  }
}

// Textos da tela, escolhidos pelo `code`. A `message` da API só aparece para código que a
// tela não conhece.
const TEXTS: Record<string, string> = {
  invalid_credentials: 'E-mail ou senha incorretos.',
  email_taken: 'Já existe uma conta com este e-mail.',
  too_many_attempts: 'Muitas tentativas. Tente de novo em alguns minutos.',
  origin_not_allowed:
    'A API não aceitou o endereço usado para abrir o Rachaí. Abra pelo endereço configurado.',
  group_not_found: 'Grupo não encontrado.',
  owner_required: 'Só o dono do grupo pode fazer isso.',
  user_not_found: 'Não encontramos conta com este e-mail.',
  already_member: 'Esta conta já faz parte do grupo.',
  member_not_found: 'Esta pessoa já não faz parte do grupo.',
  owner_cannot_leave: 'O dono não pode sair do grupo nem ser removido.',
  participant_name_taken: 'Já existe um participante com esse nome no grupo.',
  payload_too_large: 'A requisição é grande demais.',
  payment_exceeds_balance: 'Este valor passa do que está em aberto',
  payment_not_found: 'Este pagamento não existe mais.',
  participant_in_use: 'Este participante já aparece em despesas ou pagamentos',
  participant_not_found: 'Este participante não existe mais.',
}

export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return GENERIC_ERROR_MESSAGE
  return TEXTS[error.code] ?? error.message
}

export function hasCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code
}

/**
 * Sem uma recusa clara (4xx), não dá para saber se o item foi salvo: pode ter faltado
 * resposta, o servidor falhado no meio ou a resposta vindo fora do formato.
 */
export function mayHaveBeenSaved(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status === null) return true
  return error.status < 400 || error.status >= 500
}

/** O grupo do endereço não existe, ou o identificador nem é um UUID. */
export function isGroupNotFound(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  return error.code === 'group_not_found' || error.fields.some((item) => item.field === 'group_id')
}
