import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Balances, Expense } from '../api/types'
import { apiError, renderApp, stubApi } from '../test/utils'

const GROUP_ID = '3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10'
const isBalances = (url: string) => url.endsWith('/balances')
const lines = async (name: string) =>
  within(await screen.findByRole('list', { name }))
    .getAllByRole('listitem')
    .map((item) => item.textContent!.replace('Registrar pagamento', '').replace(/\s/g, ' '))
const section = (name: string) =>
  within(screen.getByRole('navigation', { name: 'Seções do grupo' })).getByRole('link', { name })

/** Tela de saldos com a resposta que a API daria. */
function openWith(data: Balances, names: string[]) {
  stubApi((url) => {
    if (url.endsWith('/participants')) {
      return Response.json({
        items: names.map((name) => ({
          id: name,
          group_id: GROUP_ID,
          name,
          created_at: '2026-12-01T10:00:00Z',
        })),
      })
    }
    if (url.endsWith('/payments')) return Response.json({ items: [] })
    return isBalances(url) ? Response.json(data) : undefined
  })
  return renderApp(`/grupos/${GROUP_ID}/saldos`)
}

const balance = (participant_id: string, paid_cents: number, share_cents: number) => ({
  participant_id,
  paid_cents,
  share_cents,
  sent_cents: 0,
  received_cents: 0,
  balance_cents: paid_cents - share_cents,
})

async function groupWithPeople() {
  const api = stubApi()
  const group = await api.seed('/groups', 'Churrasco')
  const ids: string[] = []
  for (const name of ['Ana', 'Bruno', 'Carla']) {
    ids.push((await api.seed(`/groups/${group.id}/participants`, name)).id)
  }
  const spend = (amount_cents: number, payer = 0) =>
    api.post<Expense>(`/groups/${group.id}/expenses`, {
      description: 'Mercado',
      amount_cents,
      paid_by_id: ids[payer],
    })
  return { api, group, spend }
}

