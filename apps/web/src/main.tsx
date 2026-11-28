import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { createQueryClient } from './api/queryClient'
import './index.css'
import App from './App.tsx'

async function start() {
  // Só em `npm run dev:mock`. No build normal este trecho é removido.
  if (import.meta.env.MODE === 'mock') {
    const [{ setTransport }, { createMockApi }] = await Promise.all([
      import('./api/client'),
      import('./api/mock'),
    ])
    setTransport(createMockApi(window.localStorage, { delayMs: 400 }))
  }

  const queryClient = createQueryClient()

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  )
}

void start()
