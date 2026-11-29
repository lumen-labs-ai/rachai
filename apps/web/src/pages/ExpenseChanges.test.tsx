import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Expense } from '../api/types'
import { API_URL } from '../config'
import { apiError, renderApp, stubApi } from '../test/utils'

const card = (description: string) =>
  screen.getByRole('heading', { level: 3, name: new RegExp(description) }).closest('li')!
const editButton = (description: string) =>
  screen.findByRole('button', { name: `Editar despesa ${description}` })
const deleteButton = (description: string) =>
  screen.findByRole('button', { name: `Excluir despesa ${description}` })
const form = () => within(screen.getByRole('form', { name: /^Editar/ }))
const dialog = () => within(screen.getByRole('alertdialog'))
const save = () => form().getByRole('button', { name: /Salvar alterações|Salvando/ })
const confirm = () => dialog().getByRole('button', { name: /^Excluir$|Excluindo/ })
const titles = () =>
  within(screen.getByRole('list', { name: /^Despesas/ }))
    .queryAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent)
const text = (element: HTMLElement) => element.textContent!.replace(/\s/g, ' ')

const isExpense = (url: string) => /\/expenses\/[^/]+$/.test(url.split('?')[0])
const isList = (url: string) => url.endsWith('/expenses')
const lost = () => {
  throw new TypeError('Failed to fetch')
}

/** Um grupo com Ana, Bruno e Carla e a despesa "Mercado", de R$ 12,50, paga por Bruno. */
async function openExpense(intercept?: Parameters<typeof stubApi>[0]) {
  const api = stubApi(intercept)
  const group = await api.seed('/groups', 'Churrasco')
  const ids: Record<string, string> = {}
  for (const name of ['Ana', 'Bruno', 'Carla']) {
    ids[name] = (await api.seed(`/groups/${group.id}/participants`, name)).id
  }
  const path = `/groups/${group.id}/expenses`
  const expense = await api.post<Expense>(path, {
    description: 'Mercado',
    amount_cents: 1250,
    paid_by_id: ids.Bruno,
    split_between_ids: [ids.Ana, ids.Bruno],
  })
  const url = `${API_URL}${path}/${expense.id}`

  /** Outra pessoa mexe na despesa direto na API. */
  const otherEdits = (changes: object = {}, version = 1) =>
    api.api(url, {
      method: 'PUT',
      body: JSON.stringify({
        description: 'Feira',
        amount_cents: 2000,
        paid_by_id: ids.Carla,
        version,
        ...changes,
      }),
    })
  const otherDeletes = () => api.api(`${url}?version=1`, { method: 'DELETE' })
  const stored = async () =>
    ((await (await api.api(`${API_URL}${path}`)).json()) as { items: Expense[] }).items

  const view = renderApp(`/grupos/${group.id}/despesas`)
  await editButton('Mercado')
  const sent = () => api.sentBy('PUT').map(([, init]) => JSON.parse(init!.body as string))
  const deletes = () => api.sentBy('DELETE').map(([requested]) => requested)
  return { api, group, ids, expense, path, url, otherEdits, otherDeletes, stored, sent, deletes, ...view }
}

type User = ReturnType<typeof renderApp>['user']

async function startEdit(user: User) {
  await user.click(await editButton('Mercado'))
}

async function retype(user: User, label: string, value: string) {
  const field = form().getByLabelText(label)
  await user.clear(field)
  await user.type(field, value)
}

