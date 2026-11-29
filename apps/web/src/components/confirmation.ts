// Uma confirmação por vez em todo o grupo: abrir outra fecha a anterior, e enquanto a aberta
// envia ou confere o resultado, nenhuma outra abre.
import { createContext, useContext, useEffect } from 'react'
import type { Dispatch, SetStateAction } from 'react'

export interface ConfirmationState {
  current: string | null
  busy: boolean
  setCurrent: Dispatch<SetStateAction<string | null>>
  setBusy: (busy: boolean) => void
}

export const ConfirmationContext = createContext<ConfirmationState | null>(null)

export function useConfirmations() {
  const state = useContext(ConfirmationContext)
  if (!state) throw new Error('Falta o ConfirmationProvider.')
  const { current, busy, setCurrent, setBusy } = state

  return {
    current,
    busy,
    setBusy,
    open(id: string) {
      setCurrent((open) => (busy && open !== id ? open : id))
    },
    close(id: string) {
      setCurrent((open) => (open === id ? null : open))
    },
  }
}

/** Avisa que a confirmação aberta está ocupada. Quem sai da tela deixa de estar. */
export function useBusyConfirmation(busy: boolean) {
  const setBusy = useContext(ConfirmationContext)?.setBusy

  useEffect(() => {
    setBusy?.(busy)
    return () => setBusy?.(false)
  }, [busy, setBusy])
}
