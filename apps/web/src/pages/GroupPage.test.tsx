import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { apiError, renderApp, stubApi } from '../test/utils'

const input = () => screen.getByLabelText('Nome do participante')
const button = () => screen.getByRole('button', { name: /Adicionar|Adicionando/ })
const list = () => screen.findByRole('list', { name: /Participantes/ })
const names = async () =>
  within(await list())
    .getAllByRole('listitem')
    // Só o nome: o dono também vê os botões de cada pessoa.
    .map((item) => item.querySelector('span')?.textContent ?? item.textContent)

const UNKNOWN_ID = '3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10'
const isParticipants = (url: string) => url.endsWith('/participants')

async function openGroup(intercept?: Parameters<typeof stubApi>[0], members: string[] = []) {
  const api = stubApi(intercept)
  const group = await api.seed('/groups', 'Churrasco')
  for (const name of members) await api.seed(`/groups/${group.id}/participants`, name)
  const view = renderApp(`/grupos/${group.id}`)
  // A tela aparece depois de a sessão ser conferida.
  await screen.findByLabelText('Nome do participante')
  return { api, group, ...view }
}

describe('Tela do grupo', () => {
  it('mostra carregando, o nome do grupo e a lista vazia', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    await openGroup((url) => (isParticipants(url) ? wait.then(() => undefined) : undefined))
    expect(screen.getByText('Carregando participantes…')).toBeInTheDocument()
    release()
    expect(await screen.findByRole('heading', { level: 1, name: 'Churrasco' })).toBeInTheDocument()
    expect(await screen.findByText(/Ninguém no grupo ainda/)).toBeInTheDocument()
  })

  it('adiciona participantes na ordem e mantém depois de recarregar', async () => {
    const { user, unmount, group } = await openGroup()
    await screen.findByText(/Ninguém no grupo ainda/)

    await user.type(input(), 'Ana{Enter}')
    await screen.findByText('“Ana” entrou no grupo.')
    expect(input()).toHaveValue('')
    expect(input()).toHaveFocus()
    await user.type(input(), 'Bruno{Enter}')
    await screen.findByText('“Bruno” entrou no grupo.')

    expect(await names()).toEqual(['Ana', 'Bruno'])
    expect(screen.getByRole('heading', { name: 'Participantes (2)' })).toBeInTheDocument()

    unmount()
    renderApp(`/grupos/${group.id}`)
    expect(await names()).toEqual(['Ana', 'Bruno'])
  })

  it.each(['', '   '])('recusa o nome "%s" sem chamar a API', async (value) => {
    const { user, api } = await openGroup()
    await screen.findByText(/Ninguém no grupo ainda/)

    if (value) await user.type(input(), value)
    await user.click(button())

    expect(screen.getByRole('alert')).toHaveTextContent('Digite o nome do participante.')
    expect(api.posts()).toHaveLength(0)
  })

  it('recusa nome com mais de 50 caracteres', async () => {
    const { user, api } = await openGroup()

    await user.click(input())
    await user.paste('a'.repeat(51))
    await user.click(button())

    expect(screen.getByRole('alert')).toHaveTextContent('O nome pode ter no máximo 50 caracteres.')
    expect(api.posts()).toHaveLength(0)
  })

  it('no texto bruto longo demais, cita o limite do participante', async () => {
    const { user, api } = await openGroup()

    await user.click(input())
    await user.paste(`Ana${' '.repeat(998)}`)
    await user.click(button())

    expect(screen.getByRole('alert')).toHaveTextContent(
      /^O nome pode ter no máximo 50 caracteres\.$/,
    )
    expect(api.posts()).toHaveLength(0)
  })

  it('mostra o erro de nome repetido, ignorando maiúsculas', async () => {
    const { user } = await openGroup(undefined, ['João'])
    await list()

    await user.type(input(), 'JOÃO{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Já existe um participante com esse nome no grupo.',
    )
    expect(input()).toHaveAttribute('aria-invalid', 'true')
    expect(input()).toHaveValue('JOÃO')
    expect(await names()).toEqual(['João'])
  })

  it('aceita nomes que diferem no acento', async () => {
    const { user } = await openGroup(undefined, ['João'])
    await list()

    await user.type(input(), 'Joao{Enter}')

    await waitFor(async () => expect(await names()).toEqual(['João', 'Joao']))
  })

  it('mostra erro ao carregar os participantes e tenta de novo', async () => {
    let broken = true
    const { user } = await openGroup((url) => {
      if (isParticipants(url) && broken) throw new TypeError('Failed to fetch')
      return undefined
    })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível falar com o servidor.',
    )

    broken = false
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))

    expect(await screen.findByText(/Ninguém no grupo ainda/)).toBeInTheDocument()
  })

  it('continua utilizável se só a busca do nome do grupo falhar', async () => {
    await openGroup((url) => {
      if (url.endsWith('/groups')) throw new TypeError('Failed to fetch')
      return undefined
    })

    expect(await screen.findByRole('heading', { level: 1, name: 'Grupo' })).toBeInTheDocument()
    expect(await screen.findByText(/Ninguém no grupo ainda/)).toBeInTheDocument()
  })

  it('volta para a lista sem ficar buscando o grupo que não existe', async () => {
    const api = stubApi()
    renderApp(`/grupos/${UNKNOWN_ID}`)
    await screen.findByText(/Grupo não encontrado\./)
    await screen.findByText(/Nenhum grupo ainda/)
    // Tempo para uma repetição aparecer, se houvesse.
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(api.fetchMock.mock.calls.filter(([url]) => isParticipants(url))).toHaveLength(1)
  })

  it('avisa que o grupo não existe', async () => {
    stubApi()
    renderApp(`/grupos/${UNKNOWN_ID}`)

    expect(await screen.findByText(/Grupo não encontrado\. Ele não existe ou você não tem acesso/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Grupos' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Nome do participante')).not.toBeInTheDocument()
  })

  it('trata identificador inválido no endereço como grupo não encontrado', async () => {
    stubApi()
    renderApp('/grupos/abc')

    expect(await screen.findByText(/Grupo não encontrado\. Ele não existe ou você não tem acesso/)).toBeInTheDocument()
  })

  it('avisa que o grupo não existe se ele sumir antes de adicionar', async () => {
    const gone = () => apiError(404, 'group_not_found', 'Grupo não encontrado.')
    let removed = false
    const { user } = await openGroup((url) =>
      isParticipants(url) && removed ? gone() : undefined,
    )
    await screen.findByText(/Ninguém no grupo ainda/)

    removed = true
    await user.type(input(), 'Ana{Enter}')

    expect(await screen.findByText(/Grupo não encontrado\. Ele não existe ou você não tem acesso/)).toBeInTheDocument()
  })
})
