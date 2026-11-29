import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { API_URL } from '../config'
import { signInMock } from '../api/mockAccounts'
import { apiError, memoryStorage, renderApp, stubApi } from '../test/utils'

const PASSWORD = 'frase ficticia para exemplo'
const email = () => screen.getByLabelText('E-mail')
const password = () => screen.getByLabelText('Senha', { selector: 'input' })
const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const submit = (name: 'Entrar' | 'Criar conta') => screen.getByRole('button', { name })

const lost = () => {
  throw new TypeError('Failed to fetch')
}

/** Sem sessão, com a conta ana@exemplo.com já cadastrada. */
async function signedOut(intercept?: Parameters<typeof stubApi>[0], path = '/') {
  const storage = memoryStorage()
  const api = stubApi(intercept, storage)
  signInMock(storage, 'ana@exemplo.com', PASSWORD)
  await api.api('http://localhost:8000/auth/logout', { method: 'POST' })
  const view = renderApp(path)
  return { api, storage, ...view }
}

type User = ReturnType<typeof renderApp>['user']

async function fill(user: User, address: string, secret: string) {
  if (address) {
    await user.clear(email())
    await user.type(email(), address)
  }
  if (secret) {
    await user.clear(password())
    await user.click(password())
    await user.paste(secret)
  }
}

async function enter(user: User, address = 'ana@exemplo.com', secret = PASSWORD) {
  await fill(user, address, secret)
  await user.click(submit('Entrar'))
}

describe('Sem sessão', () => {
  it.each(['/', '/grupos/3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10', '/grupos/x/despesas'])(
    '%s leva para entrar',
    async (path) => {
      const { api } = await signedOut(undefined, path)

      expect(await heading('Entrar')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Sair' })).not.toBeInTheDocument()
      // Nada do grupo é pedido sem sessão.
      expect(api.fetchMock.mock.calls.filter(([url]) => url.includes('/groups'))).toHaveLength(0)
    },
  )

  it('volta para a tela pedida depois de entrar', async () => {
    const storage = memoryStorage()
    const api = stubApi(undefined, storage)
    signInMock(storage, 'ana@exemplo.com', PASSWORD)
    const group = await api.seed('/groups', 'Churrasco')
    await api.api('http://localhost:8000/auth/logout', { method: 'POST' })
    const { user } = renderApp(`/grupos/${group.id}/saldos`)
    await heading('Entrar')

    await enter(user)

    expect(await heading('Churrasco')).toBeInTheDocument()
    expect(document.title).toBe('Saldos · Churrasco · Rachaí')
  })

  it('mantém o destino de quem vai criar a conta antes', async () => {
    const { user } = await signedOut(undefined, '/grupos/3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10')
    await user.click(await screen.findByRole('link', { name: 'Criar uma conta' }))

    await fill(user, 'bia@exemplo.com', PASSWORD)
    await user.click(submit('Criar conta'))

    // A conta nova não tem acesso ao grupo pedido.
    expect(await screen.findByText(/Grupo não encontrado/)).toBeInTheDocument()
    expect(await heading('Grupos')).toBeInTheDocument()
  })

  it('falha ao conferir a sessão não manda entrar: permite tentar de novo', async () => {
    let offline = true
    const storage = memoryStorage()
    signInMock(storage)
    stubApi((url) => (offline && url.endsWith('/auth/me') ? lost() : undefined), storage)
    const { user } = renderApp()

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível falar')
    expect(screen.queryByRole('heading', { name: 'Entrar' })).not.toBeInTheDocument()

    offline = false
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))

    expect(await heading('Grupos')).toBeInTheDocument()
  })
})

