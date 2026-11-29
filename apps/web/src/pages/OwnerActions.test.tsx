import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { API_URL } from '../config'
import { signInMock } from '../api/mockAccounts'
import { apiError, memoryStorage, renderApp, stubApi } from '../test/utils'

const IN_USE = 'Este participante já aparece em despesas ou pagamentos'
const dialog = () => within(screen.getByRole('alertdialog'))
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const names = () =>
  within(screen.getByRole('list', { name: /^Participantes/ }))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('span')?.textContent)

const isGroup = (url: string) => /\/groups\/[^/]+$/.test(url)
const isParticipant = (url: string) => /\/participants\/[^/]+$/.test(url)
const lost = () => {
  throw new TypeError('Failed to fetch')
}

/** Um grupo da Ana, com Bia como membro. Ana e Bruno participam; só Ana tem despesa. */
async function openGroup(who: 'ana' | 'bia' = 'ana', intercept?: Parameters<typeof stubApi>[0]) {
  const storage = memoryStorage()
  const api = stubApi(intercept, storage)
  signInMock(storage, 'bia@exemplo.com')
  signInMock(storage, 'ana@exemplo.com')
  const group = await api.seed('/groups', 'Churrasco')
  const path = `/groups/${group.id}`
  await api.post(`${path}/members`, { email: 'bia@exemplo.com' })
  const ids: Record<string, string> = {}
  for (const name of ['Ana', 'Bruno']) {
    ids[name] = (await api.seed(`${path}/participants`, name)).id
  }
  await api.post(`${path}/expenses`, {
    description: 'Mercado',
    amount_cents: 1000,
    paid_by_id: ids.Ana,
    split_between_ids: [ids.Ana],
  })
  signInMock(storage, `${who}@exemplo.com`)
  const view = renderApp(`/grupos/${group.id}`)
  await heading('Churrasco')
  await screen.findByRole('list', { name: /^Participantes/ })
  return { api, storage, group, ids, url: `${API_URL}${path}`, ...view }
}

describe('Membro que não é dono', () => {
  it('não vê editar nem excluir grupo ou participante', async () => {
    await openGroup('bia')

    expect(screen.queryByRole('button', { name: /grupo$/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /participante/ })).not.toBeInTheDocument()
    expect(names()).toEqual([undefined, undefined])
  })
})

describe('Editar grupo', () => {
  it('começa com o nome atual, salva e atualiza o título', async () => {
    const { user, api, url } = await openGroup()

    await user.click(await button('Editar grupo'))
    const field = screen.getByLabelText('Novo nome do grupo')
    expect(field).toHaveValue('Churrasco')
    expect(field).toHaveFocus()
    await user.clear(field)
    await user.type(field, 'Viagem{Enter}')

    expect(await heading('Viagem')).toBeInTheDocument()
    expect(screen.getByText('Nome do grupo alterado.')).toBeInTheDocument()
    expect(await button('Editar grupo')).toHaveFocus()
    expect(api.sentBy('PUT').map(([requested, init]) => [requested, init!.body])).toEqual([
      [url, '{"name":"Viagem"}'],
    ])
  })

  it('valida o nome e cancela sem enviar', async () => {
    const { user, api } = await openGroup()
    await user.click(await button('Editar grupo'))
    await user.clear(screen.getByLabelText('Novo nome do grupo'))

    await user.click(await button('Salvar nome'))
    expect(screen.getByRole('alert')).toHaveTextContent('Digite o nome do grupo.')

    await user.keyboard('{Escape}')
    expect(await heading('Churrasco')).toBeInTheDocument()
    expect(await button('Editar grupo')).toHaveFocus()
    expect(api.sentBy('PUT')).toHaveLength(0)
  })

  it('403 owner_required: mensagem clara', async () => {
    const { user } = await openGroup('ana', (url, init) =>
      init.method === 'PUT' && isGroup(url)
        ? apiError(403, 'owner_required', 'Texto da API.')
        : undefined,
    )
    await user.click(await button('Editar grupo'))

    await user.click(await button('Salvar nome'))

    expect(await screen.findByRole('alert')).toHaveTextContent('Só o dono do grupo pode fazer isso.')
  })
})

