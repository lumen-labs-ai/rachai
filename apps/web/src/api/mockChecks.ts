// Conferência dos campos na API simulada.
import { AMOUNT_MAX_CENTS } from '../lib/money'
import { normalizeName, RAW_TEXT_MAX } from '../lib/names'
import { invalidFields, problem, readObject, unknownFields, UUID } from './mockHttp'
import type { FieldError } from './types'

/** Texto de nome ou descrição: devolve o texto normalizado ou o erro do campo. */
export function checkText(
  value: unknown,
  field: string,
  max: number,
  subject: string,
): string | FieldError {
  if (value === undefined || value === null) return problem(field, 'required', 'Campo obrigatório.')
  if (typeof value !== 'string') return problem(field, 'invalid_type', 'Precisa ser texto.')

  // Como na API, o texto bruto longo demais recebe a mensagem do limite do campo.
  const tooLong = () => problem(field, 'too_long', `${subject} pode ter no máximo ${max} caracteres.`)
  if ([...value].length > RAW_TEXT_MAX) return tooLong()

  const normalized = normalizeName(value)
  if (!normalized) return problem(field, 'required', 'Campo obrigatório.')
  if ([...normalized].length > max) return tooLong()
  return normalized
}

/** Valida o corpo de um POST de nome. Devolve o nome normalizado ou a resposta de erro. */
export function readName(body: unknown, max: number): string | Response {
  const data = readObject(body)
  if (data instanceof Response) return data

  const [unknownField] = unknownFields(data, ['name'])
  if (unknownField) return invalidFields([unknownField])

  const name = checkText(data.name, 'name', max, 'O nome')
  return typeof name === 'string' ? name : invalidFields([name])
}

export function checkAmount(value: unknown): number | FieldError {
  const field = 'amount_cents'
  if (value === undefined || value === null) return problem(field, 'required', 'Informe o valor.')
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return problem(field, 'invalid_type', 'O valor precisa ser um inteiro em centavos.')
  }
  if (value < 1 || value > AMOUNT_MAX_CENTS) {
    return problem(field, 'out_of_range', 'O valor precisa ficar entre R$ 0,01 e R$ 1.000.000,00.')
  }
  return value
}

export function checkId(value: unknown, field: string): string | FieldError {
  if (value === undefined || value === null) return problem(field, 'required', 'Campo obrigatório.')
  if (typeof value !== 'string') return problem(field, 'invalid_type', 'Precisa ser texto.')
  if (!UUID.test(value)) return problem(field, 'invalid_format', 'Identificador inválido.')
  return value.toLowerCase()
}

/** `split_between_ids`, na ordem de conferência do contrato. `undefined`: todos. */
