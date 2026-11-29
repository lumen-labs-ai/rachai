import { describe, expect, it, vi } from 'vitest'
import { API_URL } from '../config'
import {
  addParticipant,
  createGroup,
  deleteExpense,
  getBalances,
  listExpenses,
  listGroups,
  REQUEST_TIMEOUT_MS,
  updateExpense,
} from './client'
import { ApiError } from './errors'
import { shouldRetry } from './queryClient'

const group = { id: 'g1', name: 'Praia', created_at: '2026-12-01T14:30:00Z', role: 'owner' }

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
    // O cookie da sessão vai junto, mesmo com a API em outra porta.
    expect(init.credentials).toBe('include')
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

  it('edita com PUT e a version no corpo', async () => {
    const changes = { description: 'X', amount_cents: 1, paid_by_id: 'p', version: 3 }
    const fetchMock = stubFetch(Response.json({}, { status: 500 }))

    await expect(updateExpense('g', 'e', changes)).rejects.toThrow(ApiError)

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${API_URL}/groups/g/expenses/e`)
    expect(init.method).toBe('PUT')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(init.body as string)).toEqual(changes)
  })

  it('exclui com DELETE, a version na consulta, sem corpo, e aceita o 204', async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }))

    await expect(deleteExpense('g', 'e', 2)).resolves.toBeUndefined()

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${API_URL}/groups/g/expenses/e?version=2`)
    expect(init.method).toBe('DELETE')
    expect(init.body).toBeUndefined()
    expect(init.headers).toBeUndefined()
  })

  it('não toma um 200 por exclusão feita', async () => {
    stubFetch(new Response('<html>', { status: 200 }))

    await expect(deleteExpense('g', 'e', 2)).rejects.toMatchObject({ code: 'unexpected_response' })
  })

  it.each([
    ['saldos sem transferências', () => getBalances('g'), { balances: [] }],
    [
      'saldo com valor quebrado',
      () => getBalances('g'),
      {
        balances: [{ participant_id: 'p', paid_cents: 1.5, share_cents: 0, balance_cents: 1.5 }],
        transfers: [],
      },
    ],
    [
      'despesa sem version',
      () => listExpenses('g'),
      {
        items: [
          {
            id: 'e',
            group_id: 'g',
            description: 'X',
            amount_cents: 1,
            paid_by_id: 'p',
            shares: [],
            created_at: '2026-12-01T10:00:00Z',
          },
        ],
      },
    ],
  ])('recusa resposta fora do formato: %s', async (_label, call, body) => {
    stubFetch(Response.json(body))

    await expect(call()).rejects.toMatchObject({ code: 'unexpected_response' })
  })

  it('reconhece um 413 que veio sem o corpo do contrato', async () => {
    stubFetch(new Response('Request Entity Too Large', { status: 413 }))

    await expect(createGroup('x')).rejects.toMatchObject({
      status: 413,
      code: 'payload_too_large',
      message: 'A requisição é grande demais.',
    })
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
