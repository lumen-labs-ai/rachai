import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { API_URL } from '../config'
import { apiError, renderApp, stubApi } from '../test/utils'

const description = () => screen.getByLabelText('Descrição')
const amount = () => screen.getByLabelText('Valor (R$)')
const payer = () => screen.getByLabelText('Quem pagou')
const person = (name: string) => screen.getByRole('checkbox', { name })
const button = () => screen.getByRole('button', { name: /Salvar despesa|Salvando|Conferindo/ })
const list = () => screen.findByRole('list', { name: /^Despesas/ })
const titles = async () =>
  within(await list())
    .queryAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent)
const shares = (title: string) =>
  within(screen.getByRole('list', { name: `Divisão de ${title}` }))
    .getAllByRole('listitem')
    .map((item) => [...item.children].map((child) => child.textContent!.replace(/\s/g, ' ')))

const UNKNOWN_ID = '3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10'
const isExpenses = (url: string) => url.endsWith('/expenses')
const lost = () => {
  throw new TypeError('Failed to fetch')
}

async function openExpenses(
  intercept?: Parameters<typeof stubApi>[0],
  people = ['Ana', 'Bruno', 'Carla'],
) {
  const api = stubApi(intercept)
  const group = await api.seed('/groups', 'Churrasco')
  const ids: Record<string, string> = {}
  for (const name of people) {
    ids[name] = (await api.seed(`/groups/${group.id}/participants`, name)).id
  }
  const path = `/groups/${group.id}/expenses`
  const view = renderApp(`/grupos/${group.id}/despesas`)
  if (people.length > 0) await screen.findByLabelText('Descrição')
  const sent = () => api.posts().map(([, init]) => JSON.parse(init!.body as string))
  return { api, group, ids, path, sent, ...view }
}

type User = ReturnType<typeof renderApp>['user']

async function fill(user: User, text = 'Mercado', value = '10,00', who = 'Ana') {
  if (text) await user.type(description(), text)
  if (value) await user.type(amount(), value)
  if (who) await user.selectOptions(payer(), who)
}

