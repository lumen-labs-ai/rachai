import { useState } from 'react'

/**
 * Depois de um envio sem resposta clara (ou recusado por dados velhos), só libera outro envio
 * com os dados recarregados.
 */
export function useReloadGate() {
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')
  const [retry, setRetry] = useState<(() => void) | null>(null)

  async function run<T>(reload: () => Promise<T | null>, then: (data: T) => void) {
    setState('loading')
    const data = await reload()
    if (data === null) {
      setRetry(() => () => void run(reload, then))
      setState('failed')
      return
    }
    setState('idle')
    then(data)
  }

  return { state, run, retry: () => retry?.() }
}
