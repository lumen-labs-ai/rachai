import { describe, expect, it } from 'vitest'
import { signedInStorage } from '../test/utils'
import { createMockApi } from './mock'
import { signInMock } from './mockAccounts'
import type { Balances } from './types'

const UNKNOWN_ID = '3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10'

/** Saldos do exemplo do contrato: A `-584`, B `917`, C `-333`. */
async function setup() {
  const storage = signedInStorage()
  const api = createMockApi(storage)
  async function call(method: string, path: string, body?: object) {
    const response = await api(`http://localhost:8000${path}`, {
      method,
      body: body && JSON.stringify(body),
    })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const groupId = (await call('POST', '/groups', { name: 'G' })).body.id as string
  const group = `/groups/${groupId}`
  const ids: Record<string, string> = {}
  for (const name of 'ABC') {
    ids[name] = (await call('POST', `${group}/participants`, { name })).body.id
  }
  await call('POST', `${group}/expenses`, {
    description: 'Um',
    amount_cents: 1000,
    paid_by_id: ids.A,
  })
  await call('POST', `${group}/expenses`, {
    description: 'Dois',
    amount_cents: 2500,
    paid_by_id: ids.B,
    split_between_ids: [ids.A, ids.B],
  })
  const pay = (from: string, to: string, amount_cents: unknown) =>
    call('POST', `${group}/payments`, {
      from_participant_id: ids[from],
      to_participant_id: ids[to],
      amount_cents,
    })
  const balances = async () =>
    ((await call('GET', `${group}/balances`)).body as Balances).balances.map(
      (item) => item.balance_cents,
    )
  return { call, storage, group, ids, pay, balances }
}

const codes = (body: { error: { fields: { field: string; code: string }[] } }) =>
  body.error.fields.map((item) => `${item.field}:${item.code}`)

describe('pagamentos na API simulada seguem o contrato', () => {
  it('registra, entra nos saldos e desfaz sem apagar', async () => {
    const { call, group, pay, balances } = await setup()

    const { status, body } = await pay('A', 'B', 300)

    expect(status).toBe(201)
    expect(body.canceled_at).toBeNull()
    expect(await balances()).toEqual([-284, 617, -333])
    const first = await call('POST', `${group}/payments/${body.id}/cancel`)
    const again = await call('POST', `${group}/payments/${body.id}/cancel`)
    expect(first.status).toBe(200)
    expect(again.body.canceled_at).toBe(first.body.canceled_at)
    expect(await balances()).toEqual([-584, 917, -333])
    expect((await call('GET', `${group}/payments`)).body.items).toEqual([again.body])
  })

  it.each([
    ['A', 'B', 584, 201],
    ['A', 'B', 585, 409],
    ['C', 'B', 334, 409],
    ['B', 'A', 1, 409],
    ['A', 'C', 100, 409],
  ])('%s paga %s %i: %i', async (from, to, cents, status) => {
    const response = await (await setup()).pay(from, to, cents)

    expect(response.status).toBe(status)
    if (status === 409) expect(response.body.error.code).toBe('payment_exceeds_balance')
  })

  it('recusa a mesma pessoa, valor fora dos limites e gente de fora', async () => {
    const { pay, call, group, ids } = await setup()

    expect(codes((await pay('A', 'A', 100)).body)).toEqual(['to_participant_id:same_participant'])
    expect(codes((await pay('A', 'B', 0)).body)).toEqual(['amount_cents:out_of_range'])
    const outsider = await call('POST', `${group}/payments`, {
      from_participant_id: UNKNOWN_ID,
      to_participant_id: ids.B,
      amount_cents: 1,
    })
    expect(codes(outsider.body)).toEqual(['from_participant_id:not_in_group'])
    expect((await call('POST', `${group}/payments/${UNKNOWN_ID}/cancel`)).body.error.code).toBe(
      'payment_not_found',
    )
  })
})

describe('grupo e participantes na API simulada', () => {
  it('exclusão de grupo é lógica: some da lista e todas as rotas respondem 404', async () => {
    const { call, group, storage } = await setup()

    expect((await call('DELETE', group)).status).toBe(204)

    expect((await call('GET', '/groups')).body.items).toEqual([])
    for (const path of ['', '/participants', '/expenses', '/balances', '/payments', '/members']) {
      const method = path ? 'GET' : 'DELETE'
      expect((await call(method, group + path)).body.error.code).toBe('group_not_found')
    }
    // Os dados continuam guardados.
    expect(storage.getItem('rachai-mock-v1')).toContain('"description":"Um"')
  })

  it('renomeia o grupo e o participante, inclusive só trocando maiúsculas', async () => {
    const { call, group, ids } = await setup()

    expect((await call('PUT', group, { name: '  Novo ' })).body).toMatchObject({
      name: 'Novo',
      role: 'owner',
    })
    expect((await call('PUT', `${group}/participants/${ids.A}`, { name: 'a' })).body.name).toBe('a')
    const taken = await call('PUT', `${group}/participants/${ids.A}`, { name: 'b' })
    expect(taken.body.error.code).toBe('participant_name_taken')
  })

  it('só exclui participante sem uso; pagamento desfeito também conta', async () => {
    const { call, group, ids, pay } = await setup()
    const remove = (id: string) => call('DELETE', `${group}/participants/${id}`)
    const fresh = (await call('POST', `${group}/participants`, { name: 'D' })).body.id as string

    expect((await remove(ids.C)).body.error.code).toBe('participant_in_use')
    expect((await remove(fresh)).status).toBe(204)
    expect((await remove(fresh)).body.error.code).toBe('participant_not_found')
    const payment = (await pay('C', 'B', 100)).body
    await call('POST', `${group}/payments/${payment.id}/cancel`)
    expect((await remove(ids.C)).body.error.code).toBe('participant_in_use')
  })

  it('só o dono renomeia e exclui; o membro registra pagamento', async () => {
    const { call, group, ids, pay, storage } = await setup()
    signInMock(storage, 'bia@exemplo.com')
    signInMock(storage, 'ana@exemplo.com')
    await call('POST', `${group}/members`, { email: 'bia@exemplo.com' })
    signInMock(storage, 'bia@exemplo.com')

    for (const [method, path, body] of [
      ['PUT', group, { name: 'X' }],
      ['DELETE', group, undefined],
      ['PUT', `${group}/participants/${ids.A}`, { name: 'X' }],
      ['DELETE', `${group}/participants/${ids.A}`, undefined],
    ] as const) {
      expect((await call(method, path, body)).body.error.code).toBe('owner_required')
    }
    expect((await pay('A', 'B', 100)).status).toBe(201)
  })
})
