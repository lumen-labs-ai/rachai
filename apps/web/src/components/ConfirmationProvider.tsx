import { useState } from 'react'
import type { ReactNode } from 'react'
import { ConfirmationContext } from './confirmation'

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <ConfirmationContext value={{ current, busy, setCurrent, setBusy }}>
      {children}
    </ConfirmationContext>
  )
}