describe('Editar despesa', () => {
  it('começa com os valores da despesa e foca a descrição', async () => {
    const { user, ids } = await openExpense()

    await startEdit(user)

    expect(form().getByLabelText('Descrição')).toHaveValue('Mercado')
    expect(form().getByLabelText('Descrição')).toHaveFocus()
    expect(form().getByLabelText('Valor (R$)')).toHaveValue('12,50')
    expect(form().getByLabelText('Quem pagou')).toHaveValue(ids.Bruno)
    expect(form().getByRole('checkbox', { name: 'Ana' })).toBeChecked()
    expect(form().getByRole('checkbox', { name: 'Bruno' })).toBeChecked()
    expect(form().getByRole('checkbox', { name: 'Carla' })).not.toBeChecked()
  })

  it('salva com a version atual, sem a divisão quando ela não muda, e atualiza a lista', async () => {
    const { user, ids, sent } = await openExpense()
    await startEdit(user)

    await retype(user, 'Descrição', 'Mercado do mês')
    await retype(user, 'Valor (R$)', '1.000,00')
    // Desmarcar e marcar de novo não muda a divisão.
    await user.click(form().getByRole('checkbox', { name: 'Ana' }))
    await user.click(form().getByRole('checkbox', { name: 'Ana' }))
    await user.click(save())

    expect(await screen.findByText('Alterações salvas.')).toHaveFocus()
    expect(sent()).toEqual([
      { description: 'Mercado do mês', amount_cents: 100000, paid_by_id: ids.Bruno, version: 1 },
    ])
    expect(text(card('Mercado do mês'))).toContain('R$ 1.000,00')
    expect(text(card('Mercado do mês'))).toContain('R$ 500,00')
    expect(screen.queryByRole('form', { name: /^Editar/ })).not.toBeInTheDocument()
  })

  it('envia a divisão nova e a version seguinte em uma segunda edição', async () => {
    const { user, ids, sent } = await openExpense()
    await startEdit(user)
    await user.click(form().getByRole('checkbox', { name: 'Carla' }))
    await user.click(save())
    await screen.findByText('Alterações salvas.')

    await startEdit(user)
    expect(form().getByRole('checkbox', { name: 'Carla' })).toBeChecked()
    await user.selectOptions(form().getByLabelText('Quem pagou'), 'Ana')
    await user.click(save())
    await screen.findByText('Alterações salvas.')

    expect(sent()[0].split_between_ids).toEqual([ids.Ana, ids.Bruno, ids.Carla])
    expect(sent()[1]).toMatchObject({ paid_by_id: ids.Ana, version: 2 })
    expect(sent()[1]).not.toHaveProperty('split_between_ids')
  })

  it('cancelar fecha sem enviar e devolve o foco', async () => {
    const { user, sent } = await openExpense()
    await startEdit(user)
    await retype(user, 'Descrição', 'Outra')

    await user.click(form().getByRole('button', { name: 'Cancelar' }))

    expect(await editButton('Mercado')).toHaveFocus()
    expect(sent()).toHaveLength(0)
    await startEdit(user)
    expect(form().getByLabelText('Descrição')).toHaveValue('Mercado')
  })

  it('mostra os erros de validação e não envia', async () => {
    const { user, sent } = await openExpense()
    await startEdit(user)
    await user.clear(form().getByLabelText('Descrição'))
    await retype(user, 'Valor (R$)', '12.34')
    await user.click(form().getByRole('checkbox', { name: 'Ana' }))
    await user.click(form().getByRole('checkbox', { name: 'Bruno' }))

    await user.click(save())

    expect(form().getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Digite a descrição.',
      'Use vírgula para os centavos, como 12,50.',
      'Marque ao menos uma pessoa para dividir.',
    ])
    expect(sent()).toHaveLength(0)
  })

  it.each([
    [
      'too_long no campo',
      () =>
        apiError(400, 'validation_error', 'Dados inválidos.', [
          { field: 'description', code: 'too_long', message: 'Descrição longa demais.' },
        ]),
      'Descrição longa demais.',
    ],
    [
      '413',
      () => apiError(413, 'payload_too_large', 'A requisição é grande demais.'),
      'A requisição é grande demais.',
    ],
    ['413 sem o corpo do contrato', () => new Response('<html>', { status: 413 }), 'grande demais'],
  ])('mostra a recusa da API (%s) e mantém o que foi digitado', async (_label, answer, message) => {
    const { user } = await openExpense((_url, init) =>
      init.method === 'PUT' ? answer() : undefined,
    )
    await startEdit(user)
    await retype(user, 'Descrição', 'Nova')

    await user.click(save())

    expect(await form().findByRole('alert')).toHaveTextContent(message)
    expect(form().getByLabelText('Descrição')).toHaveValue('Nova')
    expect(save()).toBeEnabled()
  })

  it('desabilita os botões durante o envio e envia uma vez só', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const { user, sent } = await openExpense((_url, init) =>
      init.method === 'PUT' ? wait.then(() => undefined) : undefined,
    )
    await startEdit(user)

    await user.type(form().getByLabelText('Valor (R$)'), '{Enter}{Enter}')

    expect(await form().findByRole('button', { name: 'Salvando…' })).toBeDisabled()
    expect(form().getByRole('button', { name: 'Cancelar' })).toBeDisabled()
    expect(form().getByLabelText('Descrição')).toHaveAttribute('readonly')
    expect(sent()).toHaveLength(1)
    release()
    expect(await screen.findByText('Alterações salvas.')).toBeInTheDocument()
  })

  it('409: recarrega a despesa, pede para refazer e não reenvia sozinho', async () => {
    const { user, otherEdits, sent } = await openExpense()
    await startEdit(user)
    await retype(user, 'Descrição', 'Minha versão')
    await otherEdits()

    await user.click(save())

    expect(await screen.findByText(/a sua alteração não foi salva/)).toBeInTheDocument()
    expect(form().getByLabelText('Descrição')).toHaveValue('Feira')
    expect(form().getByLabelText('Valor (R$)')).toHaveValue('20,00')
    expect(form().getByLabelText('Descrição')).toHaveFocus()
    expect(sent()).toHaveLength(1)

    await retype(user, 'Descrição', 'Minha versão')
    await user.click(save())

    await screen.findByText('Alterações salvas.')
    expect(sent()[1]).toMatchObject({ description: 'Minha versão', version: 2 })
  })

  it('409 sem conseguir recarregar: trava o envio até a lista chegar', async () => {
    let offline = false
    const { user, otherEdits, sent } = await openExpense((url, init) => {
      if (init.method === 'PUT') offline = true
      return offline && isList(url) ? lost() : undefined
    })
    await startEdit(user)
    await otherEdits()

    await user.click(save())

    expect(await screen.findByText(/a lista não carregou/)).toBeInTheDocument()
    expect(save()).toBeDisabled()
    expect(form().getByRole('button', { name: 'Cancelar' })).toBeEnabled()
    await user.type(form().getByLabelText('Descrição'), '{Enter}')
    expect(sent()).toHaveLength(1)

    offline = false
    await user.click(form().getByRole('button', { name: 'Recarregar a lista' }))

    expect(await screen.findByText(/a sua alteração não foi salva/)).toBeInTheDocument()
    expect(form().getByLabelText('Descrição')).toHaveValue('Feira')
    expect(save()).toBeEnabled()
  })

  it('cancelar depois de a lista falhar não libera editar nem excluir', async () => {
    let offline = false
    const { user } = await openExpense((url, init) => {
      if (init.method === 'PUT') {
        offline = true
        return lost()
      }
      return offline && isList(url) ? lost() : undefined
    })
    await startEdit(user)
    await user.click(save())
    await screen.findByText(/a lista não carregou/)

    await user.click(form().getByRole('button', { name: 'Cancelar' }))

    expect(await editButton('Mercado')).toBeDisabled()
    expect(await deleteButton('Mercado')).toBeDisabled()
    offline = false
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(async () => expect(await editButton('Mercado')).toBeEnabled())
  })

  it('404 da despesa: avisa que ela não existe mais e atualiza a lista', async () => {
    const { user, otherDeletes } = await openExpense()
    await startEdit(user)
    await otherDeletes()

    await user.click(save())

    const notice = await screen.findByText(/não existe mais, então a alteração não foi salva/)
    expect(notice).toHaveFocus()
    expect(await screen.findByText('Nenhuma despesa lançada ainda.')).toBeInTheDocument()
  })

  it('sem resposta e sem salvar: recarrega e libera o reenvio com o que foi digitado', async () => {
    let fail = true
    const { user, sent } = await openExpense((_url, init) =>
      init.method === 'PUT' && fail ? lost() : undefined,
    )
    await startEdit(user)
    await retype(user, 'Descrição', 'Nova')

    await user.click(save())

    expect(await screen.findByText(/continua como antes/)).toBeInTheDocument()
    expect(form().getByLabelText('Descrição')).toHaveValue('Nova')
    expect(sent()).toHaveLength(1)
    fail = false
    await user.click(save())
    await screen.findByText('Alterações salvas.')
    expect(sent()[1]).toMatchObject({ description: 'Nova', version: 1 })
  })

  it('sem resposta depois de salvar: mostra a despesa recarregada', async () => {
    let server: ReturnType<typeof stubApi>['api']
    const opened = await openExpense(async (url, init) => {
      if (init.method !== 'PUT') return undefined
      await server(url, init)
      return apiError(500, 'internal_error', 'Falha inesperada.')
    })
    server = opened.api.api
    await startEdit(opened.user)
    await retype(opened.user, 'Descrição', 'Nova')

    await opened.user.click(save())

    expect(await screen.findByText(/recarregada e está diferente/)).toBeInTheDocument()
    expect(form().getByLabelText('Descrição')).toHaveValue('Nova')
    expect(screen.getByRole('form', { name: 'Editar “Nova”' })).toBeInTheDocument()
    expect(opened.sent()).toHaveLength(1)
  })

  it('não deixa mudar a divisão sem o nome de quem já divide', async () => {
    const { user, sent } = await openExpense((url) =>
      url.endsWith('/participants')
        ? Response.json({
            items: [{ id: 'x', group_id: 'g', name: 'Zeca', created_at: '2026-12-01T10:00:00Z' }],
          })
        : undefined,
    )
    await startEdit(user)
    await user.selectOptions(form().getByLabelText('Quem pagou'), 'Zeca')

    await user.click(form().getByRole('checkbox', { name: 'Zeca' }))
    await user.click(save())

    expect(form().getByRole('alert')).toHaveTextContent('está desatualizada')
    expect(sent()).toHaveLength(0)
  })

  it('avisa que o grupo não existe se ele sumir antes de salvar', async () => {
    let removed = false
    const { user } = await openExpense((url) =>
      removed && !url.endsWith('/groups') && !url.endsWith('/health') && !url.includes('/auth/')
        ? apiError(404, 'group_not_found', 'Grupo não encontrado.')
        : undefined,
    )
    await startEdit(user)
    removed = true

    await user.click(save())

    expect(await screen.findByText(/Grupo não encontrado\. Ele não existe ou você não tem acesso/)).toBeInTheDocument()
  })
})

