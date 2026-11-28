import { useEffect, useState } from 'react'
import { API_URL } from './config'


type ApiStatus = 'checking' | 'ok' | 'offline'

// Tela de fundação da Sprint 0: só mostra se a API responde em /health.
export default function App() {
  const [apiStatus, setApiStatus] = useState<ApiStatus>('checking')

  useEffect(() => {
    fetch(`${API_URL}/health`)
      .then((res) => (res.ok ? setApiStatus('ok') : setApiStatus('offline')))
      .catch(() => setApiStatus('offline'))
  }, [])

  const label: Record<ApiStatus, string> = {
    checking: 'verificando…',
    ok: 'online',
    offline: 'offline',
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 text-slate-900">
      <h1 className="text-4xl font-bold">Rachaí</h1>
      <p className="text-sm text-slate-600">Fundação do projeto (Sprint 0)</p>
      <p data-testid="api-status" className="text-sm">
        API: <span className="font-semibold">{label[apiStatus]}</span>
      </p>
    </main>
  )
}
