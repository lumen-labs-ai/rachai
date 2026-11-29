import { describe, expect, it } from 'vitest'
import { formatAmountInput, formatCents, parseAmount } from './money'

describe('valor em reais para centavos (tabela de docs/api.md)', () => {
  it.each([
    ['12', 1200],
    ['12,5', 1250],
    ['12,50', 1250],
    ['12,05', 1205],
    ['0,01', 1],
    ['0,50', 50],
    ['1234,56', 123456],
    ['1.234,56', 123456],
    ['1.234', 123400],
    ['R$ 1.000.000,00', 100000000],
    ['R$ 12,50', 1250],
    ['  R$12,50  ', 1250],
    // Valores que erram com `parseFloat(x) * 100`.
    ['0,29', 29],
    ['1,15', 115],
    ['4,35', 435],
  ])('aceita "%s"', (text, cents) => {
    expect(parseAmount(text)).toEqual({ cents })
  })

  it.each([
    ['12.34', 'Use vírgula para os centavos, como 12,50.'],
    ['0.500', 'Valor inválido.'],
    ['0,005', 'Use no máximo 2 casas depois da vírgula.'],
    ['12,', 'Valor inválido.'],
    ['012,50', 'Valor inválido.'],
    ['0012', 'Valor inválido.'],
    ['01.234,56', 'Valor inválido.'],
    ['1,234.56', 'Valor inválido.'],
    ['12.34,00', 'Valor inválido.'],
    ['1e3', 'Valor inválido.'],
    ['r$ 12', 'Valor inválido.'],
    ['doze', 'Valor inválido.'],
    ['', 'Digite o valor.'],
    ['R$ ', 'Digite o valor.'],
    ['-1', 'O valor precisa ser maior que zero.'],
    ['0', 'O valor precisa ser maior que zero.'],
    ['0,00', 'O valor precisa ser maior que zero.'],
    ['1.000.000,01', 'O valor máximo é'],
    ['99999999999999999999', 'O valor máximo é'],
  ])('recusa "%s"', (text, message) => {
    expect(parseAmount(text)).toEqual({ error: expect.stringContaining(message) })
  })
})

describe('centavos para exibição', () => {
  it.each([
    [0, 'R$ 0,00'],
    [1, 'R$ 0,01'],
    [10, 'R$ 0,10'],
    [334, 'R$ 3,34'],
    [1000, 'R$ 10,00'],
    [-1, '-R$ 0,01'],
    [-123456, '-R$ 1.234,56'],
    [123456, 'R$ 1.234,56'],
    [100000000, 'R$ 1.000.000,00'],
  ])('mostra %i como %s', (cents, text) => {
    // O Intl separa `R$` do número com um espaço não separável.
    expect(formatCents(cents).replace(/\s/g, ' ')).toBe(text)
  })
})

describe('centavos no campo de valor', () => {
  it.each([1, 10, 1000, 1250, 123456, 100000000])('%i volta igual depois de lido', (cents) => {
    const text = formatAmountInput(cents)

    expect(text).not.toContain('R$')
    expect(parseAmount(text)).toEqual({ cents })
  })
})
