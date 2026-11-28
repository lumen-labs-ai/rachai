import { describe, expect, it, vi } from 'vitest'
import { API_URL } from '../config'
import { addParticipant, createGroup, listGroups, REQUEST_TIMEOUT_MS } from './client'
import { ApiError } from './errors'
import { shouldRetry } from './queryClient'

const group = { id: 'g1', name: 'Praia', created_at: '2026-12-01T14:30:00Z' }

function stubFetch(response: Response) {
  const fetchMock = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(response))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('cliente da API', () => {
  it('lê a lista de { items } com um GET sem corpo', async () => {
    const fetchMock = stubFetch(Response.json({ items: [group] }))

    await expect(listGroups()).resolves.toEqual([group])

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${API_URL}/groups`)
    expect(init.method).toBe('GET')
    expect(init.body).toBeUndefined()
  })

  it('envia o POST em JSON como no contrato', async () => {
    const fetchMock = stubFetch(Response.json(group, { status: 201 }))

    await createGroup('Praia')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${API_URL}/groups`)
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(init.body).toBe('{"name":"Praia"}')
  })

  it('codifica o identificador do grupo no endereço', async () => {
    const fetchMock = stubFetch(Response.json({}, { status: 500 }))

    await expect(addParticipant('a/b?c', 'Ana')).rejects.toThrow(ApiError)

    expect(fetchMock.mock.calls[0][0]).toBe(`${API_URL}/groups/a%2Fb%3Fc/participants`)
  })

  it('transforma o erro do contrato em ApiError', async () => {
    const fields = [{ field: 'name', code: 'too_long', message: 'Nome longo.' }]
    stubFetch(
      Response.json(
        { error: { code: 'validation_error', message: 'Dados inválidos.', fields } },
        { status: 400 },
      ),
    )

    await expect(createGroup('x')).rejects.toMatchObject({
      status: 400,
      code: 'validation_error',
      message: 'Dados inválidos.',
      fields,
    })
  })

  it.each([
    ['erro em outro formato', new Response('{"detail":"Not Found"}', { status: 404 })],
    ['erro sem JSON', new Response('Bad Gateway', { status: 502 })],
    ['sucesso sem a lista', Response.json({ results: [] })],
    ['item incompleto', Response.json({ items: [{ id: 'g1' }] })],
  ])('usa a mensagem genérica em %s', async (_label, response) => {
    stubFetch(response)

    await expect(listGroups()).rejects.toMatchObject({
      status: response.status,
      code: 'unexpected_response',
      message: expect.stringContaining('Não foi possível falar com o servidor.'),
    })
  })

  it('desiste quando a API não responde no tempo limite', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
          }),
      ),
    )

    const result = expect(listGroups()).rejects.toMatchObject({
      status: null,
      code: 'network_error',
    })
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    await result
  })
})

describe('nova tentativa automática', () => {
  it('acontece uma vez em falha de rede ou erro do servidor', () => {
    expect(shouldRetry(0, new ApiError(null, 'network_error', ''))).toBe(true)
    expect(shouldRetry(0, new ApiError(500, 'internal_error', ''))).toBe(true)
    expect(shouldRetry(1, new ApiError(500, 'internal_error', ''))).toBe(false)
  })

  it('não acontece em erro da requisição', () => {
    expect(shouldRetry(0, new ApiError(404, 'group_not_found', ''))).toBe(false)
    expect(shouldRetry(0, new ApiError(400, 'validation_error', ''))).toBe(false)
  })
})
