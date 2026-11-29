import { describe, expect, it, vi } from 'vitest'
import { signedInStorage } from '../test/utils'
import { createMockApi } from './mock'

const URL_BASE = 'http://localhost:8000'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const UNKNOWN_ID = '3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10'

function setup() {
  const api = createMockApi(signedInStorage())
  async function call(method: string, path: string, body?: string) {
    const response = await api(`${URL_BASE}${path}`, { method, body })
    return { status: response.status, body: await response.json() }
  }
  const post = (path: string, name: unknown) => call('POST', path, JSON.stringify({ name }))
  return { call, post }
}

describe('API simulada segue o contrato', () => {
  it('cria o grupo com UUID, data em UTC e nome normalizado', async () => {
    const { post } = setup()

    const { status, body } = await post('/groups', '  Viagem \t de\nférias ')

    expect(status).toBe(201)
    expect(body).toEqual({
      id: expect.stringMatching(UUID),
      name: 'Viagem de férias',
      created_at: expect.stringMatching(/Z$/),
      role: 'owner',
    })
  })

  it('funciona sem crypto.randomUUID, como em http no celular', async () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) })

    expect((await setup().post('/groups', 'Praia')).status).toBe(201)
  })

  it('lista grupos do mais novo ao mais antigo e participantes na ordem de entrada', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { call, post } = setup()
    vi.setSystemTime('2026-12-01T10:00:00Z')
    const { body: first } = await post('/groups', 'Primeiro')
    await post(`/groups/${first.id}/participants`, 'Ana')
    vi.setSystemTime('2026-12-02T10:00:00Z')
    await post('/groups', 'Segundo')
    await post(`/groups/${first.id}/participants`, 'Bia')

    const names = (items: { name: string }[]) => items.map((item) => item.name)
    expect(names((await call('GET', '/groups')).body.items)).toEqual(['Segundo', 'Primeiro'])
    expect(names((await call('GET', `/groups/${first.id}/participants`)).body.items)).toEqual([
      'Ana',
      'Bia',
    ])
  })

  it.each([
    ['corpo que não é JSON', '{', 'body', 'invalid_json'],
    ['lista no lugar do objeto', '[]', 'body', 'invalid_type'],
    ['campo desconhecido', '{"name":"A","x":1}', 'x', 'unknown_field'],
    ['nome ausente', '{}', 'name', 'required'],
    ['nome que não é texto', '{"name":1}', 'name', 'invalid_type'],
    ['nome só com espaços', '{"name":"  "}', 'name', 'required'],
    ['nome longo', JSON.stringify({ name: 'a'.repeat(81) }), 'name', 'too_long'],
  ])('responde 400 para %s', async (_label, payload, field, code) => {
    const { status, body } = await setup().call('POST', '/groups', payload)

    expect(status).toBe(400)
    expect(body.error.code).toBe('validation_error')
    expect(body.error.fields).toEqual([{ field, code, message: expect.any(String) }])
  })

  it('limita o participante a 50 caracteres Unicode', async () => {
    const { post } = setup()
    const { body: group } = await post('/groups', 'G')
    const path = `/groups/${group.id}/participants`

    expect((await post(path, '🍕'.repeat(50))).status).toBe(201)
    expect((await post(path, 'a'.repeat(51))).body.error.fields[0].code).toBe('too_long')
  })

  it('recusa nome repetido só dentro do mesmo grupo', async () => {
    const { post } = setup()
    const { body: a } = await post('/groups', 'A')
    const { body: b } = await post('/groups', 'B')
    await post(`/groups/${a.id}/participants`, 'João')

    const repeated = await post(`/groups/${a.id}/participants`, ' joão ')

    expect(repeated.status).toBe(409)
    expect(repeated.body.error).toMatchObject({ code: 'participant_name_taken', fields: [] })
    expect((await post(`/groups/${b.id}/participants`, 'João')).status).toBe(201)
  })

  it('verifica validação antes da existência do grupo', async () => {
    const { call, post } = setup()

    expect((await call('GET', '/groups/abc/participants')).body.error.fields[0]).toMatchObject({
      field: 'group_id',
      code: 'invalid_format',
    })
    expect((await post(`/groups/${UNKNOWN_ID}/participants`, '')).status).toBe(400)
    expect((await post(`/groups/${UNKNOWN_ID}/participants`, 'Ana')).body.error.code).toBe(
      'group_not_found',
    )
  })

  it('responde 404 e 405 no formato de erros', async () => {
    const { call } = setup()

    expect((await call('GET', '/nada')).body.error.code).toBe('not_found')
    expect((await call('DELETE', '/groups')).body.error.code).toBe('method_not_allowed')
  })
})
