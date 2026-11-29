import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { API_URL } from '../config'
import { signInMock } from '../api/mockAccounts'
import { apiError, memoryStorage, renderApp, stubApi } from '../test/utils'

const emailField = () => screen.getByLabelText('E-mail da pessoa')
const addButton = () => screen.getByRole('button', { name: /Adicionar membro|Adicionando/ })
const items = async () =>
  within(await screen.findByRole('list', { name: /^Membros/ }))
    .getAllByRole('listitem')
    .map((item) => item.textContent)
const dialog = () => within(screen.getByRole('alertdialog'))

const isMembers = (url: string) => /\/members(\/[^/]+)?$/.test(url)
const lost = () => {
  throw new TypeError('Failed to fetch')
}

/**
 * Um grupo da Ana, com Bia como membro; Caio tem conta e está fora. A tela abre com a
 * conta pedida.
 */
async function openMembers(
  who: 'ana' | 'bia' = 'ana',
  intercept?: Parameters<typeof stubApi>[0],
  members = ['bia@exemplo.com'],
) {
  const storage = memoryStorage()
  const api = stubApi(intercept, storage)
  const ids = {
    bia: signInMock(storage, 'bia@exemplo.com').id,
    caio: signInMock(storage, 'caio@exemplo.com').id,
    ana: signInMock(storage, 'ana@exemplo.com').id,
  }
  const group = await api.seed('/groups', 'Churrasco')
  for (const email of members) await api.post(`/groups/${group.id}/members`, { email })
  signInMock(storage, `${who}@exemplo.com`)
  const view = renderApp(`/grupos/${group.id}/membros`)
  await screen.findByRole('list', { name: /^Membros/ })
  const path = `${API_URL}/groups/${group.id}`
  /** O dono mexe no grupo por outro aparelho, e a sessão desta tela continua. */
  async function asOwner(request: () => Promise<unknown>) {
    signInMock(storage, 'ana@exemplo.com')
    await request()
    signInMock(storage, `${who}@exemplo.com`)
  }
  return { api, storage, group, ids, path, asOwner, ...view }
}

describe('Grupos de cada conta', () => {
  it('lista só os grupos em que a conta é dona ou membro', async () => {
    const { storage, api, unmount } = await openMembers('ana')
    signInMock(storage, 'bia@exemplo.com')
    await api.seed('/groups', 'Só da Bia')
    unmount()

    signInMock(storage, 'bia@exemplo.com')
    const bia = renderApp()
    const list = await screen.findByRole('list', { name: 'Seus grupos' })
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Só da BiaVocê é o dono'),
      expect.stringContaining('ChurrascoVocê é membro'),
    ])
    bia.unmount()

    signInMock(storage, 'caio@exemplo.com')
    renderApp()
    expect(await screen.findByText(/Nenhum grupo ainda/)).toBeInTheDocument()
  })

  it('quem não tem acesso vê "Grupo não encontrado" e volta à lista', async () => {
    const { storage, group, unmount } = await openMembers('ana')
    unmount()
    signInMock(storage, 'caio@exemplo.com')

    renderApp(`/grupos/${group.id}/membros`)

    expect(await screen.findByText(/Grupo não encontrado\./)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Grupos' })).toBeInTheDocument()
    expect(screen.queryByText('Churrasco')).not.toBeInTheDocument()
  })

  it('se o acesso for tirado com a tela aberta, volta à lista sem o grupo', async () => {
    const { user, api, path, ids, asOwner } = await openMembers('bia')
    await screen.findByRole('heading', { level: 1, name: 'Churrasco' })
    await asOwner(() => api.api(`${path}/members/${ids.bia}`, { method: 'DELETE' }))

    await user.click(screen.getByRole('link', { name: 'Participantes' }))

    expect(await screen.findByText(/Grupo não encontrado\./)).toBeInTheDocument()
    expect(await screen.findByText(/Nenhum grupo ainda/)).toBeInTheDocument()
  })
})

