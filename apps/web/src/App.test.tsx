import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

describe('App', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('mostra o nome do projeto', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Rachaí' })).toBeInTheDocument()
  })

  it('mostra API online quando /health responde 200', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{"status":"ok"}', { status: 200 }))))
    render(<App />)
    await waitFor(() => expect(screen.getByTestId('api-status')).toHaveTextContent('online'))
  })

  it('mostra API offline quando a chamada falha', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('down'))))
    render(<App />)
    await waitFor(() => expect(screen.getByTestId('api-status')).toHaveTextContent('offline'))
  })
})