describe('Despesas do grupo', () => {
  it('abre pela seção do grupo e volta aos participantes', async () => {
    const api = stubApi()
    const group = await api.seed('/groups', 'Churrasco')
    const { user } = renderApp(`/grupos/${group.id}`)
    const nav = () => within(screen.getByRole('navigation', { name: 'Seções do grupo' }))
    await screen.findByRole('heading', { level: 1, name: 'Churrasco' })
    expect(nav().getByRole('link', { name: 'Participantes' })).toHaveAttribute(
      'aria-current',
      'page',
    )

    await user.click(nav().getByRole('link', { name: 'Despesas' }))

    expect(nav().getByRole('link', { name: 'Despesas' })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByText('Nenhuma despesa lançada ainda.')).toBeInTheDocument()
    expect(document.title).toBe('Despesas · Churrasco · Rachaí')

    await user.click(nav().getByRole('link', { name: 'Participantes' }))
    expect(screen.getByLabelText('Nome do participante')).toBeInTheDocument()
  })

  it('sem participantes, explica e leva a adicionar', async () => {
    const { user } = await openExpenses(undefined, [])

    expect(await screen.findByText(/Adicione participantes ao grupo/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Descrição')).not.toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Adicionar participantes' }))
    expect(await screen.findByLabelText('Nome do participante')).toBeInTheDocument()
  })

  it('começa com todos marcados e sem pagador escolhido', async () => {
    await openExpenses()

    for (const name of ['Ana', 'Bruno', 'Carla']) expect(person(name)).toBeChecked()
    expect(payer()).toHaveValue('')
    expect(amount()).toHaveAttribute('inputmode', 'decimal')
  })

  it('lança, mostra total, pagador e a parte de cada um, e limpa o formulário', async () => {
    const { user, ids, sent } = await openExpenses()

    await fill(user)
    await user.click(button())

    expect(await screen.findByText('Despesa “Mercado” lançada.')).toHaveFocus()
    const item = within(await list()).getAllByRole('listitem')[0]
    expect(item).toHaveTextContent('R$ 10,00')
    expect(item).toHaveTextContent('Pago por Ana')
    expect(shares('Mercado')).toEqual([
      ['Ana', 'R$ 3,34'],
      ['Bruno', 'R$ 3,33'],
      ['Carla', 'R$ 3,33'],
    ])
    expect(sent()).toEqual([
      {
        description: 'Mercado',
        amount_cents: 1000,
        paid_by_id: ids.Ana,
        split_between_ids: [ids.Ana, ids.Bruno, ids.Carla],
      },
    ])
    expect(description()).toHaveValue('')
    expect(amount()).toHaveValue('')
    expect(payer()).toHaveValue('')
  })

  it.each([
    ['12,50', 1250],
    ['1.234,56', 123456],
    ['R$ 0,29', 29],
  ])('envia "%s" como %i centavos', async (value, cents) => {
    const { user, sent } = await openExpenses()

    await fill(user, 'Mercado', value)
    await user.click(button())

    await screen.findByText(/lançada/)
    expect(sent()[0].amount_cents).toBe(cents)
  })

  it('divide só com quem está marcado; o pagador pode ficar de fora', async () => {
    const { user, ids, sent } = await openExpenses()

    await fill(user, 'Táxi', '25')
    await user.click(person('Ana'))
    await user.click(button())

    await screen.findByText('Despesa “Táxi” lançada.')
    expect(sent()[0].split_between_ids).toEqual([ids.Bruno, ids.Carla])
    expect(shares('Táxi')).toEqual([
      ['Bruno', 'R$ 12,50'],
      ['Carla', 'R$ 12,50'],
    ])
    // Na próxima despesa, todos voltam marcados.
    expect(person('Ana')).toBeChecked()
  })

  it('mostra a mais nova primeiro e mantém depois de recarregar', async () => {
    const { user, group, unmount } = await openExpenses()
    for (const text of ['Carne', 'Carvão']) {
      await fill(user, text)
      await user.click(button())
      await screen.findByText(`Despesa “${text}” lançada.`)
    }
    expect(await titles()).toEqual(['Carvão', 'Carne'])
    expect(screen.getByRole('heading', { name: 'Despesas (2)' })).toBeInTheDocument()

    unmount()
    renderApp(`/grupos/${group.id}/despesas`)

    expect(await titles()).toEqual(['Carvão', 'Carne'])
  })

  it('mostra todos os erros, foca o primeiro campo e não envia', async () => {
    const { user, api } = await openExpenses()
    for (const name of ['Ana', 'Bruno', 'Carla']) await user.click(person(name))

    await user.click(button())

    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Digite a descrição.',
      'Digite o valor.',
      'Escolha quem pagou.',
      'Marque ao menos uma pessoa para dividir.',
    ])
    expect(description()).toHaveFocus()
    expect(amount()).toHaveAccessibleDescription('Digite o valor.')
    expect(screen.getByRole('group', { name: 'Quem divide' })).toHaveAccessibleDescription(
      'Marque ao menos uma pessoa para dividir.',
    )
    expect(api.posts()).toHaveLength(0)
  })

  it('sem ninguém em quem divide, mostra erro e não envia', async () => {
    const { user, api } = await openExpenses()
    await fill(user)
    for (const name of ['Ana', 'Bruno', 'Carla']) await user.click(person(name))

    await user.click(button())

    expect(screen.getByRole('alert')).toHaveTextContent('Marque ao menos uma pessoa')
    expect(person('Ana')).toHaveFocus()
    expect(api.posts()).toHaveLength(0)

    await user.click(person('Bruno'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each([
    ['12.34', 'Use vírgula para os centavos'],
    ['0,005', 'no máximo 2 casas'],
    ['0', 'maior que zero'],
    ['-5', 'maior que zero'],
    ['1.000.000,01', 'O valor máximo é'],
  ])('recusa o valor "%s" sem enviar', async (value, message) => {
    const { user, api } = await openExpenses()

    await fill(user, 'Mercado', value)
    await user.click(button())

    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(amount()).toHaveAttribute('aria-invalid', 'true')
    expect(amount()).toHaveFocus()
    expect(api.posts()).toHaveLength(0)
  })

  it.each([
    ['    ', 'Digite a descrição.'],
    ['a'.repeat(101), 'A descrição pode ter no máximo 100 caracteres.'],
  ])('recusa a descrição "%s" sem enviar', async (text, message) => {
    const { user, api } = await openExpenses()

    await user.click(description())
    await user.paste(text)
    await fill(user, '')
    await user.click(button())

    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(api.posts()).toHaveLength(0)
  })

  it('no texto bruto longo demais, cita o limite da descrição', async () => {
    const { user, api } = await openExpenses()

    await user.click(description())
    await user.paste(`Pão${' '.repeat(998)}`)
    await fill(user, '')
    await user.click(button())

    expect(screen.getByRole('alert')).toHaveTextContent(
      /^A descrição pode ter no máximo 100 caracteres\.$/,
    )
    expect(api.posts()).toHaveLength(0)
  })

  it('mostra junto de cada campo os erros da API e libera o reenvio', async () => {
    const fields = [
      ['description', 'too_long', 'A descrição pode ter no máximo 100 caracteres.'],
      ['paid_by_id', 'not_in_group', 'Quem pagou precisa ser participante do grupo.'],
      ['split_between_ids', 'not_in_group', 'Escolha somente participantes do grupo.'],
    ].map(([field, code, message]) => ({ field, code, message }))
    const { user, api } = await openExpenses((url, init) =>
      isExpenses(url) && init.method === 'POST'
        ? apiError(400, 'validation_error', 'Dados inválidos.', fields)
        : undefined,
    )
    const participantGets = () =>
      api.fetchMock.mock.calls.filter(([url]) => url.endsWith('/participants')).length
    const before = participantGets()

    await fill(user)
    await user.click(button())

    expect(await screen.findAllByRole('alert')).toHaveLength(3)
    expect(description()).toHaveAccessibleDescription(fields[0].message)
    expect(payer()).toHaveAccessibleDescription(fields[1].message)
    expect(description()).toHaveValue('Mercado')
    expect(button()).toBeEnabled()
    // A lista de participantes pode estar velha.
    await waitFor(() => expect(participantGets()).toBeGreaterThan(before))
  })

  it('mostra a mensagem de um erro que não é de campo da tela', async () => {
    const { user } = await openExpenses((url, init) =>
      isExpenses(url) && init.method === 'POST'
        ? apiError(400, 'validation_error', 'Dados inválidos.', [
            { field: 'body', code: 'invalid_json', message: 'O corpo não é um JSON válido.' },
          ])
        : undefined,
    )

    await fill(user)
    await user.click(button())

    expect(await screen.findByRole('alert')).toHaveTextContent('O corpo não é um JSON válido.')
  })

  it('trava o botão durante o envio e envia uma vez só', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const { user, api } = await openExpenses((url, init) =>
      isExpenses(url) && init.method === 'POST'
        ? wait.then(() => undefined as never)
        : undefined,
    )

    await fill(user)
    await user.type(amount(), '{Enter}{Enter}')

    expect(await screen.findByRole('button', { name: 'Salvando…' })).toBeDisabled()
    expect(description()).toHaveAttribute('readonly')
    expect(payer()).toBeDisabled()
    expect(person('Ana')).toBeDisabled()
    await user.click(button())
    expect(api.posts()).toHaveLength(1)

    release()
    expect(await screen.findByText(/lançada/)).toBeInTheDocument()
    expect(button()).toBeEnabled()
  })

  it.each([
    ['sem resposta', lost],
    ['com erro 500', () => apiError(500, 'internal_error', 'Falha inesperada.')],
    ['com resposta fora do formato', () => new Response('<html>', { status: 502 })],
  ])('%s: só libera o reenvio depois de recarregar a lista', async (_label, answer) => {
    let sentOnce = false
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const { user, api } = await openExpenses(async (url, init) => {
      if (!isExpenses(url)) return undefined
      if (init.method === 'POST') {
        sentOnce = true
        // A despesa é salva, mas a resposta não chega inteira.
        await api.api(url, init)
        return answer()
      }
      if (sentOnce) await wait
      return undefined
    })
    await screen.findByText('Nenhuma despesa lançada ainda.')

    await fill(user)
    await user.click(button())

    expect(await screen.findByRole('button', { name: 'Conferindo a lista…' })).toBeDisabled()
    await user.type(amount(), '{Enter}')
    expect(api.posts()).toHaveLength(1)

    release()

    expect(await screen.findByText(/confira se ela já entrou/)).toBeInTheDocument()
    expect(await titles()).toEqual(['Mercado'])
    expect(button()).toBeEnabled()
    // O formulário continua preenchido.
    expect(description()).toHaveValue('Mercado')
    expect(amount()).toHaveValue('10,00')
    expect(payer()).not.toHaveValue('')
    expect(api.posts()).toHaveLength(1)
  })

  it('se a lista também falhar, mantém travado até conseguir recarregar', async () => {
    let offline = false
    const { user, api } = await openExpenses((url, init) => {
      if (isExpenses(url) && init.method === 'POST') offline = true
      return isExpenses(url) && offline ? lost() : undefined
    })
    await screen.findByText('Nenhuma despesa lançada ainda.')

    await fill(user)
    await user.click(button())

    expect(await screen.findByText(/a lista não carregou/)).toBeInTheDocument()
    expect(button()).toBeDisabled()
    await user.type(amount(), '{Enter}')

    await user.click(screen.getByRole('button', { name: 'Recarregar a lista' }))
    expect(await screen.findByText(/a lista não carregou/)).toBeInTheDocument()
    expect(button()).toBeDisabled()

    offline = false
    await user.click(screen.getByRole('button', { name: 'Recarregar a lista' }))

    expect(await screen.findByText(/A lista foi recarregada/)).toBeInTheDocument()
    expect(button()).toBeEnabled()
    expect(api.posts()).toHaveLength(1)
  })

  it('não confia em uma busca iniciada antes do envio', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    let first = true
    const { user, api } = await openExpenses(async (url, init) => {
      if (!isExpenses(url)) return undefined
      if (init.method === 'POST') {
        await api.api(url, init)
        return lost()
      }
      if (first) {
        first = false
        // A primeira busca demora e volta sem a despesa nova.
        await wait
        return Response.json({ items: [] })
      }
      return undefined
    })

    await fill(user)
    await user.click(button())

    expect(await screen.findByText(/A lista foi recarregada/)).toBeInTheDocument()
    release()
    expect(await titles()).toEqual(['Mercado'])
  })

  it('mostra erro ao carregar as despesas e tenta de novo', async () => {
    let broken = true
    const { user } = await openExpenses((url) => (isExpenses(url) && broken ? lost() : undefined))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível falar com o servidor.',
    )

    broken = false
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))

    expect(await screen.findByText('Nenhuma despesa lançada ainda.')).toBeInTheDocument()
  })

  it('mostra carregando', async () => {
    const api = stubApi((url) =>
      /\/(participants|expenses)$/.test(url) ? new Promise<undefined>(() => {}) : undefined,
    )
    const group = await api.seed('/groups', 'Churrasco')
    renderApp(`/grupos/${group.id}/despesas`)

    expect(await screen.findByText('Carregando participantes…')).toBeInTheDocument()
    expect(screen.getByText('Carregando despesas…')).toBeInTheDocument()
  })

  it('busca os participantes de novo quando aparece alguém desconhecido', async () => {
    let calls = 0
    const names = ['Ana']
    stubApi((url) => {
      const person = (name: string) => ({
        id: name,
        group_id: UNKNOWN_ID,
        name,
        created_at: '2026-12-01T10:00:00Z',
      })
      if (url === `${API_URL}/groups/${UNKNOWN_ID}/participants`) {
        calls += 1
        // Bia entrou entre uma busca e outra.
        return Response.json({ items: (calls === 1 ? names : [...names, 'Bia']).map(person) })
      }
      if (isExpenses(url)) {
        return Response.json({
          items: [
            {
              id: 'e1',
              group_id: UNKNOWN_ID,
              description: 'Gelo',
              amount_cents: 1,
              paid_by_id: 'Bia',
              shares: [
                { participant_id: 'Ana', share_cents: 1 },
                { participant_id: 'Bia', share_cents: 0 },
              ],
              created_at: '2026-12-01T10:00:00Z',
              version: 1,
            },
          ],
        })
      }
      return undefined
    })
    renderApp(`/grupos/${UNKNOWN_ID}/despesas`)

    expect(await screen.findByText(/Pago por Bia/)).toBeInTheDocument()
    expect(shares('Gelo')).toEqual([
      ['Ana', 'R$ 0,01'],
      ['Bia', 'R$ 0,00'],
    ])
    expect(calls).toBe(2)
  })

  it('avisa que o grupo não existe', async () => {
    stubApi()
    renderApp(`/grupos/${UNKNOWN_ID}/despesas`)

    expect(await screen.findByText(/Grupo não encontrado\. Ele não existe ou você não tem acesso/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Descrição')).not.toBeInTheDocument()
  })

  it('avisa que o grupo não existe se ele sumir antes de salvar', async () => {
    let removed = false
    const { user } = await openExpenses((url) =>
      removed && !url.endsWith('/groups') && !url.endsWith('/health') && !url.includes('/auth/')
        ? apiError(404, 'group_not_found', 'Grupo não encontrado.')
        : undefined,
    )

    await fill(user)
    removed = true
    await user.click(button())

    expect(await screen.findByText(/Grupo não encontrado\. Ele não existe ou você não tem acesso/)).toBeInTheDocument()
  })

  it('aceita o identificador do grupo em maiúsculas no endereço', async () => {
    const api = stubApi()
    const group = await api.seed('/groups', 'Churrasco')
    renderApp(`/grupos/${group.id.toUpperCase()}/despesas`)

    expect(await screen.findByRole('heading', { level: 1, name: 'Churrasco' })).toBeInTheDocument()
  })
})