describe('Membros do grupo: dono', () => {
  it('é uma seção do grupo, com o dono primeiro e o papel de cada um', async () => {
    await openMembers('ana')

    expect(await items()).toEqual([
      'ana@exemplo.comDono (você)',
      'bia@exemplo.comMembroRemover',
    ])
    expect(screen.getByRole('link', { name: 'Membros' })).toHaveAttribute('aria-current', 'page')
    expect(document.title).toBe('Membros · Churrasco · Rachaí')
    expect(emailField()).toHaveAttribute('autocomplete', 'off')
    expect(screen.queryByRole('button', { name: 'Sair do grupo' })).not.toBeInTheDocument()
  })

  it('adiciona pelo e-mail uma conta que já existe', async () => {
    const { user } = await openMembers('ana')

    await user.type(emailField(), ' Caio@Exemplo.com{Enter}')

    expect(
      await screen.findByText('Conta caio@exemplo.com adicionada ao grupo.'),
    ).toBeInTheDocument()
    await waitFor(async () => expect(await items()).toHaveLength(3))
    expect(emailField()).toHaveValue('')
    expect(emailField()).toHaveFocus()
  })

  it.each([
    ['ninguem@exemplo.com', 'Não encontramos conta com este e-mail.'],
    ['bia@exemplo.com', 'Esta conta já faz parte do grupo.'],
    ['ana@exemplo.com', 'Esta conta já faz parte do grupo.'],
  ])('mostra no campo por que %s não entrou', async (address, message) => {
    const { user } = await openMembers('ana')

    await user.type(emailField(), `${address}{Enter}`)

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(emailField()).toHaveAttribute('aria-invalid', 'true')
    expect(emailField()).toHaveValue(address)
  })

  it.each([
    ['', 'Digite o e-mail.'],
    ['caio', 'Digite um e-mail válido'],
  ])('recusa "%s" sem enviar', async (address, message) => {
    const { user, api } = await openMembers('ana')
    const before = api.posts().length

    if (address) await user.type(emailField(), address)
    await user.click(addButton())

    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(api.posts()).toHaveLength(before)
  })

  it('com 429, mostra a mensagem de limite', async () => {
    const { user } = await openMembers('ana', (url, init) =>
      init.method === 'POST' && isMembers(url)
        ? apiError(429, 'too_many_attempts', 'Aguarde.')
        : undefined,
    )

    await user.type(emailField(), 'caio@exemplo.com{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Muitas tentativas. Tente de novo em alguns minutos.',
    )
  })

  it('403 owner_required ao adicionar: mensagem clara', async () => {
    const { user } = await openMembers('ana', (url, init) =>
      init.method === 'POST' && isMembers(url)
        ? apiError(403, 'owner_required', 'Só o dono.')
        : undefined,
    )

    await user.type(emailField(), 'caio@exemplo.com{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('Só o dono do grupo pode fazer isso.')
  })

  it('só remove depois da confirmação; cancelar não altera nada', async () => {
    const { user, api } = await openMembers('ana')
    const open = () => screen.getByRole('button', { name: 'Remover bia@exemplo.com' })

    await user.click(open())

    expect(screen.getByRole('alertdialog')).toHaveAccessibleName(
      'Remover bia@exemplo.com do grupo?',
    )
    expect(dialog().getByRole('button', { name: 'Cancelar' })).toHaveFocus()
    expect(api.sentBy('DELETE')).toHaveLength(0)

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(await items()).toHaveLength(2)
    expect(api.sentBy('DELETE')).toHaveLength(0)
  })

  it('confirmar remove o membro e avisa', async () => {
    const { user, api, ids, path } = await openMembers('ana')
    await user.click(screen.getByRole('button', { name: 'Remover bia@exemplo.com' }))

    await user.click(dialog().getByRole('button', { name: 'Remover' }))

    expect(await screen.findByText('bia@exemplo.com foi removido do grupo.')).toHaveFocus()
    expect(await items()).toEqual(['ana@exemplo.comDono (você)'])
    expect(api.sentBy('DELETE').map(([url]) => url)).toEqual([`${path}/members/${ids.bia}`])
  })

  it('abre uma confirmação por vez e trava as outras durante o envio', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const { user, api } = await openMembers(
      'ana',
      (_url, init) => (init.method === 'DELETE' ? wait.then(() => undefined) : undefined),
      ['bia@exemplo.com', 'caio@exemplo.com'],
    )
    const open = (who: string) => screen.getByRole('button', { name: `Remover ${who}@exemplo.com` })

    await user.click(open('bia'))
    await user.click(open('caio'))

    expect(screen.getAllByRole('alertdialog')).toHaveLength(1)
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName(/caio/)

    await user.dblClick(dialog().getByRole('button', { name: 'Remover' }))

    expect(await dialog().findByRole('button', { name: 'Removendo…' })).toBeDisabled()
    expect(open('bia')).toBeDisabled()
    expect(api.sentBy('DELETE')).toHaveLength(1)
    release()
    await screen.findByText(/foi removido do grupo/)
    expect(open('bia')).toBeEnabled()
  })

  it.each([
    ['owner_required', 403, 'Só o dono do grupo pode fazer isso.'],
    ['member_not_found', 404, 'Esta pessoa já não faz parte do grupo.'],
    ['owner_cannot_leave', 409, 'O dono não pode sair do grupo nem ser removido.'],
  ])('mostra %s com mensagem clara', async (code, status, message) => {
    const { user } = await openMembers('ana', (_url, init) =>
      init.method === 'DELETE' ? apiError(status, code, 'Texto da API.') : undefined,
    )
    await user.click(screen.getByRole('button', { name: 'Remover bia@exemplo.com' }))

    await user.click(dialog().getByRole('button', { name: 'Remover' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('sem resposta, pede para conferir a lista e deixa a confirmação aberta', async () => {
    const { user } = await openMembers('ana', (_url, init) =>
      init.method === 'DELETE' ? lost() : undefined,
    )
    await user.click(screen.getByRole('button', { name: 'Remover bia@exemplo.com' }))

    await user.click(dialog().getByRole('button', { name: 'Remover' }))

    expect(await dialog().findByRole('alert')).toHaveTextContent(
      'Não deu para confirmar. Confira a lista antes de tentar de novo.',
    )
    expect(dialog().getByRole('button', { name: 'Remover' })).toBeEnabled()
  })
})

describe('Membros do grupo: quem não é dono', () => {
  it('vê a lista, mas não adiciona nem remove', async () => {
    await openMembers('bia')

    expect(await items()).toEqual(['ana@exemplo.comDono', 'bia@exemplo.comMembro (você)'])
    expect(screen.queryByLabelText('E-mail da pessoa')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Remover/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sair do grupo' })).toBeInTheDocument()
  })

  it('sair pede confirmação; cancelar não altera nada', async () => {
    const { user, api } = await openMembers('bia')
    await screen.findByRole('heading', { level: 1, name: 'Churrasco' })

    await user.click(screen.getByRole('button', { name: 'Sair do grupo' }))

    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Sair do grupo “Churrasco”?')
    await user.click(dialog().getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(api.sentBy('DELETE')).toHaveLength(0)
  })

  it('confirmar sai do grupo e volta à lista, sem ele', async () => {
    const { user, ids, path, api } = await openMembers('bia')
    await screen.findByRole('heading', { level: 1, name: 'Churrasco' })
    await user.click(screen.getByRole('button', { name: 'Sair do grupo' }))

    await user.click(dialog().getByRole('button', { name: 'Sair' }))

    expect(await screen.findByText('Você saiu do grupo “Churrasco”.')).toBeInTheDocument()
    expect(await screen.findByText(/Nenhum grupo ainda/)).toBeInTheDocument()
    expect(screen.queryByText(/Grupo não encontrado/)).not.toBeInTheDocument()
    expect(api.sentBy('DELETE').map(([url]) => url)).toEqual([`${path}/members/${ids.bia}`])
  })
})
