import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './errors'

/** Tenta de novo uma vez, só em falha passageira (sem resposta ou erro do servidor). */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  const transient = !(error instanceof ApiError) || error.status === null || error.status >= 500
  return transient && failureCount < 1
}

export function createQueryClient({ retry = true } = {}) {
  return new QueryClient({
    defaultOptions: {
      // 'always': sem rede, mostra o erro em vez de deixar a tela esperando.
      queries: { retry: retry ? shouldRetry : false, networkMode: 'always' },
      mutations: { networkMode: 'always' },
    },
  })
}
