import { describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../test/utils'
import { createMockApi } from './mock'
import { signInMock } from './mockAccounts'
import { MOCK_STORAGE_KEY } from './mockHttp'

const PASSWORD = 'frase ficticia para exemplo'
const UNKNOWN_ID = '3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10'

function setup() {
  const storage = memoryStorage()
  const api = createMockApi(storage)
  async function call(method: string, path: string, body?: object) {
    const response = await api(`http://localhost:8000${path}`, {
      method,
      body: body && JSON.stringify(body),
    })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const register = (email: string, password = PASSWORD) =>
    call('POST', '/auth/register', { email, password })
  const login = (email: string, password = PASSWORD) =>
    call('POST', '/auth/login', { email, password })
  return { call, register, login, storage }
}

const codes = (body: { error: { fields: { field: string; code: string }[] } }) =>
  body.error.fields.map((item) => `${item.field}:${item.code}`)

describe('contas na API simulada', () => {
  it('limpa o e-mail, cria a sessão e nunca guarda a senha', async () => {
    const { call, register, storage } = setup()

    const { status, body } = await register('  Ana@Exemplo.com ')

    expect(status).toBe(201)
    expect(body).toEqual({
      id: expect.any(String),
      email: 'ana@exemplo.com',
      created_at: expect.any(String),
    })
    expect((await call('GET', '/auth/me')).body).toEqual(body)
    expect(storage.getItem(MOCK_STORAGE_KEY)).not.toContain(PASSWORD)
  })

  it.each([
    ['ana@exemplo', PASSWORD, 'email:invalid_format'],
    ['joão@exemplo.com', PASSWORD, 'email:invalid_format'],
    ['ana@exemplo.com', 'a'.repeat(14), 'password:too_short'],
    ['ana@exemplo.com', 'a'.repeat(129), 'password:too_long'],
    ['ana@exemplo.com', ' '.repeat(20), 'password:required'],
    ['', PASSWORD, 'email:required'],
  ])('recusa no cadastro %j', async (email, password, expected) => {
    const { status, body } = await setup().register(email, password)

    expect(status).toBe(400)
    expect(codes(body)).toEqual([expected])
  })

  it('aceita 15 e 128 caracteres e recusa e-mail repetido', async () => {
    const { register } = setup()

    expect((await register('a@exemplo.com', 'a'.repeat(15))).status).toBe(201)
    expect((await register('b@exemplo.com', 'a'.repeat(128))).status).toBe(201)
    expect((await register('A@exemplo.com')).body.error.code).toBe('email_taken')
  })

  it('no login, e-mail inexistente e senha errada têm a mesma resposta', async () => {
    const { register, login } = setup()
    await register('ana@exemplo.com')

    const wrong = await login('ana@exemplo.com', 'curta')
    const unknown = await login('nada', PASSWORD)

    expect(wrong.status).toBe(401)
    expect(unknown).toEqual(wrong)
  })

  it('limita o login a 5 falhas em 15 minutos, e o acerto zera a conta', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime('2026-12-01T10:00:00Z')
    const { register, login } = setup()
    await register('ana@exemplo.com')
    const fail = () => login('ana@exemplo.com', 'errada de proposito')

    for (let i = 0; i < 4; i += 1) await fail()
    expect((await login('ana@exemplo.com')).status).toBe(200)
    for (let i = 0; i < 5; i += 1) expect((await fail()).status).toBe(401)

    expect((await login('ana@exemplo.com')).body.error.code).toBe('too_many_attempts')
    vi.setSystemTime('2026-12-01T10:15:01Z')
    expect((await login('ana@exemplo.com')).status).toBe(200)
  })

  it('limita o cadastro a 20 tentativas por hora', async () => {
    const { register } = setup()

    for (let i = 0; i < 20; i += 1) await register(`p${i}@exemplo.com`)

    expect((await register('mais@exemplo.com')).status).toBe(429)
  })

  it('a sessão vale 7 dias, e sair a encerra', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime('2026-12-01T10:00:00Z')
    const { call, register, login } = setup()
    await register('ana@exemplo.com')

    vi.setSystemTime('2026-12-08T09:59:00Z')
    expect((await call('GET', '/groups')).status).toBe(200)
    vi.setSystemTime('2026-12-08T10:00:01Z')
    expect((await call('GET', '/groups')).body.error.code).toBe('not_authenticated')

    await login('ana@exemplo.com')
    expect(await call('POST', '/auth/logout')).toEqual({ status: 204, body: null })
    expect((await call('GET', '/auth/me')).status).toBe(401)
    // Sem sessão, sair responde igual.
    expect((await call('POST', '/auth/logout')).status).toBe(204)
  })
})

