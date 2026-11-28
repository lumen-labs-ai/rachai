// Regras de nome de docs/api.md que a tela antecipa. As demais ficam com a API.
export const GROUP_NAME_MAX = 80
export const PARTICIPANT_NAME_MAX = 50

/** Normaliza como a API: NFC, sem espaços nas pontas e um espaço por sequência. */
export function normalizeName(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\p{White_Space}+/gu, ' ')
    .replace(/^ | $/g, '')
}

/** Mensagem de erro do nome, ou `null` se ele pode ser enviado. */
export function nameError(value: string, max: number, requiredMessage: string): string | null {
  const name = normalizeName(value)
  if (!name) return requiredMessage
  // Conta caracteres Unicode: `name.length` contaria um emoji como 2 ou mais.
  if ([...name].length > max) return `O nome pode ter no máximo ${max} caracteres.`
  return null
}
