import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { ApiError, hasCode } from './errors'
import { expireSession } from './session'

/** Tenta de novo uma vez, só em falha passageira (sem resposta ou erro do servidor). */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  const transient = !(error instanceof ApiError) || error.status === null || error.status >= 500
  return transient && failureCount < 1
}

export function createQueryClient({ retry = true } = {}) {
  // Em qualquer chamada, `401 not_authenticated` leva para a tela de entrar.
  const onError = (error: unknown) => {
    if (hasCode(error, 'not_authenticated')) expireSession(queryClient)
  }
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      // 'always': sem rede, mostra o erro em vez de deixar a tela esperando.
      queries: { retry: retry ? shouldRetry : false, networkMode: 'always' },
      mutations: { networkMode: 'always' },
    },
  })
  return queryClient
}
