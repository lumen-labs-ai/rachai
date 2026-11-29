import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import App from '../App'
import { createMockApi } from '../api/mock'
import { signInMock } from '../api/mockAccounts'
import { createQueryClient } from '../api/queryClient'

export function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

/** Armazenamento da API simulada já com uma conta (ana@exemplo.com) na sessão. */
export function signedInStorage() {
  const storage = memoryStorage()
  signInMock(storage)
  return storage
}

type Handler = (
  url: string,
  init: RequestInit,
) => Response | undefined | Promise<Response | undefined>

/**
 * Instala a API simulada como `fetch`. `intercept` responde no lugar dela quando
 * devolve algo, para simular falhas e esperas. Para começar sem sessão, passe
 * `memoryStorage()`.
 */
export function stubApi(intercept?: Handler, storage = signedInStorage()) {
  const api = createMockApi(storage)
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    return (await intercept?.(url, init)) ?? api(url, init)
  })
  vi.stubGlobal('fetch', fetchMock)

  /** Cria dados direto na API simulada, sem contar como chamada da tela. */
  async function post<T = { id: string }>(path: string, body: object): Promise<T> {
    const response = await api(`http://localhost:8000${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
    return response.json() as Promise<T>
  }
  const seed = <T = { id: string },>(path: string, name: string) => post<T>(path, { name })

  const sentBy = (method: string) =>
    fetchMock.mock.calls.filter(([, init]) => init?.method === method)
  const posts = () => sentBy('POST')

  return { api, fetchMock, post, seed, posts, sentBy, storage }
}

export function apiError(status: number, code: string, message: string, fields: object[] = []) {
  return new Response(JSON.stringify({ error: { code, message, fields } }), { status })
}

export function renderApp(path = '/') {
  const user = userEvent.setup()
  const view = render(
    <QueryClientProvider client={createQueryClient({ retry: false })}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { user, ...view }
}