describe('Excluir despesa', () => {
  it('só envia depois da confirmação; o foco começa em Cancelar', async () => {
    const { user, deletes } = await openExpense()

    await user.click(await deleteButton('Mercado'))

    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Excluir “Mercado”?')
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(/Não dá para desfazer/)
    expect(dialog().getByRole('button', { name: 'Cancelar' })).toHaveFocus()
    expect(deletes()).toHaveLength(0)
  })

  it.each(['botão', 'Escape'])('cancelar por %s não altera nada', async (how) => {
    const { user, deletes, stored } = await openExpense()
    await user.click(await deleteButton('Mercado'))

    if (how === 'Escape') await user.keyboard('{Escape}')
    else await user.click(dialog().getByRole('button', { name: 'Cancelar' }))

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(await deleteButton('Mercado')).toHaveFocus()
    expect(titles()).toEqual(['Mercado'])
    expect(deletes()).toHaveLength(0)
    expect(await stored()).toHaveLength(1)
  })

  it('confirmar envia a version atual e tira a despesa da lista, mesmo depois de recarregar', async () => {
    const { user, url, group, deletes, unmount } = await openExpense()
    await user.click(await deleteButton('Mercado'))

    await user.click(confirm())

    expect(await screen.findByText('Despesa “Mercado” excluída.')).toHaveFocus()
    expect(await screen.findByText('Nenhuma despesa lançada ainda.')).toBeInTheDocument()
    expect(deletes()).toEqual([`${url}?version=1`])
    unmount()
    renderApp(`/grupos/${group.id}/despesas`)
    expect(await screen.findByText('Nenhuma despesa lançada ainda.')).toBeInTheDocument()
  })

  it('desabilita os botões durante o envio', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const { user, deletes } = await openExpense((_url, init) =>
      init.method === 'DELETE' ? wait.then(() => undefined) : undefined,
    )
    await user.click(await deleteButton('Mercado'))

    await user.dblClick(confirm())

    expect(await dialog().findByRole('button', { name: 'Excluindo…' })).toBeDisabled()
    expect(dialog().getByRole('button', { name: 'Cancelar' })).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(deletes()).toHaveLength(1)
    release()
    expect(await screen.findByText('Despesa “Mercado” excluída.')).toBeInTheDocument()
  })

  it('409: mostra a despesa atual e pede para confirmar de novo', async () => {
    const { user, url, otherEdits, deletes, stored } = await openExpense()
    await user.click(await deleteButton('Mercado'))
    await otherEdits()

    await user.click(confirm())

    expect(await screen.findByText(/nada foi excluído/)).toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Excluir “Feira”?')
    expect(text(card('Feira'))).toContain('R$ 20,00')
    expect(deletes()).toHaveLength(1)
    expect(await stored()).toHaveLength(1)

    await user.click(confirm())

    expect(await screen.findByText('Despesa “Feira” excluída.')).toBeInTheDocument()
    expect(deletes()[1]).toBe(`${url}?version=2`)
  })

  it('404: avisa que já tinha sido excluída e atualiza a lista', async () => {
    const { user, otherDeletes } = await openExpense()
    await user.click(await deleteButton('Mercado'))
    await otherDeletes()

    await user.click(confirm())

    expect(await screen.findByText(/já tinha sido excluída/)).toBeInTheDocument()
    expect(await screen.findByText('Nenhuma despesa lançada ainda.')).toBeInTheDocument()
  })

  it('sem resposta e sem excluir: recarrega e pede nova confirmação', async () => {
    const { user, deletes } = await openExpense((_url, init) =>
      init.method === 'DELETE' ? lost() : undefined,
    )
    await user.click(await deleteButton('Mercado'))

    await user.click(confirm())

    expect(await screen.findByText(/a despesa continua lá/)).toBeInTheDocument()
    expect(confirm()).toBeEnabled()
    expect(deletes()).toHaveLength(1)
  })

  it('sem resposta depois de excluir: a lista recarregada mostra que deu certo', async () => {
    let server: ReturnType<typeof stubApi>['api']
    const opened = await openExpense(async (url, init) => {
      if (init.method !== 'DELETE') return undefined
      await server(url, init)
      return lost()
    })
    server = opened.api.api
    await opened.user.click(await deleteButton('Mercado'))

    await opened.user.click(confirm())

    expect(await screen.findByText('Despesa “Mercado” excluída.')).toBeInTheDocument()
    expect(opened.deletes()).toHaveLength(1)
  })

  it('sem resposta e sem lista: trava a confirmação até recarregar', async () => {
    let offline = false
    const { user, deletes } = await openExpense((url, init) => {
      if (init.method === 'DELETE') {
        offline = true
        return lost()
      }
      return offline && isList(url) ? lost() : undefined
    })
    await user.click(await deleteButton('Mercado'))

    await user.click(confirm())

    expect(await screen.findByText(/a lista não carregou/)).toBeInTheDocument()
    expect(confirm()).toBeDisabled()
    expect(dialog().getByRole('button', { name: 'Cancelar' })).toHaveFocus()
    offline = false
    await user.click(dialog().getByRole('button', { name: 'Recarregar a lista' }))
    expect(await screen.findByText(/a despesa continua lá/)).toBeInTheDocument()
    expect(confirm()).toBeEnabled()
    expect(deletes()).toHaveLength(1)
  })

  it('mostra uma recusa da API sem fechar a confirmação', async () => {
    const { user } = await openExpense((url, init) =>
      init.method === 'DELETE' && isExpense(url)
        ? apiError(405, 'method_not_allowed', 'Método não aceito.')
        : undefined,
    )
    await user.click(await deleteButton('Mercado'))

    await user.click(confirm())

    expect(await dialog().findByRole('alert')).toHaveTextContent('Método não aceito.')
    expect(confirm()).toBeEnabled()
  })
})

