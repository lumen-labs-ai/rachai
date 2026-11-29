import { describe, expect, it } from 'vitest'
import {
  DESCRIPTION_MAX,
  GROUP_NAME_MAX,
  PARTICIPANT_NAME_MAX,
  RAW_TEXT_MAX,
  textError,
} from './names'

describe('mensagem de texto longo demais', () => {
  it.each([
    ['nome do grupo', GROUP_NAME_MAX, 'O nome', 'O nome pode ter no máximo 80 caracteres.'],
    [
      'nome do participante',
      PARTICIPANT_NAME_MAX,
      'O nome',
      'O nome pode ter no máximo 50 caracteres.',
    ],
    [
      'descrição',
      DESCRIPTION_MAX,
      'A descrição',
      'A descrição pode ter no máximo 100 caracteres.',
    ],
  ])('%s: cita o limite do campo, no limite do campo e no bruto', (_field, max, subject, message) => {
    const check = (value: string) => textError(value, max, 'obrigatório', subject)

    expect(check('a'.repeat(max))).toBeNull()
    expect(check('a'.repeat(max + 1))).toBe(message)
    // Até o limite bruto, os espaços das pontas não contam.
    expect(check('a' + ' '.repeat(RAW_TEXT_MAX - 1))).toBeNull()
    expect(check('a' + ' '.repeat(RAW_TEXT_MAX))).toBe(message)
    // O bruto é conferido antes de normalizar: só espaços também é longo demais.
    expect(check(' '.repeat(RAW_TEXT_MAX + 1))).toBe(message)
  })
})
