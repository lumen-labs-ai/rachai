import type { ReactNode } from 'react'
import { API_URL } from '../config'
import { useDocumentTitle } from '../lib/useDocumentTitle'

// O cookie da sessão só vai para o mesmo nome de máquina da tela.
function HostWarning() {
  const apiHost = new URL(API_URL, window.location.href).hostname
  const { hostname, port } = window.location
  // No modo de demonstração não há cookie nem rede.
  if (apiHost === hostname || import.meta.env.MODE === 'mock') return null

  return (
    <p role="alert" className="rounded-lg border border-amber-700 bg-amber-50 p-3 text-sm text-amber-900">
      O login não vai se manter: a tela foi aberta em <strong>{hostname}</strong> e a API está
      em <strong>{apiHost}</strong>. Abra o Rachaí em{' '}
      <a className="font-semibold underline" href={`http://${apiHost}${port && `:${port}`}/`}>
        {apiHost}
      </a>
      .
    </p>
  )
}

/** Moldura das telas de entrar e de criar conta. */
export function AccountPage({ title, children }: { title: string; children: ReactNode }) {
  useDocumentTitle(title)

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-bold">{title}</h1>
      <HostWarning />
      {children}
      <p className="text-sm text-slate-600">
        Ambiente local de teste: use só contas fictícias e uma senha que você não usa em outro
        lugar. Não há recuperação de senha.
      </p>
    </div>
  )
}
