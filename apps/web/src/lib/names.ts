// Regras de nome de docs/api.md que a tela antecipa. As demais ficam com a API.
export const GROUP_NAME_MAX = 80
export const PARTICIPANT_NAME_MAX = 50
export const DESCRIPTION_MAX = 100
/** Limite do texto como foi digitado, contando espaços ("Texto bruto" no contrato). */
export const RAW_TEXT_MAX = 1000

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
  // Como na API, os dois limites mostram o do campo: é o número que a pessoa precisa saber.
  const tooLong = `${subject} pode ter no máximo ${max} caracteres.`
  // O texto bruto é conferido antes de normalizar.
  if ([...value].length > RAW_TEXT_MAX) return tooLong
  const text = normalizeName(value)
  if (!text) return requiredMessage
  // Conta caracteres Unicode: `text.length` contaria um emoji como 2 ou mais.
  return [...text].length > max ? tooLong : null
}