describe('Entrar', () => {
  it('vai para a lista de grupos, mostra a conta e continua ao recarregar', async () => {
    const { user, unmount } = await signedOut()
    await heading('Entrar')

    await enter(user, '  Ana@Exemplo.com ')

    expect(await heading('Grupos')).toBeInTheDocument()
    expect(screen.getByText('ana@exemplo.com')).toBeInTheDocument()
    unmount()
    renderApp()
    expect(await heading('Grupos')).toBeInTheDocument()
  })

  it('usa campos que o gerenciador de senhas entende e deixa colar', async () => {
    const { user } = await signedOut()
    await heading('Entrar')

    expect(email()).toHaveAttribute('type', 'email')
    expect(email()).toHaveAttribute('autocomplete', 'email')
    expect(password()).toHaveAttribute('autocomplete', 'current-password')
    expect(password()).toHaveAttribute('type', 'password')

    await user.click(screen.getByRole('button', { name: 'Mostrar senha' }))
    expect(password()).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Mostrar senha' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it.each([
    ['senha errada', 'ana@exemplo.com', 'outra frase ficticia qualquer'],
    ['e-mail sem conta', 'ninguem@exemplo.com', PASSWORD],
    ['e-mail fora do formato e senha curta', 'ana', 'curta'],
    ['senha acima do máximo', 'ana@exemplo.com', 'a'.repeat(129)],
  ])('com %s, mostra a mesma mensagem genérica', async (_label, address, secret) => {
    const { user } = await signedOut()
    await heading('Entrar')

    await enter(user, address, secret)

    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos.')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(email()).not.toHaveAttribute('aria-invalid')
    expect(password()).toHaveFocus()
    expect(submit('Entrar')).toBeEnabled()
  })

  it('pede os dois campos sem chamar a API', async () => {
    const { user, api } = await signedOut()
    await heading('Entrar')

    await user.click(submit('Entrar'))

    expect(screen.getAllByRole('alert').map((item) => item.textContent)).toEqual([
      'Digite o e-mail.',
      'Digite a senha.',
    ])
    expect(email()).toHaveFocus()
    expect(api.posts()).toHaveLength(0)
  })

  it('com 429, mostra que houve muitas tentativas', async () => {
    const { user } = await signedOut()
    await heading('Entrar')
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await enter(user, 'ana@exemplo.com', 'frase errada de proposito')
      await screen.findByText('E-mail ou senha incorretos.')
    }

    // Nem a senha certa passa.
    await enter(user)

    expect(
      await screen.findByText('Muitas tentativas. Tente de novo em alguns minutos.'),
    ).toBeInTheDocument()
  })

  it('trava o botão durante o envio e envia uma vez só', async () => {
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    const { user, api } = await signedOut((url) =>
      url.endsWith('/auth/login') ? wait.then(() => undefined) : undefined,
    )
    await heading('Entrar')

    await fill(user, 'ana@exemplo.com', PASSWORD)
    await user.type(password(), '{Enter}{Enter}')

    expect(await screen.findByRole('button', { name: 'Entrando…' })).toBeDisabled()
    expect(password()).toHaveAttribute('readonly')
    expect(api.posts()).toHaveLength(1)
    release()
    expect(await heading('Grupos')).toBeInTheDocument()
  })

  it('não grava senha nem token no armazenamento do navegador', async () => {
    const local = vi.spyOn(Storage.prototype, 'setItem')
    const { user } = await signedOut()
    await heading('Entrar')

    await enter(user)
    await heading('Grupos')

    expect(local).not.toHaveBeenCalled()
    local.mockRestore()
  })
})

