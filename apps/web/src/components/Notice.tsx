import { useEffect, useRef } from 'react'
import type { NoticeMessage } from './useNotice'

/** Aviso que continua na tela depois que o painel ou o item some. Recebe o foco. */
export function Notice({ notice }: { notice: NoticeMessage | null }) {
  const ref = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (notice) ref.current?.focus()
  }, [notice])

  const colors = notice?.failed
    ? 'border-red-700 bg-red-50 text-red-800'
    : 'border-emerald-700 bg-emerald-50 text-emerald-900'

  return (
    <p
      ref={ref}
      role={notice?.failed ? 'alert' : 'status'}
      tabIndex={-1}
      className={
        notice ? `rounded-lg border p-3 text-sm font-medium wrap-anywhere ${colors}` : 'sr-only'
      }
    >
      {notice?.message}
    </p>
  )
}
