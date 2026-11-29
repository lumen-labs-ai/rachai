// Regras de e-mail e senha de docs/api.md ("Contas"). Os códigos são os da API.
export const EMAIL_MAX = 254
export const PASSWORD_MIN = 15
export const PASSWORD_MAX = 128

const EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/

/** Como a API: sem os espaços das pontas e em minúsculas. */
export function cleanEmail(value: string): string {
  return value.trim().toLowerCase()
}

/** O código do erro de um e-mail no cadastro ou na adição de membro, ou `null`. */
export function emailProblem(value: string): 'required' | 'too_long' | 'invalid_format' | null {
  const email = cleanEmail(value)
  if (!email) return 'required'
  if (email.length > EMAIL_MAX) return 'too_long'
  return EMAIL.test(email) ? null : 'invalid_format'
}

/** O código do erro de uma senha no cadastro, ou `null`. A senha não é aparada. */
export function passwordProblem(value: string): 'required' | 'too_short' | 'too_long' | null {
  if (!value.trim()) return 'required'
  // Caracteres Unicode, depois de normalizar: um emoji conta como 1.
  const length = [...value.normalize('NFC')].length
  if (length < PASSWORD_MIN) return 'too_short'
  return length > PASSWORD_MAX ? 'too_long' : null
}

const EMAIL_TEXTS: Record<string, string> = {
  required: 'Digite o e-mail.',
  invalid_format: 'Digite um e-mail válido, como nome@exemplo.com.',
  too_long: `O e-mail pode ter no máximo ${EMAIL_MAX} caracteres.`,
}

const PASSWORD_TEXTS: Record<string, string> = {
  required: 'Digite a senha.',
  too_short: `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`,
  too_long: `A senha pode ter no máximo ${PASSWORD_MAX} caracteres.`,
  invalid_characters: 'A senha tem caracteres não permitidos.',
}

/** Texto da tela para um erro de campo, escolhido pelo código. */
export function credentialText(field: 'email' | 'password', code: string): string | undefined {
  return (field === 'email' ? EMAIL_TEXTS : PASSWORD_TEXTS)[code]
}