describe('acesso por grupo na API simulada', () => {
  async function group() {
    const context = setup()
    const { call, storage } = context
    const ids = {
      bia: signInMock(storage, 'bia@exemplo.com').id,
      caio: signInMock(storage, 'caio@exemplo.com').id,
      ana: signInMock(storage, 'ana@exemplo.com').id,
    }
    const id = (await call('POST', '/groups', { name: 'G' })).body.id as string
    const members = `/groups/${id}/members`
    await call('POST', members, { email: 'BIA@exemplo.com' })
    const as = (who: string) => signInMock(storage, `${who}@exemplo.com`)
    return { ...context, ids, id, members, as }
  }

  it('lista o dono primeiro e mostra o papel de quem pede', async () => {
    const { call, members, as } = await group()

    expect((await call('GET', members)).body.items).toMatchObject([
      { email: 'ana@exemplo.com', role: 'owner' },
      { email: 'bia@exemplo.com', role: 'member' },
    ])
    as('bia')
    expect((await call('GET', '/groups')).body.items).toMatchObject([{ role: 'member' }])
  })

  it('responde 404 igual para grupo alheio e inexistente, em todas as rotas dele', async () => {
    const { call, id, members, as } = await group()
    as('caio')

    expect((await call('GET', '/groups')).body.items).toEqual([])
    for (const path of ['participants', 'expenses', 'balances', 'members']) {
      const other = await call('GET', `/groups/${id}/${path}`)
      expect(other.body.error.code).toBe('group_not_found')
      expect(await call('GET', `/groups/${UNKNOWN_ID}/${path}`)).toEqual(other)
    }
    expect((await call('POST', members, { email: 'caio@exemplo.com' })).status).toBe(404)
  })

  it.each([
    ['ana', 'POST', '', { email: 'x@exemplo.com' }, 404, 'user_not_found'],
    ['ana', 'POST', '', { email: 'bia@exemplo.com' }, 409, 'already_member'],
    ['bia', 'POST', '', { email: 'caio@exemplo.com' }, 403, 'owner_required'],
    ['bia', 'DELETE', 'ana', undefined, 403, 'owner_required'],
    ['bia', 'DELETE', 'caio', undefined, 403, 'owner_required'],
    ['ana', 'DELETE', 'caio', undefined, 404, 'member_not_found'],
    ['ana', 'DELETE', 'ana', undefined, 409, 'owner_cannot_leave'],
  ] as const)('%s: %s membros/%s responde %d', async (who, method, target, body, status, code) => {
    const { call, members, ids, as } = await group()
    as(who)

    const response = await call(method, target ? `${members}/${ids[target]}` : members, body)

    expect([response.status, response.body.error.code]).toEqual([status, code])
  })

  it('o membro sai, e quem é removido perde o acesso na requisição seguinte', async () => {
    const { call, members, ids, id, as } = await group()
    as('bia')

    expect((await call('DELETE', `${members}/${ids.bia}`)).status).toBe(204)

    expect((await call('GET', `/groups/${id}/participants`)).status).toBe(404)
  })

  it('limita a adição de membros a 30 por hora para a conta', async () => {
    const { call, members } = await group()

    for (let i = 0; i < 29; i += 1) await call('POST', members, { email: `p${i}@exemplo.com` })

    expect((await call('POST', members, { email: 'caio@exemplo.com' })).status).toBe(429)
  })
})
