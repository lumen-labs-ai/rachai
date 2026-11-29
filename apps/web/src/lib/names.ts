// Regras de nome de docs/api.md que a tela antecipa. As demais ficam com a API.
export const GROUP_NAME_MAX = 80
export const PARTICIPANT_NAME_MAX = 50
export const DESCRIPTION_MAX = 100

/** Normaliza como a API: NFC, sem espaços nas pontas e um espaço por sequência. */
export function normalizeName(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\p{White_Space}+/gu, ' ')
    .replace(/^ | $/g, '')
}

/** Mensagem de erro do texto (nome ou descrição), ou `null` se ele pode ser enviado. */
export function textError(
  value: string,
  max: number,
  requiredMessage: string,
  subject = 'O nome',
): string | null {
  const text = normalizeName(value)
  if (!text) return requiredMessage
  // Conta caracteres Unicode: `text.length` contaria um emoji como 2 ou mais.
  if ([...text].length > max) return `${subject} pode ter no máximo ${max} caracteres.`
  return null
}
