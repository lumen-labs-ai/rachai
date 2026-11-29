import { useRef, useState } from 'react'
import { ApiError, mayHaveBeenSaved } from '../api/errors'
import { useExpenseList } from '../api/queries'
import type { Expense } from '../api/types'

/** Por que a despesa precisa ser buscada de novo antes de outro envio. */
export type Reason = 'changed' | 'unknown'

interface Options {
  /** `version` e `id` que a tela mostrou. */
  base: Expense
  /** A API aceitou a mudança. */
  onDone: (result: unknown) => void | Promise<void>
  /** A despesa não existe mais. `reason` diz o que levou a descobrir. */
  onGone: (reason: Reason | 'not_found') => void
  /** A lista foi recarregada: `current` é a despesa como está agora. */
  onReloaded: (reason: Reason, current: Expense) => void
  /** Recusa que a pessoa pode corrigir. */
  onRejected: (error: unknown) => void
}

/**
 * Envio de uma edição ou exclusão, com as saídas do contrato: `409` e falta de resposta
 * recarregam a despesa antes de liberar outro envio, e nada é reenviado sozinho.
 */
export function useExpenseChange(groupId: string, options: Options) {
  const expenseList = useExpenseList(groupId)
  const [sending, setSending] = useState(false)
  const [recheck, setRecheck] = useState<{ reason: Reason; failed: boolean } | null>(null)
  // O estado só muda na renderização seguinte; a referência barra o envio duplo.
  const locked = useRef(false)

  async function reload(reason: Reason) {
    locked.current = true
    setRecheck({ reason, failed: false })
    const list = await expenseList.reload()
    if (!list) {
      setRecheck({ reason, failed: true })
      return
    }
    locked.current = false
    setRecheck(null)
    const current = list.find((item) => item.id === options.base.id)
    if (current) options.onReloaded(reason, current)
    else options.onGone(reason)
  }

  async function send(request: () => Promise<unknown>) {
    if (locked.current) return
    locked.current = true
    setSending(true)
    try {
      const result = await request()
      locked.current = false
      await options.onDone(result)
    } catch (error) {
      locked.current = false
      const code = error instanceof ApiError ? error.code : null
      if (code === 'expense_not_found') {
        options.onGone('not_found')
        await expenseList.remove(options.base.id)
      } else if (code === 'expense_changed') {
        await reload('changed')
      } else if (mayHaveBeenSaved(error)) {
        await reload('unknown')
      } else {
        options.onRejected(error)
      }
    } finally {
      setSending(false)
    }
  }

  return {
    send,
    sending: sending && !recheck,
    /** Despesa sendo recarregada, ou que não carregou (`failed`). */
    recheck,
    /** Enviando ou recarregando: nenhum botão responde. */
    busy: sending || (recheck !== null && !recheck.failed),
    /** Não pode enviar: está ocupado ou a lista não carregou. */
    blocked: sending || recheck !== null,
    retry: () => {
      if (recheck) void reload(recheck.reason)
    },
  }
}
