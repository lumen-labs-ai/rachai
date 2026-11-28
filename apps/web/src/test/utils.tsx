import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import App from '../App'
import { createMockApi } from '../api/mock'
import { createQueryClient } from '../api/queryClient'

export function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

type Handler = (url: string, init: RequestInit) => Response | Promise<Response> | undefined

/**
 * Instala a API simulada como `fetch`. `intercept` responde no lugar dela quando
 * devolve algo, para simular falhas e esperas.
 */
export function stubApi(intercept?: Handler, storage = memoryStorage()) {
  const api = createMockApi(storage)
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    return (await intercept?.(url, init)) ?? api(url, init)
  })
  vi.stubGlobal('fetch', fetchMock)

  /** Cria dados direto na API simulada, sem contar como chamada da tela. */
  async function seed<T = { id: string }>(path: string, name: string): Promise<T> {
    const response = await api(`http://localhost:8000${path}`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    })
    return response.json() as Promise<T>
  }

  const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')

  return { fetchMock, seed, posts, storage }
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
