import type { ReactNode } from 'react'

/** Aviso que pede atenção antes de continuar, com ações opcionais. */
export function Warning({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border border-amber-700 bg-amber-50 p-3">
      <p role="alert" className="text-sm font-medium text-amber-900">
        {message}
      </p>
      {children}
    </div>
  )
}
