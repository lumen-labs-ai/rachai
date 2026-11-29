// Dinheiro é sempre inteiro em centavos (ADR 0001). A conversão do texto digitado segue
// "Valores em reais na tela", em docs/api.md, e não passa por número decimal.
export const AMOUNT_MAX_CENTS = 100_000_000

// Ponto só como separador de milhar, vírgula como decimal e sem zero à esquerda.
const AMOUNT = /^([1-9][0-9]{0,2}(\.[0-9]{3})+|0|[1-9][0-9]*)(,[0-9]{1,2})?$/

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** Centavos como `R$ 1.234,56`. A divisão por 100 serve só para mostrar o valor. */
export function formatCents(cents: number): string {
  return currency.format(cents / 100)
}

/** Centavos como no campo de valor: `1.234,56`, sem o `R$`. */
export function formatAmountInput(cents: number): string {
  return formatCents(cents).replace(/^R\$\s*/, '')
}

export type ParsedAmount = { cents: number } | { error: string }

// Só escolhe a mensagem de um texto que a expressão já recusou.
function rejection(text: string): string {
  if (!text) return 'Digite o valor.'
  if (text.startsWith('-')) return 'O valor precisa ser maior que zero.'
  if (/,[0-9]{3,}$/.test(text)) return 'Use no máximo 2 casas depois da vírgula.'
  if (/^[0-9]+\.[0-9]{1,2}$/.test(text)) return 'Use vírgula para os centavos, como 12,50.'
  return 'Valor inválido. Digite em reais, como 12,50 ou 1.234,56.'
}

export function parseAmount(input: string): ParsedAmount {
  const text = input.trim().replace(/^R\$\s*/, '')
  if (!AMOUNT.test(text)) return { error: rejection(text) }

  const [reais, decimals = ''] = text.split(',')
  const cents = Number(reais.replaceAll('.', '')) * 100 + Number(decimals.padEnd(2, '0'))

  if (cents < 1) return { error: 'O valor precisa ser maior que zero.' }
  if (cents > AMOUNT_MAX_CENTS) {
    return { error: `O valor máximo é ${formatCents(AMOUNT_MAX_CENTS)}.` }
  }
  return { cents }
}
