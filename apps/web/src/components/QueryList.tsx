import type { ReactNode } from 'react'
import { QueryState } from './QueryState'
import type { StateQuery } from './QueryState'
import { styles } from './styles'

interface QueryListProps<T> {
  query: StateQuery<T[]>
  loadingMessage: string
  emptyMessage: string
  children: (items: T[]) => ReactNode
}

/** Mostra uma lista da API com os estados de carregando, erro e lista vazia. */
export function QueryList<T>({ query, loadingMessage, emptyMessage, children }: QueryListProps<T>) {
  return (
    <QueryState query={query} loadingMessage={loadingMessage}>
      {(items) =>
        items.length === 0 ? (
          <p className={styles.empty}>{emptyMessage}</p>
        ) : (
          children(items)
        )
      }
    </QueryState>
  )
}
