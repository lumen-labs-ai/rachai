import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { apiError, renderApp, stubApi } from '../test/utils'

const input = () => screen.getByLabelText('Nome do novo grupo')
const button = () => screen.getByRole('button', { name: /Criar grupo|Criando/ })
const list = () => screen.findByRole('list', { name: 'Seus grupos' })

/** A tela aparece depois de a sessão ser conferida. */
async function openGroups() {
  const view = renderApp()
  await screen.findByLabelText('Nome do novo grupo')
  return view
}

describe('Tela de grupos', () => {
  it('mostra carregando e depois a lista vazia', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    stubApi((url) => (url.endsWith('/groups') ? wait.then(() => undefined) : undefined))
    await openGroups()
    expect(screen.getByText('Carregando grupos…')).toBeInTheDocument()
    release()
    expect(await screen.findByText(/Nenhum grupo ainda/)).toBeInTheDocument()
  })

  it('lista os grupos do mais novo para o mais antigo', async () => {
    const group = (id: string, name: string, day: number) => ({
      id,
      name,
      created_at: `2026-12-0${day}T14:30:00Z`,
      role: 'owner',
    })
    stubApi((url) =>
      url.endsWith('/groups')
        ? Response.json({ items: [group('b', 'Novo', 2), group('a', 'Antigo', 1)] })
        : undefined,
    )
    renderApp()

    const items = within(await list()).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Novo'),
      expect.stringContaining('Antigo'),
    ])
  })

  it('cria um grupo, mostra na lista, limpa o campo e mantém o foco', async () => {
    const api = stubApi()
    const { user } = await openGroups()
    await screen.findByText(/Nenhum grupo ainda/)

    await user.type(input(), '  Viagem   de férias {Enter}')

    expect(await within(await list()).findByText('Viagem de férias')).toBeInTheDocument()
    expect(screen.getByText('Grupo “Viagem de férias” criado.')).toBeInTheDocument()
    expect(input()).toHaveValue('')
    expect(input()).toHaveFocus()
    expect(api.posts()).toHaveLength(1)
  })

  it('mantém os grupos depois de recarregar', async () => {
    stubApi()
    const first = await openGroups()
    await first.user.type(input(), 'República{Enter}')
    await screen.findByText('Grupo “República” criado.')
    first.unmount()

    // Cliente de dados novo, como em uma página recarregada.
    renderApp()

    expect(await within(await list()).findByText('República')).toBeInTheDocument()
  })

  it('aceita dois grupos com o mesmo nome', async () => {
    const api = stubApi()
    await api.seed('/groups', 'Almoço')
    const { user } = await openGroups()
    await list()

    await user.type(input(), 'Almoço{Enter}')

    await waitFor(async () => expect(within(await list()).getAllByText('Almoço')).toHaveLength(2))
  })

  it.each([
    ['vazio', ''],
    ['só com espaços', '    '],
  ])('recusa nome %s sem chamar a API', async (_label, value) => {
    const api = stubApi()
    const { user } = await openGroups()
    await screen.findByText(/Nenhum grupo ainda/)

    if (value) await user.type(input(), value)
    await user.click(button())

    expect(screen.getByRole('alert')).toHaveTextContent('Digite o nome do grupo.')
    expect(input()).toHaveAttribute('aria-invalid', 'true')
    expect(input()).toHaveAccessibleDescription('Digite o nome do grupo.')
    expect(input()).toHaveFocus()
    expect(api.posts()).toHaveLength(0)
    expect(screen.getByText(/Nenhum grupo ainda/)).toBeInTheDocument()
  })

  it('apaga o erro quando a pessoa volta a digitar', async () => {
    stubApi()
    const { user } = await openGroups()
    await user.click(button())

    await user.type(input(), 'A')

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(input()).not.toHaveAttribute('aria-invalid')
  })

  it('recusa nome com mais de 80 caracteres sem chamar a API', async () => {
    const api = stubApi()
    const { user } = await openGroups()

    await user.click(input())
    await user.paste('a'.repeat(81))
    await user.click(button())

    expect(screen.getByRole('alert')).toHaveTextContent('O nome pode ter no máximo 80 caracteres.')
    expect(api.posts()).toHaveLength(0)
  })

  it('no texto bruto longo demais, mesmo quase só espaços, cita o limite do campo', async () => {
    const api = stubApi()
    const { user } = await openGroups()

    await user.click(input())
    await user.paste(`Ana${' '.repeat(998)}`)
    await user.click(button())

    expect(screen.getByRole('alert')).toHaveTextContent(
      /^O nome pode ter no máximo 80 caracteres\.$/,
    )
    expect(api.posts()).toHaveLength(0)
  })

  it('aceita 80 emojis, contados como 80 caracteres', async () => {
    const api = stubApi()
    const { user } = await openGroups()

    await user.click(input())
    await user.paste('🍕'.repeat(80))
    await user.click(button())

    expect(await screen.findByText(/criado\./)).toBeInTheDocument()
    expect(api.posts()).toHaveLength(1)
  })

  it.each([
    ['too_long', 'O nome pode ter no máximo 80 caracteres.'],
    ['invalid_characters', 'O nome tem caracteres não permitidos.'],
  ])('mostra junto ao campo o erro %s da API', async (code, message) => {
    stubApi((_url, init) =>
      init.method === 'POST'
        ? apiError(400, 'validation_error', 'Dados inválidos.', [{ field: 'name', code, message }])
        : undefined,
    )
    const { user } = await openGroups()

    await user.type(input(), 'Ana{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(input()).toHaveAccessibleDescription(message)
    expect(input()).toHaveAttribute('aria-invalid', 'true')
    expect(input()).toHaveValue('Ana')
  })

  it('mostra a mensagem do erro que é do corpo, sem marcar o campo', async () => {
    stubApi((_url, init) =>
      init.method === 'POST'
        ? apiError(400, 'validation_error', 'Dados inválidos.', [
            { field: 'body', code: 'invalid_json', message: 'O corpo não é um JSON válido.' },
          ])
        : undefined,
    )
    const { user } = await openGroups()

    await user.type(input(), 'Ana{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('O corpo não é um JSON válido.')
    expect(input()).not.toHaveAttribute('aria-invalid')
  })

  it.each([
    [
      'rede fora',
      () => {
        throw new TypeError('Failed to fetch')
      },
    ],
    ['resposta fora do formato', () => new Response('<h1>Erro</h1>', { status: 500 })],
  ])('com %s, mostra mensagem genérica e permite tentar de novo', async (_label, fail) => {
    let broken = true
    stubApi((_url, init) => (init.method === 'POST' && broken ? fail() : undefined))
    const { user } = await openGroups()

    await user.type(input(), 'Praia{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível falar com o servidor.',
    )
    expect(input()).toHaveValue('Praia')

    broken = false
    await user.click(button())

    expect(await screen.findByText('Grupo “Praia” criado.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('desabilita o botão durante o envio e envia uma vez só', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const api = stubApi((_url, init) =>
      init.method === 'POST' ? wait.then(() => undefined as never) : undefined,
    )
    const { user } = await openGroups()

    await user.type(input(), 'Praia{Enter}{Enter}')

    expect(await screen.findByRole('button', { name: 'Criando…' })).toBeDisabled()
    expect(input()).toHaveAttribute('readonly')
    await user.type(input(), 'x{Enter}')
    expect(input()).toHaveValue('Praia')
    expect(api.posts()).toHaveLength(1)
    release()
  })

  it('mostra erro ao carregar a lista e tenta de novo', async () => {
    let broken = true
    stubApi((url) =>
      url.endsWith('/groups') && broken
        ? apiError(500, 'internal_error', 'Falha inesperada. Tente de novo.')
        : undefined,
    )
    const { user } = await openGroups()

    expect(await screen.findByRole('alert')).toHaveTextContent('Falha inesperada. Tente de novo.')
    expect(screen.queryByText(/Nenhum grupo ainda/)).not.toBeInTheDocument()

    broken = false
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))

    expect(await screen.findByText(/Nenhum grupo ainda/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('não perde o grupo criado enquanto a primeira busca ainda está em andamento', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    let firstList = true
    stubApi((url, init) => {
      if (url.endsWith('/groups') && init.method === 'GET' && firstList) {
        firstList = false
        // Resposta atrasada e já velha: ainda sem o grupo novo.
        return wait.then(() => Response.json({ items: [] }))
      }
      return undefined
    })
    const { user } = await openGroups()

    await user.type(input(), 'Praia{Enter}')
    await screen.findByText('Grupo “Praia” criado.')
    release()

    expect(await within(await list()).findByText('Praia')).toBeInTheDocument()
  })
})
