import type { ReactNode } from 'react'
import { errorMessage } from '../api/errors'
import { styles } from './styles'

export interface StateQuery<T> {
  data: T | undefined
  error: unknown
  isFetching: boolean
  refetch: () => unknown
}

interface QueryStateProps<T> {
  query: StateQuery<T>
  loadingMessage: string
  children: (data: T) => ReactNode
}

/** Mostra dados da API com os estados de carregando e de erro. */
export function QueryState<T>({ query, loadingMessage, children }: QueryStateProps<T>) {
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
      {data === undefined
        ? error == null && (
            <p role="status" className="text-slate-600">
              {loadingMessage}
            </p>
          )
        : children(data)}
    </div>
  )
}
