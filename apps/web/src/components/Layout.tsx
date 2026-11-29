import { useEffect, useRef } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { useHealth } from '../api/queries'
import { AccountBar } from './AccountBar'
import { styles } from './styles'

function ApiStatus() {
  const { isSuccess, isError } = useHealth()
  const label = isError ? 'offline' : isSuccess ? 'online' : 'verificando…'

  return (
    <p data-testid="api-status" className="text-sm text-slate-600">
      API: <span className="font-semibold">{label}</span>
    </p>
  )
}

export function Layout() {
  const { pathname } = useLocation()
  const mainRef = useRef<HTMLElement>(null)
  const previousPath = useRef(pathname)

  // Ao trocar de tela, leva o foco (teclado e leitor de tela) para o conteúdo novo.
  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    document.documentElement.scrollTop = 0
    mainRef.current?.focus({ preventScroll: true })
  }, [pathname])

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-2">
          <Link
            to="/"
            className={`inline-flex min-h-11 shrink-0 items-center rounded text-2xl font-bold text-emerald-800 ${styles.focusRing}`}
          >
            Rachaí
          </Link>
          <AccountBar />
        </div>
      </header>
      {import.meta.env.MODE === 'mock' && (
        <p className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">
          Modo de demonstração: dados simulados, salvos só neste navegador.
        </p>
      )}
      <main
        ref={mainRef}
        tabIndex={-1}
        className="mx-auto w-full max-w-xl flex-1 px-4 py-6 outline-none"
      >
        <Outlet />
      </main>
      <footer className="mx-auto w-full max-w-xl px-4 py-4">
        <ApiStatus />
      </footer>
    </div>
  )
}