describe('Excluir grupo', () => {
  async function confirmDelete(opened: Awaited<ReturnType<typeof openGroup>>) {
    await opened.user.click(await button('Excluir grupo'))
    await opened.user.click(dialog().getByRole('button', { name: 'Excluir' }))
  }

  it('diz que o grupo some para todos; cancelar não altera nada', async () => {
    const { user, api } = await openGroup()

    await user.click(await button('Excluir grupo'))

    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Excluir o grupo “Churrasco”?')
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      /deixa de aparecer para todos os membros/,
    )
    expect(dialog().getByRole('button', { name: 'Cancelar' })).toHaveFocus()
    await user.click(dialog().getByRole('button', { name: 'Cancelar' }))
    expect(await button('Excluir grupo')).toHaveFocus()
    expect(api.sentBy('DELETE')).toHaveLength(0)
  })

  it('confirmar exclui, volta à lista com o aviso e some para o membro', async () => {
    const opened = await openGroup()

    await confirmDelete(opened)

    expect(await screen.findByText('Grupo “Churrasco” excluído.')).toBeInTheDocument()
    expect(await screen.findByText(/Nenhum grupo ainda/)).toBeInTheDocument()
    expect(screen.queryByText(/Grupo não encontrado/)).not.toBeInTheDocument()
    expect(opened.api.sentBy('DELETE').map(([url]) => url)).toEqual([opened.url])
    opened.unmount()
    signInMock(opened.storage, 'bia@exemplo.com')
    renderApp()
    expect(await screen.findByText(/Nenhum grupo ainda/)).toBeInTheDocument()
  })

  it('já excluído em outro aparelho: o resultado é o mesmo', async () => {
    const opened = await openGroup()
    await opened.api.api(opened.url, { method: 'DELETE' })

    await confirmDelete(opened)

    expect(await screen.findByText(/Grupo “Churrasco” excluído|Grupo não encontrado/)).toBeVisible()
    expect(await screen.findByText(/Nenhum grupo ainda/)).toBeInTheDocument()
  })

  it('sem resposta depois de excluir: confere a lista e avisa', async () => {
    let server: ReturnType<typeof stubApi>['api']
    const opened = await openGroup('ana', async (url, init) => {
      if (init.method !== 'DELETE' || !isGroup(url)) return undefined
      await server(url, init)
      return lost()
    })
    server = opened.api.api

    await confirmDelete(opened)

    expect(await screen.findByText('Grupo “Churrasco” excluído.')).toBeInTheDocument()
  })

  it('sem resposta e sem excluir: o grupo continua e dá para tentar de novo', async () => {
    const opened = await openGroup('ana', (url, init) =>
      init.method === 'DELETE' && isGroup(url) ? lost() : undefined,
    )

    await confirmDelete(opened)

    expect(await dialog().findByRole('alert')).toHaveTextContent('o grupo continua na lista')
    expect(dialog().getByRole('button', { name: 'Excluir' })).toBeEnabled()
  })
})

describe('Editar participante', () => {
  it('salva o novo nome', async () => {
    const { user, api } = await openGroup()
    await user.click(await button('Editar participante Bruno'))
    const field = screen.getByLabelText('Novo nome de Bruno')
    expect(field).toHaveValue('Bruno')

    await user.clear(field)
    await user.type(field, 'Bruno Souza{Enter}')

    expect(await screen.findByText('Nome alterado para “Bruno Souza”.')).toBeInTheDocument()
    expect(names()).toEqual(['Ana', 'Bruno Souza'])
    expect(api.sentBy('PUT')).toHaveLength(1)
  })

  it('mostra no campo o nome já usado e o vazio', async () => {
    const { user } = await openGroup()
    await user.click(await button('Editar participante Bruno'))
    const field = screen.getByLabelText('Novo nome de Bruno')

    await user.clear(field)
    await user.click(await button('Salvar nome'))
    expect(screen.getByRole('alert')).toHaveTextContent('Digite o nome do participante.')

    await user.type(field, 'ana{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Já existe um participante com esse nome no grupo.',
    )
    expect(field).toHaveAttribute('aria-invalid', 'true')
  })

  it('participante que não existe mais: avisa e atualiza a lista', async () => {
    const opened = await openGroup()
    await opened.user.click(await button('Editar participante Bruno'))
    await opened.api.api(`${opened.url}/participants/${opened.ids.Bruno}`, { method: 'DELETE' })

    await opened.user.click(await button('Salvar nome'))

    expect(await screen.findByRole('alert')).toHaveTextContent('Este participante não existe mais.')
    await waitFor(() => expect(names()).toEqual(['Ana']))
  })
})

