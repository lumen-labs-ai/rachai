import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { API_URL } from '../config'
import type { Payment } from '../api/types'
import { PAYMENTS_WARNING } from '../components/PaymentsWarning'
import { apiError, renderApp, stubApi } from '../test/utils'

const EXCEEDS = 'Este valor passa do que está em aberto'
const clean = (element: Element) => element.textContent!.replace(/\s+/g, ' ')
const list = (name: string) => screen.findByRole('list', { name })
const rows = async (name: string) =>
  within(await list(name))
    .getAllByRole('listitem')
    .map(clean)
const payButton = (from: string, to: string) =>
  screen.findByRole('button', { name: `Registrar pagamento de ${from} para ${to}` })
const form = () => within(screen.getByRole('form', { name: /^Registrar pagamento/ }))
const value = () => form().getByLabelText('Valor pago (R$)')
const send = () =>
  form().getByRole('button', {
    name: /Confirmar pagamento|Registrar mesmo assim|Conferindo|Registrando/,
  })
const dialog = () => within(screen.getByRole('alertdialog'))
const cancelButtons = () => screen.queryAllByRole('button', { name: /^Cancelar pagamento de/ })

const isPayments = (url: string) => url.endsWith('/payments')
const isCancel = (url: string) => url.endsWith('/cancel')
const lost = () => {
  throw new TypeError('Failed to fetch')
}

/**
 * Ana pagou R$ 30,00 divididos entre os três: Bruno e Carla devem R$ 10,00 cada.
 * `alreadyPaid`: quanto Bruno já pagou à Ana antes de a tela abrir.
 */
async function openBalances(intercept?: Parameters<typeof stubApi>[0], alreadyPaid = 0) {
  const api = stubApi(intercept)
  const group = await api.seed('/groups', 'Churrasco')
  const ids: Record<string, string> = {}
  for (const name of ['Ana', 'Bruno', 'Carla']) {
    ids[name] = (await api.seed(`/groups/${group.id}/participants`, name)).id
  }
  const path = `/groups/${group.id}`
  await api.post(`${path}/expenses`, {
    description: 'Mercado',
    amount_cents: 3000,
    paid_by_id: ids.Ana,
  })
  /** Um pagamento feito direto na API, como por outro aparelho. */
  const otherPays = (from: string, cents: number) =>
    api.post<Payment>(`${path}/payments`, {
      from_participant_id: ids[from],
      to_participant_id: ids.Ana,
      amount_cents: cents,
    })
  if (alreadyPaid) await otherPays('Bruno', alreadyPaid)
  const view = renderApp(`/grupos/${group.id}/saldos`)
  await screen.findByRole('heading', { name: 'Quem paga quem' })
  const sent = () =>
    api
      .posts()
      .filter(([url]) => isPayments(url))
      .map(([, init]) => JSON.parse(init!.body as string))
  const cancels = () => api.posts().filter(([url]) => isCancel(url))
  return { api, group, ids, path, otherPays, sent, cancels, ...view }
}

type User = ReturnType<typeof renderApp>['user']

async function openPay(user: User, from = 'Bruno') {
  await user.click(await payButton(from, 'Ana'))
}

async function typeValue(user: User, text: string) {
  await user.clear(value())
  await user.type(value(), text)
}

