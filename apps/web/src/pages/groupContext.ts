import { useOutletContext } from 'react-router'

export interface GroupContext {
  groupId: string
}

/** Dados do grupo para as seções mostradas dentro da página dele. */
export function useGroupContext() {
  return useOutletContext<GroupContext>()
}
