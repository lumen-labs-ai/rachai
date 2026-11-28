import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp, stubApi } from './test/utils'

describe('App', () => {
  it('mostra o nome do projeto', () => {
    stubApi()
    renderApp()
    expect(screen.getByRole('link', { name: 'Rachaí' })).toHaveAttribute('href', '/')
  })

  it('mostra API online quando /health responde 200', async () => {
    stubApi()
    renderApp()
    await waitFor(() => expect(screen.getByTestId('api-status')).toHaveTextContent('online'))
  })

  it('mostra API offline quando a chamada falha', async () => {
    stubApi((url) => {
      if (url.endsWith('/health')) throw new TypeError('Failed to fetch')
      return undefined
    })
    renderApp()
    await waitFor(() => expect(screen.getByTestId('api-status')).toHaveTextContent('offline'))
  })

  it('leva o foco para o conteúdo ao trocar de tela, mas não na primeira', async () => {
    const api = stubApi()
    await api.seed('/groups', 'Churrasco')
    const { user } = renderApp()
    expect(screen.getByRole('main')).not.toHaveFocus()

    await user.click(await screen.findByRole('link', { name: /Churrasco/ }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Churrasco' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveFocus()
    expect(document.title).toBe('Churrasco · Rachaí')
  })

  it('permite abrir um grupo e voltar só com o teclado', async () => {
    const api = stubApi()
    await api.seed('/groups', 'Churrasco')
    const { user } = renderApp()
    const link = await screen.findByRole('link', { name: /Churrasco/ })

    link.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByLabelText('Nome do participante')).toBeInTheDocument()

    await user.tab()
    expect(screen.getByRole('link', { name: 'Voltar para os grupos' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(await screen.findByLabelText('Nome do novo grupo')).toBeInTheDocument()
  })

  it('avisa quando o endereço não existe', () => {
    stubApi()
    renderApp('/nada-aqui')
    expect(screen.getByRole('heading', { name: 'Página não encontrada' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Voltar para os grupos' })).toBeInTheDocument()
  })
})
