import type { ReactNode } from 'react'
import { errorMessage } from '../api/errors'
import { styles } from './styles'

interface QueryListProps<T> {
  query: {
    data: T[] | undefined
    error: unknown
    isFetching: boolean
    refetch: () => unknown
  }
  loadingMessage: string
  emptyMessage: string
  children: (items: T[]) => ReactNode
}

/** Mostra uma lista da API com os estados de carregando, erro e lista vazia. */
export function QueryList<T>({ query, loadingMessage, emptyMessage, children }: QueryListProps<T>) {
  const { data, error, isFetching, refetch } = query

  return (
    <div className="flex flex-col gap-3">
      {error != null && (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-red-700 bg-red-50 p-3">
          <p role="alert" className="text-sm font-medium text-red-800">
            {errorMessage(error)}
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            className={styles.secondaryButton}
          >
            {isFetching ? 'Tentando…' : 'Tentar de novo'}
          </button>
        </div>
      )}
      {data === undefined ? (
        error == null && (
          <p role="status" className="text-slate-600">
            {loadingMessage}
          </p>
        )
      ) : data.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-400 p-4 text-slate-600">
          {emptyMessage}
        </p>
      ) : (
        children(data)
      )}
    </div>
  )
}
