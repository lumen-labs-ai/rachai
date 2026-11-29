import { useState } from 'react'

export interface NoticeMessage {
  message: string
  failed: boolean
}

export function useNotice() {
  // Objeto novo a cada vez, para o aviso receber o foco mesmo com o mesmo texto.
  const [notice, setNotice] = useState<NoticeMessage | null>(null)

  return {
    notice,
    show: (message: string) => setNotice({ message, failed: false }),
    fail: (message: string) => setNotice({ message, failed: true }),
    clear: () => setNotice(null),
  }
}
