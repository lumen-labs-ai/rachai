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

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : GENERIC_ERROR_MESSAGE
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
