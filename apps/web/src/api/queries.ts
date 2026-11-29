import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { QueryKey } from '@tanstack/react-query'
import { useCallback } from 'react'
import {
  addMember,
  addParticipant,
  checkHealth,
  createExpense,
  createGroup,
  deleteExpense,
  getBalances,
  listExpenses,
  listGroups,
  listMembers,
  listParticipants,
  removeMember,
  updateExpense,
} from './client'
import type { Expense, ExpenseChanges, Group, Member, NewExpense, Participant } from './types'

export const queryKeys = {
  health: ['health'] as const,
  groups: ['groups'] as const,
  /** Começo das chaves de tudo o que é de um grupo. */
  group: (groupId: string) => ['groups', groupId] as const,
  members: (groupId: string) => ['groups', groupId, 'members'] as const,
  participants: (groupId: string) => ['groups', groupId, 'participants'] as const,
  expenses: (groupId: string) => ['groups', groupId, 'expenses'] as const,
  balances: (groupId: string) => ['groups', groupId, 'balances'] as const,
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

export function useExpenses(groupId: string) {
  return useQuery({
    queryKey: queryKeys.expenses(groupId),
    queryFn: () => listExpenses(groupId),
  })
}

export function useBalances(groupId: string) {
  return useQuery({
    queryKey: queryKeys.balances(groupId),
    queryFn: () => getBalances(groupId),
  })
}

// Os saldos mudam com as despesas. Apaga os guardados, para a tela não mostrar valor velho.
function useResetBalances(groupId: string) {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.resetQueries({ queryKey: queryKeys.balances(groupId), exact: true })
  }
}

// Coloca o item criado na lista na hora e depois confere com a API.
function useCreateInList<T extends { id: string }, Input = string>(
  queryKey: QueryKey,
  create: (input: Input) => Promise<T>,
  insert: (list: T[], created: T) => T[],
  onSettled?: () => void,
) {
  const queryClient = useQueryClient()
  // `exact`: a chave dos grupos é o começo da chave dos participantes.
  const filter = { queryKey, exact: true }

  return useMutation({
    mutationFn: create,
    onSettled,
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

export function useCreateExpense(groupId: string) {
  const resetBalances = useResetBalances(groupId)
  // A API lista da despesa mais nova para a mais antiga.
  return useCreateInList<Expense, NewExpense>(
    queryKeys.expenses(groupId),
    (expense) => createExpense(groupId, expense),
    (list, created) => [created, ...list],
    resetBalances,
  )
}

// Editar e excluir: os saldos mudam mesmo quando a resposta não chega.
export function useUpdateExpense(groupId: string) {
  const resetBalances = useResetBalances(groupId)
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: ExpenseChanges }) =>
      updateExpense(groupId, id, changes),
    onSettled: resetBalances,
  })
}

export function useDeleteExpense(groupId: string) {
  const resetBalances = useResetBalances(groupId)
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      deleteExpense(groupId, id, version),
    onSettled: resetBalances,
  })
}

/** Ajustes na lista de despesas guardada. */
export function useExpenseList(groupId: string) {
  const queryClient = useQueryClient()
  const queryKey = queryKeys.expenses(groupId)
  const filter = { queryKey, exact: true }

  // Muda a lista na hora e depois confere com a API.
  async function change(update: (list: Expense[]) => Expense[]) {
    // Uma busca em andamento poderia desfazer a mudança.
    await queryClient.cancelQueries(filter)
    queryClient.setQueryData<Expense[]>(queryKey, (list) => list && update(list))
    void queryClient.invalidateQueries(filter)
  }

  return {
    replace: (changed: Expense) =>
      change((list) => list.map((item) => (item.id === changed.id ? changed : item))),
    remove: (id: string) => change((list) => list.filter((item) => item.id !== id)),
    /** Busca as despesas de novo, do zero. Devolve `null` se a lista não chegou. */
    reload: async (): Promise<Expense[] | null> => {
      // Uma busca iniciada antes poderia devolver a lista antiga.
      await queryClient.cancelQueries(filter)
      try {
        await queryClient.refetchQueries(filter, { throwOnError: true })
        return queryClient.getQueryData<Expense[]>(queryKey) ?? null
      } catch {
        return null
      }
    },
  }
}

export function useMembers(groupId: string) {
  return useQuery({
    queryKey: queryKeys.members(groupId),
    queryFn: () => listMembers(groupId),
  })
}

export function useAddMember(groupId: string) {
  // A API lista o dono primeiro e depois os membros por ordem de entrada.
  return useCreateInList<Member & { id: string }, string>(
    queryKeys.members(groupId),
    async (email) => {
      const member = await addMember(groupId, email)
      return { ...member, id: member.user_id }
    },
    (list, created) => [...list.filter((item) => item.user_id !== created.user_id), created],
  )
}

export function useRemoveMember(groupId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (userId: string) => removeMember(groupId, userId),
    // Vale mesmo que a pessoa já tenha trocado de tela.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.members(groupId) })
    },
  })
}

/** Ajustes no que está guardado sobre um grupo. */
export function useGroupCache(groupId: string) {
  const queryClient = useQueryClient()

  return {
    /** Busca de novo tudo do grupo: o acesso ou o papel podem ter mudado. */
    refresh() {
      void queryClient.invalidateQueries({ queryKey: queryKeys.groups })
    },
    removeMember(userId: string) {
      queryClient.setQueryData<Member[]>(queryKeys.members(groupId), (list) =>
        list?.filter((item) => item.user_id !== userId),
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.members(groupId) })
    },
  }
}

/**
 * A conta perdeu um grupo: tira da lista e apaga o que estava guardado dele. Só com a tela
 * do grupo já fechada: aberta, ela o buscaria de novo, sem parar.
 */
export function useForgetGroup() {
  const queryClient = useQueryClient()

  return useCallback(
    (groupId: string) => {
      queryClient.removeQueries({ queryKey: queryKeys.group(groupId) })
      queryClient.setQueryData<Group[]>(queryKeys.groups, (list) =>
        list?.filter((item) => item.id !== groupId),
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.groups, exact: true })
    },
    [queryClient],
  )
}