describe('Uma confirmação de exclusão por vez', () => {
  /** Como `openExpense`, com uma segunda despesa, "Gelo". */
  async function openTwo(intercept?: Parameters<typeof stubApi>[0]) {
    const opened = await openExpense(intercept)
    await opened.user.type(screen.getByLabelText('Descrição'), 'Gelo')
    await opened.user.type(screen.getByLabelText('Valor (R$)'), '3,00')
    await opened.user.selectOptions(screen.getByLabelText('Quem pagou'), 'Ana')
    await opened.user.click(screen.getByRole('button', { name: 'Salvar despesa' }))
    await screen.findByText('Despesa “Gelo” lançada.')
    return opened
  }
  const dialogs = () => screen.queryAllByRole('alertdialog')

  it('abrir outra fecha a anterior, foca Cancelar e não envia nada', async () => {
    const { user, deletes } = await openTwo()
    await user.click(await deleteButton('Mercado'))

    await user.click(await deleteButton('Gelo'))

    expect(dialogs()).toHaveLength(1)
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Excluir “Gelo”?')
    expect(dialog().getByRole('button', { name: 'Cancelar' })).toHaveFocus()
    // O primeiro cartão volta a oferecer as ações.
    expect(await editButton('Mercado')).toBeEnabled()
    expect(await deleteButton('Mercado')).toBeEnabled()
    expect(deletes()).toHaveLength(0)
  })

  it('cancelar a segunda não reabre a primeira e devolve o foco a quem a abriu', async () => {
    const { user } = await openTwo()
    await user.click(await deleteButton('Mercado'))
    await user.click(await deleteButton('Gelo'))

    await user.keyboard('{Escape}')

    expect(dialogs()).toHaveLength(0)
    expect(await deleteButton('Gelo')).toHaveFocus()
  })

  it('confirma só a despesa da confirmação aberta e depois libera as outras', async () => {
    const { user, deletes, stored } = await openTwo()
    await user.click(await deleteButton('Mercado'))
    await user.click(await deleteButton('Gelo'))

    await user.click(confirm())

    await screen.findByText('Despesa “Gelo” excluída.')
    expect(deletes()).toHaveLength(1)
    expect((await stored()).map((item) => item.description)).toEqual(['Mercado'])
    expect(dialogs()).toHaveLength(0)
    await waitFor(async () => expect(await deleteButton('Mercado')).toBeEnabled())
  })

  it('durante o envio, não abre outra confirmação', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const { user } = await openTwo((_url, init) =>
      init.method === 'DELETE' ? wait.then(() => undefined) : undefined,
    )
    await user.click(await deleteButton('Mercado'))

    await user.click(confirm())

    expect(await deleteButton('Gelo')).toBeDisabled()
    await user.click(await deleteButton('Gelo'))
    expect(dialogs()).toHaveLength(1)
    // Editar outra despesa continua possível.
    expect(await editButton('Gelo')).toBeEnabled()

    release()
    await screen.findByText('Despesa “Mercado” excluída.')
    await waitFor(async () => expect(await deleteButton('Gelo')).toBeEnabled())
  })

  it('enquanto recarrega depois de um 409, não abre outra; depois, abrir outra fecha', async () => {
    let hold = false
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const { user, otherEdits } = await openTwo((url, init) =>
      hold && init.method === 'GET' && isList(url) ? wait.then(() => undefined) : undefined,
    )
    await user.click(await deleteButton('Mercado'))
    await otherEdits()
    hold = true

    await user.click(confirm())

    expect(await screen.findByText(/Recarregando…/)).toBeInTheDocument()
    expect(await deleteButton('Gelo')).toBeDisabled()
    release()
    expect(await screen.findByText(/nada foi excluído/)).toBeInTheDocument()

    await user.click(await deleteButton('Gelo'))

    expect(dialogs()).toHaveLength(1)
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Excluir “Gelo”?')
    expect(screen.queryByText(/nada foi excluído/)).not.toBeInTheDocument()
  })

  it('se a outra pessoa excluir a despesa em confirmação, as demais continuam livres', async () => {
    const { user, otherDeletes } = await openTwo()
    await user.click(await deleteButton('Mercado'))
    await otherDeletes()

    await user.click(confirm())

    await screen.findByText(/já tinha sido excluída/)
    await waitFor(async () => expect(await deleteButton('Gelo')).toBeEnabled())
    await user.click(await deleteButton('Gelo'))
    expect(dialogs()).toHaveLength(1)
  })
})
