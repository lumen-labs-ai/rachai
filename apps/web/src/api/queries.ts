import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { QueryKey } from '@tanstack/react-query'
import { addParticipant, checkHealth, createGroup, listGroups, listParticipants } from './client'
import type { Group, Participant } from './types'

export const queryKeys = {
  health: ['health'] as const,
  groups: ['groups'] as const,
  participants: (groupId: string) => ['groups', groupId, 'participants'] as const,
}

export function useHealth() {
  return useQuery({ queryKey: queryKeys.health, queryFn: checkHealth, retry: false })
}

export function useGroups() {
  return useQuery({ queryKey: queryKeys.groups, queryFn: listGroups })
}

export function useParticipants(groupId: string) {
  return useQuery({
    queryKey: queryKeys.participants(groupId),
    queryFn: () => listParticipants(groupId),
  })
}

// Coloca o item criado na lista na hora e depois confere com a API.
function useCreateInList<T extends { id: string }>(
  queryKey: QueryKey,
  create: (name: string) => Promise<T>,
  insert: (list: T[], created: T) => T[],
) {
  const queryClient = useQueryClient()
  // `exact`: a chave dos grupos é o começo da chave dos participantes.
  const filter = { queryKey, exact: true }

  return useMutation({
    mutationFn: create,
    onSuccess: async (created) => {
      // Uma busca em andamento poderia devolver a lista sem o item novo.
      await queryClient.cancelQueries(filter)
      queryClient.setQueryData<T[]>(queryKey, (list) =>
        list
          ? insert(
              list.filter((item) => item.id !== created.id),
              created,
            )
          : list,
      )
      void queryClient.invalidateQueries(filter)
    },
    // Mesmo com erro a lista pode ter mudado: sem resposta, o item pode ter sido salvo.
    onError: () => {
      void queryClient.invalidateQueries(filter)
    },
  })
}

export function useCreateGroup() {
  // A API lista do grupo mais novo para o mais antigo.
  return useCreateInList<Group>(queryKeys.groups, createGroup, (list, created) => [
    created,
    ...list,
  ])
}

export function useAddParticipant(groupId: string) {
  // A API lista os participantes na ordem em que foram adicionados.
  return useCreateInList<Participant>(
    queryKeys.participants(groupId),
    (name) => addParticipant(groupId, name),
    (list, created) => [...list, created],
  )
}