describe('Registrar pagamento', () => {
  it('abre a confirmação com o valor sugerido, o máximo e o foco no valor', async () => {
    const { user, sent } = await openBalances()

    await openPay(user)

    expect(value()).toHaveValue('10,00')
    expect(value()).toHaveFocus()
    expect(value()).toHaveAttribute('inputmode', 'decimal')
    expect(value()).toHaveAccessibleDescription(/Até R\$\s10,00\..*nenhum dinheiro é movido/)
    expect(sent()).toHaveLength(0)
  })

  it('registra, zera a dívida e atualiza saldos e lista sem recarregar', async () => {
    const { user, ids, sent, unmount, group } = await openBalances()
    expect(await screen.findByText('Nenhum pagamento registrado.')).toBeInTheDocument()
    await openPay(user)

    await user.click(send())

    expect(
      await screen.findByText(/Pagamento de R\$\s10,00 de Bruno para Ana registrado\./),
    ).toHaveFocus()
    expect(sent()).toEqual([
      { from_participant_id: ids.Bruno, to_participant_id: ids.Ana, amount_cents: 1000 },
    ])
    await waitFor(async () =>
      expect(await rows('Saldos')).toEqual([
        expect.stringContaining('Anaa receber R$ 10,00'),
        expect.stringContaining('BrunoquitePagou R$ 0,00 · Parte R$ 10,00 · Enviou R$ 10,00'),
        expect.stringContaining('Carladeve R$ 10,00'),
      ]),
    )
    expect(await rows('Quem paga quem')).toEqual([expect.stringContaining('Carla paga para Ana')])
    expect(await rows('Pagamentos')).toEqual([
      expect.stringContaining('Bruno pagou para AnaR$ 10,00'),
    ])
    unmount()
    renderApp(`/grupos/${group.id}/saldos`)
    expect(await rows('Pagamentos')).toHaveLength(1)
  })

  it('aceita um valor menor e deixa o resto em aberto', async () => {
    const { user, sent } = await openBalances()
    await openPay(user)

    await typeValue(user, '4,00')
    await user.click(send())

    await screen.findByText(/registrado\./)
    expect(sent()[0].amount_cents).toBe(400)
    await waitFor(async () => expect((await rows('Saldos'))[1]).toContain('Brunodeve R$ 6,00'))
  })

  it.each([
    ['10,01', EXCEEDS],
    ['0', 'O valor precisa ser maior que zero.'],
    ['1.5', 'Use vírgula para os centavos'],
    ['', 'Digite o valor.'],
  ])('recusa o valor "%s" sem consultar nem enviar', async (text, message) => {
    const { user, sent, api } = await openBalances()
    await openPay(user)
    const gets = () => api.fetchMock.mock.calls.length
    const before = gets()

    await user.clear(value())
    if (text) await user.type(value(), text)
    await user.click(send())

    expect(form().getByRole('alert')).toHaveTextContent(message)
    expect(value()).toHaveFocus()
    expect(gets()).toBe(before)
    expect(sent()).toHaveLength(0)
  })

  it('deixa pagar até o que está em aberto, mesmo acima da sugestão', async () => {
    // A paga 7,00 e B 3,00; C e D dividem tudo: D deve pagar 3,00 a B e 2,00 a A.
    const api = stubApi()
    const group = await api.seed('/groups', 'G')
    const ids: string[] = []
    for (const name of 'ABCD') {
      ids.push((await api.seed(`/groups/${group.id}/participants`, name)).id)
    }
    for (const [payer, cents] of [
      [0, 700],
      [1, 300],
    ]) {
      await api.post(`/groups/${group.id}/expenses`, {
        description: 'X',
        amount_cents: cents,
        paid_by_id: ids[payer],
        split_between_ids: [ids[2], ids[3]],
      })
    }
    const { user } = renderApp(`/grupos/${group.id}/saldos`)

    await user.click(await payButton('D', 'A'))

    expect(value()).toHaveValue('2,00')
    expect(value()).toHaveAccessibleDescription(/Até R\$\s5,00\./)
  })

  it('409: mostra o texto do contrato, recarrega e não reenvia', async () => {
    const { user, otherPays, sent } = await openBalances()
    await openPay(user)
    // Bruno já pagou quase tudo por outro aparelho.
    await otherPays('Bruno', 900)

    await user.click(send())

    expect(await screen.findByRole('alert')).toHaveTextContent(EXCEEDS)
    await waitFor(async () => expect((await rows('Saldos'))[1]).toContain('Brunodeve R$ 1,00'))
    expect(sent()).toHaveLength(1)
    expect(screen.queryByRole('form', { name: /^Registrar/ })).not.toBeInTheDocument()
  })

  it('busca os pagamentos logo antes de enviar; sem a lista, não envia', async () => {
    let offline = false
    const { user, sent } = await openBalances((url, init) =>
      offline && init.method === 'GET' && isPayments(url) ? lost() : undefined,
    )
    await openPay(user)
    offline = true

    await user.click(send())

    expect(await form().findByRole('alert')).toHaveTextContent('nada foi enviado')
    expect(sent()).toHaveLength(0)
    offline = false
    await user.click(send())
    await screen.findByText(/registrado\./)
    expect(sent()).toHaveLength(1)
  })

  it('com um pagamento igual valendo, avisa e pede nova confirmação', async () => {
    const { user, otherPays, sent } = await openBalances()
    await openPay(user)
    await typeValue(user, '4,00')
    // Registrado por outro aparelho depois de a tela abrir.
    await otherPays('Bruno', 400)

    await user.click(send())

    expect(await form().findByRole('alert')).toHaveTextContent(
      'Já há um pagamento registrado com o mesmo valor, de Bruno para Ana',
    )
    expect(sent()).toHaveLength(0)

    await user.click(form().getByRole('button', { name: 'Registrar mesmo assim' }))

    await screen.findByText(/registrado\./)
    expect(sent()).toHaveLength(1)
    await waitFor(async () => expect(await rows('Pagamentos')).toHaveLength(2))
  })

  it('trocar o valor desfaz o aviso de repetido, e um cancelado não conta', async () => {
    const { user, otherPays, api, path, sent } = await openBalances()
    const canceled = await otherPays('Bruno', 300)
    await api.api(`http://localhost:8000${path}/payments/${canceled.id}/cancel`, {
      method: 'POST',
    })
    await otherPays('Bruno', 400)
    await openPay(user)
    await typeValue(user, '4,00')
    await user.click(send())
    await form().findByText(/Já há um pagamento/)

    await typeValue(user, '3,00')
    expect(form().queryByText(/Já há um pagamento/)).not.toBeInTheDocument()
    await user.click(send())

    await screen.findByText(/registrado\./)
    expect(sent()).toHaveLength(1)
  })

  it('trava os botões e as outras confirmações durante o envio', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const { user, sent } = await openBalances((url, init) =>
      init.method === 'POST' && isPayments(url) ? wait.then(() => undefined) : undefined,
    )
    await openPay(user)

    await user.type(value(), '{Enter}{Enter}')

    expect(await form().findByRole('button', { name: 'Registrando…' })).toBeDisabled()
    expect(form().getByRole('button', { name: 'Cancelar' })).toBeDisabled()
    await waitFor(async () => expect(await payButton('Carla', 'Ana')).toBeDisabled())
    await user.keyboard('{Escape}')
    expect(screen.getByRole('form', { name: /^Registrar/ })).toBeInTheDocument()
    expect(sent()).toHaveLength(1)
    release()
    await screen.findByText(/registrado\./)
  })

  it('abre uma confirmação por vez', async () => {
    const { user } = await openBalances(undefined, 100)
    await screen.findByRole('button', { name: /^Cancelar pagamento de/ })
    await openPay(user, 'Bruno')

    await openPay(user, 'Carla')

    expect(screen.getAllByRole('form', { name: /^Registrar/ })).toHaveLength(1)
    expect(screen.getByRole('form', { name: /de Carla para Ana/ })).toBeInTheDocument()

    await user.click(cancelButtons()[0])

    expect(screen.queryByRole('form', { name: /^Registrar/ })).not.toBeInTheDocument()
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1)
  })

  it.each([
    ['foi salvo', true, /Não houve resposta, mas o pagamento de .* aparece na lista/],
    ['não foi salvo', false, /não aparece na lista recarregada/],
  ])('sem resposta e o pagamento %s: recarrega e conta o que viu', async (_label, saved, text) => {
    let server: ReturnType<typeof stubApi>['api']
    const opened = await openBalances(async (url, init) => {
      if (init.method !== 'POST' || !isPayments(url)) return undefined
      if (saved) await server(url, init)
      return lost()
    })
    server = opened.api.api
    await openPay(opened.user)

    await opened.user.click(send())

    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(opened.sent()).toHaveLength(1)
  })

  it('sem resposta e sem dados: trava até recarregar', async () => {
    let offline = false
    const { user, sent } = await openBalances((url, init) => {
      if (init.method === 'POST' && isPayments(url)) {
        offline = true
        return lost()
      }
      return offline && url.endsWith('/balances') ? lost() : undefined
    })
    await openPay(user)

    await user.click(send())

    expect(await form().findByText(/Os dados não carregaram/)).toBeInTheDocument()
    expect(send()).toBeDisabled()
    offline = false
    await user.click(form().getByRole('button', { name: 'Recarregar' }))
    expect(await screen.findByText(/não aparece na lista recarregada/)).toBeInTheDocument()
    expect(sent()).toHaveLength(1)
  })
})