describe('Criar conta', () => {
  async function openRegister(intercept?: Parameters<typeof stubApi>[0]) {
    const view = await signedOut(intercept, '/cadastrar')
    await heading('Criar conta')
    return view
  }

  it('cria a conta e já entra', async () => {
    const { user } = await openRegister()
    expect(password()).toHaveAttribute('autocomplete', 'new-password')
    expect(password()).toHaveAccessibleDescription(/De 5 a 128 caracteres/)

    await fill(user, 'Bia@Exemplo.com', PASSWORD)
    await user.click(submit('Criar conta'))

    expect(await heading('Grupos')).toBeInTheDocument()
    expect(screen.getByText('bia@exemplo.com')).toBeInTheDocument()
  })

  it.each([
    ['4 caracteres', 'a'.repeat(4), 'A senha precisa ter pelo menos 5 caracteres.'],
    ['4 emojis', '🔑'.repeat(4), 'A senha precisa ter pelo menos 5 caracteres.'],
    ['129 caracteres', 'a'.repeat(129), 'A senha pode ter no máximo 128 caracteres.'],
    ['só espaços', ' '.repeat(20), 'Digite a senha.'],
  ])('recusa no campo a senha com %s, sem enviar', async (_label, secret, message) => {
    const { user, api } = await openRegister()

    await fill(user, 'bia@exemplo.com', secret)
    await user.click(submit('Criar conta'))

    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(password()).toHaveAttribute('aria-invalid', 'true')
    expect(password()).toHaveFocus()
    expect(api.posts()).toHaveLength(0)
  })

  it.each([
    ['5 caracteres', 'a'.repeat(5)],
    ['só números', '12345'],
    ['128 caracteres', 'a'.repeat(128)],
    ['5 emojis', '🔑'.repeat(5)],
    ['espaços nas pontas', '  frase com espacos  '],
  ])('aceita a senha com %s e a envia sem mudar', async (_label, secret) => {
    const { user, api } = await openRegister()

    await fill(user, 'bia@exemplo.com', secret)
    await user.click(submit('Criar conta'))

    expect(await heading('Grupos')).toBeInTheDocument()
    expect(JSON.parse(api.posts()[0][1]!.body as string).password).toBe(secret)
  })

  it.each(['bia', 'bia@exemplo', 'joão@exemplo.com'])('recusa o e-mail "%s"', async (address) => {
    const { user, api } = await openRegister()

    await fill(user, address, PASSWORD)
    await user.click(submit('Criar conta'))

    expect(screen.getByRole('alert')).toHaveTextContent('Digite um e-mail válido')
    expect(email()).toHaveFocus()
    expect(api.posts()).toHaveLength(0)
  })

  it('mostra no campo que o e-mail já tem conta', async () => {
    const { user } = await openRegister()

    await fill(user, 'ana@exemplo.com', PASSWORD)
    await user.click(submit('Criar conta'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Já existe uma conta com este e-mail.',
    )
    expect(email()).toHaveAccessibleDescription('Já existe uma conta com este e-mail.')
    expect(email()).toHaveFocus()
  })

  it.each([
    ['email', 'invalid_format', 'Digite um e-mail válido, como nome@exemplo.com.'],
    ['password', 'too_short', 'A senha precisa ter pelo menos 5 caracteres.'],
    ['password', 'too_long', 'A senha pode ter no máximo 128 caracteres.'],
    ['password', 'invalid_characters', 'A senha tem caracteres não permitidos.'],
    ['password', 'codigo_novo', 'Mensagem da API.'],
  ])('mostra o erro da API no campo %s (%s) com o texto da tela', async (field, code, shown) => {
    const { user } = await openRegister((url) =>
      url.endsWith('/auth/register')
        ? apiError(400, 'validation_error', 'Dados inválidos.', [
            { field, code, message: 'Mensagem da API.' },
          ])
        : undefined,
    )

    await fill(user, 'bia@exemplo.com', PASSWORD)
    await user.click(submit('Criar conta'))

    expect(await screen.findByRole('alert')).toHaveTextContent(shown)
    expect(field === 'email' ? email() : password()).toHaveAttribute('aria-invalid', 'true')
  })

  it.each([
    [
      '429',
      () => apiError(429, 'too_many_attempts', 'Aguarde.'),
      'Muitas tentativas. Tente de novo em alguns minutos.',
    ],
    [
      'origem recusada',
      () => apiError(403, 'origin_not_allowed', 'Origem.'),
      'A API não aceitou o endereço usado para abrir o Rachaí.',
    ],
    ['sem resposta', lost, 'Não foi possível falar com o servidor.'],
    [
      'código desconhecido',
      () => apiError(400, 'outro_codigo', 'Mensagem nova da API.'),
      'Mensagem nova da API.',
    ],
  ])('mostra a falha (%s) e permite tentar de novo', async (_label, answer, shown) => {
    const { user } = await openRegister((url) =>
      url.endsWith('/auth/register') ? answer() : undefined,
    )

    await fill(user, 'bia@exemplo.com', PASSWORD)
    await user.click(submit('Criar conta'))

    expect(await screen.findByRole('alert')).toHaveTextContent(shown)
    expect(submit('Criar conta')).toBeEnabled()
    expect(email()).toHaveValue('bia@exemplo.com')
  })

  it('volta para a tela de entrar', async () => {
    const { user } = await openRegister()
    await user.click(screen.getByRole('link', { name: 'Já tenho conta: entrar' }))
    expect(await heading('Entrar')).toBeInTheDocument()
  })
})

describe('Sair e fim da sessão', () => {
  it('encerra a sessão, volta para entrar e continua fora ao recarregar', async () => {
    const api = stubApi()
    const { user, unmount } = renderApp()

    await user.click(await screen.findByRole('button', { name: 'Sair' }))

    expect(await heading('Entrar')).toBeInTheDocument()
    expect(api.posts().map(([url]) => url)).toEqual([`${API_URL}/auth/logout`])
    unmount()
    renderApp()
    expect(await heading('Entrar')).toBeInTheDocument()
  })

  it('depois de sair, outra conta não vê os grupos nem volta à tela da anterior', async () => {
    const storage = memoryStorage()
    const api = stubApi(undefined, storage)
    signInMock(storage, 'bia@exemplo.com', PASSWORD)
    signInMock(storage, 'ana@exemplo.com', PASSWORD)
    const group = await api.seed('/groups', 'Segredo da Ana')
    // A lista da conta nova demora: nada da anterior pode aparecer enquanto isso.
    let hold = false
    api.fetchMock.mockImplementation(async (url, init = {}) => {
      if (hold && url.endsWith('/groups')) return new Promise<Response>(() => {})
      return api.api(url, init)
    })
    const { user } = renderApp(`/grupos/${group.id}`)
    await heading('Segredo da Ana')

    await user.click(screen.getByRole('button', { name: 'Sair' }))
    await heading('Entrar')
    hold = true
    await enter(user, 'bia@exemplo.com')

    expect(await heading('Grupos')).toBeInTheDocument()
    expect(screen.getByText('Carregando grupos…')).toBeInTheDocument()
    expect(screen.queryByText('Segredo da Ana')).not.toBeInTheDocument()
  })

  it('se a saída falhar, avisa e continua na conta', async () => {
    stubApi((url) => (url.endsWith('/auth/logout') ? lost() : undefined))
    const { user } = renderApp()

    await user.click(await screen.findByRole('button', { name: 'Sair' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível sair.')
    expect(screen.getByRole('heading', { level: 1, name: 'Grupos' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sair' })).toBeEnabled()
  })

  it.each([
    ['em uma busca', async (user: User) => user.click(screen.getByRole('link', { name: 'Saldos' }))],
    [
      'em um envio',
      async (user: User) => {
        await user.type(screen.getByLabelText('Nome do participante'), 'Ana{Enter}')
      },
    ],
  ])('sessão vencida %s: leva para entrar e depois volta à tela', async (_label, act) => {
    let expired = false
    const storage = memoryStorage()
    const api = stubApi(
      (url) =>
        expired && !url.endsWith('/health') && !url.endsWith('/auth/login')
          ? apiError(401, 'not_authenticated', 'Entre na sua conta para continuar.')
          : undefined,
      storage,
    )
    signInMock(storage, 'ana@exemplo.com', PASSWORD)
    const group = await api.seed('/groups', 'Churrasco')
    const { user } = renderApp(`/grupos/${group.id}`)
    await screen.findByLabelText('Nome do participante')
    await screen.findByText(/Ninguém no grupo ainda/)

    expired = true
    await act(user)

    expect(await heading('Entrar')).toBeInTheDocument()
    expired = false
    await enter(user)
    expect(await heading('Churrasco')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Carregando…')).not.toBeInTheDocument())
  })
})
