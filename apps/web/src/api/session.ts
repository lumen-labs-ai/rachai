// Sessão da conta. O cookie é do navegador (`HttpOnly`): a tela nunca vê o token, e nada de
// senha ou token vai para o armazenamento local.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { getMe, login, logout, register } from './client'
import { hasCode } from './errors'
import type { Credentials, User } from './types'

export interface Session {
  /** `null`: sem sessão. */
  user: User | null
  /** A pessoa escolheu "Sair": o próximo login não volta para a tela em que ela estava. */
  loggedOut?: boolean
}

export const sessionKey = ['session'] as const

const isAccountData = (query: { queryKey: readonly unknown[] }) =>
  query.queryKey[0] !== sessionKey[0] && query.queryKey[0] !== 'health'

/** Apaga o que está guardado de uma conta, para outra não ver. */
function removeAccountData(queryClient: QueryClient) {
  queryClient.removeQueries({ predicate: isAccountData })
}

async function replaceSession(queryClient: QueryClient, session: Session) {
  // Respostas ainda a caminho são da sessão anterior.
  await queryClient.cancelQueries()
  removeAccountData(queryClient)
  queryClient.setQueryData<Session>(sessionKey, session)
}

/** A API disse que a sessão não vale mais. */
export function expireSession(queryClient: QueryClient) {
  if (queryClient.getQueryData<Session>(sessionKey)?.user) {
    void replaceSession(queryClient, { user: null })
  }
}

export function useSession() {
  const queryClient = useQueryClient()

  return useQuery({
    queryKey: sessionKey,
    queryFn: async (): Promise<Session> => {
      let user: User | null = null
      try {
        user = await getMe()
      } catch (error) {
        if (!hasCode(error, 'not_authenticated')) throw error
      }
      const previous = queryClient.getQueryData<Session>(sessionKey)
      // Outra aba entrou com outra conta, ou a sessão acabou.
      if (previous?.user && previous.user.id !== user?.id) removeAccountData(queryClient)
      return user ? { user } : { user: null, loggedOut: previous?.loggedOut }
    },
    // Confere de novo ao voltar para a aba, e não a cada troca de tela.
    staleTime: 60_000,
    refetchOnWindowFocus: 'always',
  })
}

function useEnter(enter: (credentials: Credentials) => Promise<User>) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: enter,
    // A senha não fica guardada na memória depois do envio.
    gcTime: 0,
    onSuccess: (user) => replaceSession(queryClient, { user }),
  })
}

export const useLogin = () => useEnter(login)
export const useRegister = () => useEnter(register)

export function useLogout() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: logout,
    onSuccess: () => replaceSession(queryClient, { user: null, loggedOut: true }),
  })
}