describe('Lista de pagamentos', () => {
  it('cancela com confirmação: marca como cancelado e devolve a dívida', async () => {
    const { user, cancels } = await openBalances(undefined, 1000)
    const open = () =>
      screen.findByRole('button', { name: /^Cancelar pagamento de R\$\s10,00 de Bruno para Ana/ })

    await user.click(await open())

    expect(screen.getByRole('alertdialog')).toHaveAccessibleName(
      /Cancelar o pagamento de R\$\s10,00 de Bruno para Ana\?/,
    )
    expect(dialog().getByRole('button', { name: 'Voltar' })).toHaveFocus()
    await user.click(dialog().getByRole('button', { name: 'Voltar' }))
    expect(cancels()).toHaveLength(0)

    await user.click(await open())
    await user.click(dialog().getByRole('button', { name: 'Cancelar pagamento' }))

    expect(await screen.findByText(/Pagamento de .* cancelado\./)).toHaveFocus()
    await waitFor(async () => expect((await rows('Pagamentos'))[0]).toContain('cancelado em'))
    expect(cancelButtons()).toHaveLength(0)
    await waitFor(async () => expect((await rows('Saldos'))[1]).toContain('Brunodeve R$ 10,00'))
    expect(cancels()).toHaveLength(1)
  })

  /** Abre a confirmação de cancelamento de um pagamento de Bruno. */
  async function openCancel(intercept?: Parameters<typeof stubApi>[0]) {
    const opened = await openBalances(intercept, 500)
    await opened.user.click(
      await screen.findByRole('button', { name: /^Cancelar pagamento de/ }),
    )
    return opened
  }

  it('durante o cancelamento, um pagamento novo na lista não libera outra confirmação', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const opened = await openCancel((url) =>
      isCancel(url) ? wait.then(() => undefined) : undefined,
    )

    await opened.user.click(dialog().getByRole('button', { name: 'Cancelar pagamento' }))
    expect(await dialog().findByRole('button', { name: 'Cancelando…' })).toBeDisabled()
    // Outro aparelho registra um pagamento, e a tela busca a lista ao voltar o foco.
    await opened.otherPays('Carla', 100)
    window.dispatchEvent(new Event('visibilitychange'))

    await waitFor(async () => expect(await rows('Pagamentos')).toHaveLength(2))
    expect(cancelButtons()).toHaveLength(1)
    expect(cancelButtons()[0]).toBeDisabled()
    expect(await payButton('Carla', 'Ana')).toBeDisabled()
    release()
    await screen.findByText(/Pagamento de .* cancelado\./)
  })

  it('404: avisa que o pagamento não existe mais', async () => {
    const { user } = await openCancel((url) =>
      isCancel(url) ? apiError(404, 'payment_not_found', 'Texto da API.') : undefined,
    )

    await user.click(dialog().getByRole('button', { name: 'Cancelar pagamento' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Este pagamento não existe mais.')
  })

  it.each([
    ['cancelou', true, /aparece como cancelado/],
    ['não cancelou', false, /continua valendo/],
  ])('sem resposta e a API %s: recarrega antes de liberar', async (_label, done, text) => {
    let server: ReturnType<typeof stubApi>['api']
    const opened = await openCancel(async (url, init) => {
      if (!isCancel(url)) return undefined
      if (done) await server(url, init)
      return lost()
    })
    server = opened.api.api

    await opened.user.click(dialog().getByRole('button', { name: 'Cancelar pagamento' }))

    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(opened.cancels()).toHaveLength(1)
  })

  it('mostra erro ao carregar os pagamentos e tenta de novo', async () => {
    let broken = true
    const { user } = await openBalances((url) => (broken && isPayments(url) ? lost() : undefined))
    const section = () => within(screen.getByRole('region', { name: 'Pagamentos' }))
    expect(await section().findByRole('alert')).toHaveTextContent('Não foi possível falar')

    broken = false
    await user.click(section().getByRole('button', { name: 'Tentar de novo' }))

    expect(await screen.findByText('Nenhum pagamento registrado.')).toBeInTheDocument()
  })

  it('sem despesas e com um pagamento valendo, mostra quem tem a receber de volta', async () => {
    const opened = await openBalances(undefined, 1000)
    const url = `${API_URL}${opened.path}/expenses`
    const [expense] = (await (await opened.api.api(url)).json()).items
    await opened.api.api(`${url}/${expense.id}?version=1`, { method: 'DELETE' })
    opened.unmount()

    renderApp(`/grupos/${opened.group.id}/saldos`)

    await waitFor(async () =>
      expect((await rows('Saldos'))[1]).toContain('Brunoa receber R$ 10,00'),
    )
    expect(screen.queryByText('Ainda não há despesas')).not.toBeInTheDocument()
  })
})

describe('Aviso de pagamentos ao mudar despesas', () => {
  async function openExpenses(
    pay: 'active' | 'canceled' | 'none',
    intercept?: Parameters<typeof stubApi>[0],
  ) {
    const api = stubApi(intercept)
    const group = await api.seed('/groups', 'Churrasco')
    const ids: string[] = []
    for (const name of ['Ana', 'Bruno']) {
      ids.push((await api.seed(`/groups/${group.id}/participants`, name)).id)
    }
    const path = `/groups/${group.id}`
    await api.post(`${path}/expenses`, {
      description: 'Mercado',
      amount_cents: 1000,
      paid_by_id: ids[0],
    })
    if (pay !== 'none') {
      const payment = await api.post<Payment>(`${path}/payments`, {
        from_participant_id: ids[1],
        to_participant_id: ids[0],
        amount_cents: 500,
      })
      if (pay === 'canceled') {
        await api.api(`http://localhost:8000${path}/payments/${payment.id}/cancel`, {
          method: 'POST',
        })
      }
    }
    const view = renderApp(`/grupos/${group.id}/despesas`)
    await screen.findByRole('button', { name: 'Editar despesa Mercado' })
    return { api, ...view }
  }

  it('usa o texto do contrato', () => {
    expect(PAYMENTS_WARNING).toBe(
      'Há pagamentos registrados neste grupo. Mudar despesas muda os saldos, e quem já pagou pode passar a ter a receber. Os pagamentos não mudam.',
    )
  })

  it.each(['Editar', 'Excluir'])('avisa antes de %s, com pagamento valendo', async (action) => {
    const { user, api } = await openExpenses('active')

    await user.click(screen.getByRole('button', { name: `${action} despesa Mercado` }))

    expect(await screen.findByRole('note')).toHaveTextContent(PAYMENTS_WARNING)
    expect(api.sentBy('PUT')).toHaveLength(0)
    expect(api.sentBy('DELETE')).toHaveLength(0)
  })

  it.each([
    ['sem pagamentos', 'none'],
    ['só com cancelados', 'canceled'],
  ] as const)('%s, não avisa', async (_label, pay) => {
    const { user } = await openExpenses(pay)

    await user.click(screen.getByRole('button', { name: 'Editar despesa Mercado' }))

    await waitFor(() => expect(screen.queryByRole('note')).not.toBeInTheDocument())
  })

  it.each(['Editar', 'Excluir'])(
    'se a lista de pagamentos não carregar, avisa mesmo assim ao %s',
    async (action) => {
      const { user } = await openExpenses('none', (url, init) =>
        init.method === 'GET' && isPayments(url) ? lost() : undefined,
      )

      await user.click(screen.getByRole('button', { name: `${action} despesa Mercado` }))

      expect(await screen.findByRole('note')).toHaveTextContent(PAYMENTS_WARNING)
    },
  )
})