describe('Saldos do grupo', () => {
  it('é uma seção do grupo, com o título da página', async () => {
    const { group } = await groupWithPeople()
    const { user } = renderApp(`/grupos/${group.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Churrasco' })

    await user.click(section('Saldos'))

    expect(section('Saldos')).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByText('Ainda não há despesas')).toBeInTheDocument()
    expect(document.title).toBe('Saldos · Churrasco · Rachaí')
  })

  it('sem despesas, não mostra saldos nem transferências e leva a lançar', async () => {
    const { group } = await groupWithPeople()
    const { user } = renderApp(`/grupos/${group.id}/saldos`)

    expect(await screen.findByText('Ainda não há despesas')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Quem paga quem' })).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Saldos' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Lançar uma despesa' }))
    expect(await screen.findByLabelText('Descrição')).toBeInTheDocument()
  })

  it('mostra em texto quem tem a receber, quem deve e quem está quite', async () => {
    openWith(
      {
        balances: [balance('Ana', 3000, 1000), balance('Bruno', 0, 2000), balance('Carla', 5, 5)],
        transfers: [{ from_participant_id: 'Bruno', to_participant_id: 'Ana', amount_cents: 2000 }],
      },
      ['Ana', 'Bruno', 'Carla'],
    )

    expect(await lines('Saldos')).toEqual([
      'Anaa receber R$ 20,00Pagou R$ 30,00 · Parte R$ 10,00',
      'Brunodeve R$ 20,00Pagou R$ 0,00 · Parte R$ 20,00',
      'CarlaquitePagou R$ 0,05 · Parte R$ 0,05',
    ])
  })

  it.each([
    [1, 'R$ 0,01'],
    [10, 'R$ 0,10'],
    [1000, 'R$ 10,00'],
    [123456, 'R$ 1.234,56'],
    [30000000000, 'R$ 300.000.000,00'],
  ])('mostra o saldo de %i centavos, positivo e negativo', async (cents, shown) => {
    openWith(
      {
        balances: [balance('Ana', cents, 0), balance('Bruno', 0, cents)],
        transfers: [{ from_participant_id: 'Bruno', to_participant_id: 'Ana', amount_cents: cents }],
      },
      ['Ana', 'Bruno'],
    )

    const [ana, bruno] = await lines('Saldos')
    expect(ana).toContain(`a receber ${shown}`)
    expect(bruno).toContain(`deve ${shown}`)
    // O valor da parte zerada também aparece.
    expect(ana).toContain('Parte R$ 0,00')
    expect(await lines('Quem paga quem')).toEqual([`Bruno paga para Ana${shown}`])
  })

  it('mostra as transferências na ordem da API', async () => {
    openWith(
      {
        balances: [balance('A', 700, 0), balance('B', 300, 0), balance('C', 0, 1000)],
        // Ordem que a tela não deve mudar.
        transfers: [
          { from_participant_id: 'C', to_participant_id: 'B', amount_cents: 300 },
          { from_participant_id: 'C', to_participant_id: 'A', amount_cents: 700 },
        ],
      },
      ['A', 'B', 'C'],
    )

    expect(await lines('Quem paga quem')).toEqual(['C paga para BR$ 3,00', 'C paga para AR$ 7,00'])
  })

  it('com despesas e contas zeradas, diz que ninguém deve', async () => {
    openWith({ balances: [balance('Ana', 500, 500)], transfers: [] }, ['Ana'])

    expect(await screen.findByText(/Ninguém deve nada/)).toBeInTheDocument()
    expect(await lines('Saldos')).toHaveLength(1)
  })

  it('mostra erro e tenta de novo', async () => {
    let broken = true
    stubApi((url) =>
      isBalances(url) && broken
        ? apiError(500, 'internal_error', 'Falha inesperada.')
        : isBalances(url)
          ? Response.json({ balances: [], transfers: [] })
          : /\/(participants|payments)$/.test(url)
            ? Response.json({ items: [] })
            : undefined,
    )
    const { user } = renderApp(`/grupos/${GROUP_ID}/saldos`)
    expect(await screen.findByRole('alert')).toHaveTextContent('Falha inesperada.')

    broken = false
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))

    expect(await screen.findByText('Ainda não há despesas')).toBeInTheDocument()
  })

  it('avisa que o grupo não existe', async () => {
    stubApi()
    renderApp(`/grupos/${GROUP_ID}/saldos`)

    expect(await screen.findByText(/Grupo não encontrado\. Ele não existe ou você não tem acesso/)).toBeInTheDocument()
  })

  it('atualiza depois de lançar, editar e excluir, sem recarregar a página', async () => {
    const { group } = await groupWithPeople()
    const { user } = renderApp(`/grupos/${group.id}/saldos`)
    await screen.findByText('Ainda não há despesas')
    const open = async (name: 'Despesas' | 'Saldos') => user.click(section(name))
    const first = async () => (await lines('Saldos'))[0]

    // Lançar.
    await open('Despesas')
    await user.type(await screen.findByLabelText('Descrição'), 'Mercado')
    await user.type(screen.getByLabelText('Valor (R$)'), '30,00')
    await user.selectOptions(screen.getByLabelText('Quem pagou'), 'Ana')
    await user.click(screen.getByRole('button', { name: 'Salvar despesa' }))
    await screen.findByText('Despesa “Mercado” lançada.')
    await open('Saldos')
    expect(await first()).toContain('a receber R$ 20,00')

    // Editar.
    await open('Despesas')
    await user.click(await screen.findByRole('button', { name: 'Editar despesa Mercado' }))
    const form = within(screen.getByRole('form', { name: /^Editar/ }))
    await user.clear(form.getByLabelText('Valor (R$)'))
    await user.type(form.getByLabelText('Valor (R$)'), '60,00')
    await user.click(form.getByRole('button', { name: 'Salvar alterações' }))
    await screen.findByText('Alterações salvas.')
    await open('Saldos')
    expect(await first()).toContain('a receber R$ 40,00')

    // Excluir.
    await open('Despesas')
    await user.click(await screen.findByRole('button', { name: 'Excluir despesa Mercado' }))
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Excluir' }),
    )
    await screen.findByText('Despesa “Mercado” excluída.')
    await open('Saldos')
    expect(await screen.findByText('Ainda não há despesas')).toBeInTheDocument()
  })

  it('depois de uma mudança, não mostra o saldo velho enquanto busca o novo', async () => {
    const { api, group, spend } = await groupWithPeople()
    await spend(3000)
    let hold = false
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    // Mesmos dados, com a opção de segurar a resposta dos saldos.
    stubApi(
      (url) => (hold && isBalances(url) ? wait.then(() => undefined) : undefined),
      api.storage,
    )
    const { user } = renderApp(`/grupos/${group.id}/saldos`)
    expect((await lines('Saldos'))[0]).toContain('a receber R$ 20,00')

    await user.click(section('Despesas'))
    await user.click(await screen.findByRole('button', { name: 'Excluir despesa Mercado' }))
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Excluir' }),
    )
    await screen.findByText('Despesa “Mercado” excluída.')
    hold = true
    await user.click(section('Saldos'))

    expect(screen.getByText('Carregando saldos…')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Saldos' })).not.toBeInTheDocument()
    release()
    expect(await screen.findByText('Ainda não há despesas')).toBeInTheDocument()
  })

  it('confere um exemplo com a divisão da simulação', async () => {
    const { group, spend } = await groupWithPeople()
    await spend(1000)
    renderApp(`/grupos/${group.id}/saldos`)

    expect(await lines('Quem paga quem')).toEqual([
      'Bruno paga para AnaR$ 3,33',
      'Carla paga para AnaR$ 3,33',
    ])
  })
})