describe('Excluir participante', () => {
  it('pede confirmação e exclui quem nunca foi usado', async () => {
    const { user, api } = await openGroup()
    await user.click(await button('Excluir participante Bruno'))
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName(
      'Excluir o participante “Bruno”?',
    )
    expect(api.sentBy('DELETE')).toHaveLength(0)

    await user.click(dialog().getByRole('button', { name: 'Excluir' }))

    expect(await screen.findByText('“Bruno” saiu do grupo.')).toHaveFocus()
    expect(names()).toEqual(['Ana'])
  })

  it('participant_in_use: mostra o texto do contrato e não apaga', async () => {
    const { user } = await openGroup()
    await user.click(await button('Excluir participante Ana'))

    await user.click(dialog().getByRole('button', { name: 'Excluir' }))

    expect(await dialog().findByRole('alert')).toHaveTextContent(IN_USE)
    expect(names()).toEqual(['Ana', 'Bruno'])
  })

  it.each([
    ['excluiu', true],
    ['não excluiu', false],
  ])('sem resposta e a API %s: confere a lista', async (_label, done) => {
    let server: ReturnType<typeof stubApi>['api']
    const opened = await openGroup('ana', async (url, init) => {
      if (init.method !== 'DELETE' || !isParticipant(url)) return undefined
      if (done) await server(url, init)
      return lost()
    })
    server = opened.api.api
    await opened.user.click(await button('Excluir participante Bruno'))

    await opened.user.click(dialog().getByRole('button', { name: 'Excluir' }))

    if (done) expect(await screen.findByText('“Bruno” saiu do grupo.')).toBeInTheDocument()
    else expect(await dialog().findByRole('alert')).toHaveTextContent('continua na lista')
    expect(opened.api.sentBy('DELETE')).toHaveLength(1)
  })
})

describe('Uma confirmação por vez no grupo', () => {
  const dialogs = () => screen.queryAllByRole('alertdialog')

  it('entre participantes e o grupo', async () => {
    const { user } = await openGroup()
    await user.click(await button('Excluir participante Ana'))
    await user.click(await button('Excluir participante Bruno'))
    expect(dialogs()).toHaveLength(1)
    expect(dialogs()[0]).toHaveAccessibleName(/Bruno/)

    await user.click(await button('Excluir grupo'))

    expect(dialogs()).toHaveLength(1)
    expect(dialogs()[0]).toHaveAccessibleName(/o grupo/)
    expect(await button('Excluir participante Ana')).toBeEnabled()
  })

  it('entre o grupo, uma despesa e um membro', async () => {
    const { user } = await openGroup()
    await user.click(await button('Excluir grupo'))
    await user.click(screen.getByRole('link', { name: 'Despesas' }))

    await user.click(await button('Excluir despesa Mercado'))

    expect(dialogs()).toHaveLength(1)
    expect(dialogs()[0]).toHaveAccessibleName('Excluir “Mercado”?')

    await user.click(screen.getByRole('link', { name: 'Membros' }))
    await user.click(await button('Remover bia@exemplo.com'))

    expect(dialogs()).toHaveLength(1)
    expect(dialogs()[0]).toHaveAccessibleName(/bia@exemplo\.com/)

    await user.click(await button('Excluir grupo'))
    expect(dialogs()).toHaveLength(1)
  })

  it('enquanto uma envia, nenhuma outra abre', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const { user } = await openGroup('ana', (_url, init) =>
      init.method === 'DELETE' ? wait.then(() => undefined) : undefined,
    )
    await user.click(await button('Excluir participante Bruno'))

    await user.click(dialog().getByRole('button', { name: 'Excluir' }))

    await waitFor(async () => expect(await button('Excluir grupo')).toBeDisabled())
    expect(await button('Excluir participante Ana')).toBeDisabled()
    release()
    await screen.findByText('“Bruno” saiu do grupo.')
    await waitFor(async () => expect(await button('Excluir grupo')).toBeEnabled())
  })
})
