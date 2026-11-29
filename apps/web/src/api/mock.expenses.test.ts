import { describe, expect, it } from 'vitest'
import { signedInStorage } from '../test/utils'
import { createMockApi, MOCK_STORAGE_KEY } from './mock'
import type { Expense } from './types'

const UNKNOWN_ID = '3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10'

async function setup(people = 'ABC') {
  const api = createMockApi(signedInStorage())
  async function call(method: string, path: string, body?: object) {
    const response = await api(`http://localhost:8000${path}`, {
      method,
      body: body && JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }
  const create = async (path: string, name: string) =>
    (await call('POST', path, { name })).body.id as string

  const groupId = await create('/groups', 'G')
  const ids: string[] = []
  for (const name of people) ids.push(await create(`/groups/${groupId}/participants`, name))
  const path = `/groups/${groupId}/expenses`
  const expense = (data: object = {}) =>
    call('POST', path, { description: 'Mercado', amount_cents: 1000, paid_by_id: ids[0], ...data })

  return { call, create, expense, ids, path }
}

const shareCents = (expense: Expense) => expense.shares.map((share) => share.share_cents)

describe('despesas na API simulada seguem o contrato', () => {
  it.each([
    [1000, 'ABC', [0, 1, 2], [334, 333, 333]],
    [1000, 'ABC', [2, 1, 0], [334, 333, 333]],
    [1001, 'ABC', [0, 1, 2], [334, 334, 333]],
    [999, 'ABC', [0, 1, 2], [333, 333, 333]],
    [100, 'ABCDEFG', [0, 1, 2, 3, 4, 5, 6], [15, 15, 14, 14, 14, 14, 14]],
    [1000, 'ABC', [2, 1], [500, 500]],
    [1, 'ABC', [0, 1, 2], [1, 0, 0]],
    [5000, 'ABC', [0], [5000]],
  ])('divide %i entre %s (%j)', async (total, people, chosen, expected) => {
    const { expense, ids } = await setup(people)

    const { status, body } = await expense({
      amount_cents: total,
      split_between_ids: chosen.map((index) => ids[index]),
    })

    expect(status).toBe(201)
    expect(shareCents(body)).toEqual(expected)
    // Sempre na ordem de inclusão no grupo.
    const order = body.shares.map((share: { participant_id: string }) =>
      ids.indexOf(share.participant_id),
    )
    expect(order).toEqual([...chosen].sort((a, b) => a - b))
  })

  it('sem split_between_ids, divide com todos os participantes do momento', async () => {
    const { call, create, expense, path } = await setup()

    const { body } = await expense()
    await create(path.replace('expenses', 'participants'), 'D')

    expect(shareCents(body)).toEqual([334, 333, 333])
    expect((await call('GET', path)).body.items).toEqual([body])
  })

  it('lista da mais nova para a mais antiga e normaliza a descrição', async () => {
    const { call, expense, path } = await setup()
    await expense({ description: 'Primeira' })
    await expense({ description: '  Segunda \n despesa ' })

    const { body } = await call('GET', path)

    expect(body.items.map((item: Expense) => item.description)).toEqual([
      'Segunda despesa',
      'Primeira',
    ])
  })

  it.each([
    [{ amount_cents: 0 }, 'amount_cents', 'out_of_range'],
    [{ amount_cents: -100 }, 'amount_cents', 'out_of_range'],
    [{ amount_cents: 100000001 }, 'amount_cents', 'out_of_range'],
    [{ amount_cents: 12.5 }, 'amount_cents', 'invalid_type'],
    [{ amount_cents: '1250' }, 'amount_cents', 'invalid_type'],
    [{ amount_cents: true }, 'amount_cents', 'invalid_type'],
    [{ amount_cents: null }, 'amount_cents', 'required'],
    [{ description: ' ' }, 'description', 'required'],
    [{ description: 'a'.repeat(101) }, 'description', 'too_long'],
    [{ paid_by_id: 'abc' }, 'paid_by_id', 'invalid_format'],
    [{ split_between_ids: null }, 'split_between_ids', 'required'],
    [{ split_between_ids: [] }, 'split_between_ids', 'required'],
    [{ split_between_ids: 'todos' }, 'split_between_ids', 'invalid_type'],
    [{ split_between_ids: Array(501).fill(UNKNOWN_ID) }, 'split_between_ids', 'too_long'],
    [{ split_between_ids: [1] }, 'split_between_ids', 'invalid_type'],
    [{ split_between_ids: ['abc'] }, 'split_between_ids', 'invalid_format'],
    [
      { split_between_ids: [UNKNOWN_ID, UNKNOWN_ID.toUpperCase()] },
      'split_between_ids',
      'duplicate',
    ],
    [{ split_between_ids: [UNKNOWN_ID] }, 'split_between_ids', 'not_in_group'],
    [{ paid_by_id: UNKNOWN_ID }, 'paid_by_id', 'not_in_group'],
    [{ currency: 'BRL' }, 'currency', 'unknown_field'],
  ])('responde 400 para %j', async (data, field, code) => {
    const { call, expense, path } = await setup()

    const { status, body } = await expense(data)

    expect(status).toBe(400)
    expect(body.error.fields).toEqual([{ field, code, message: expect.any(String) }])
    expect((await call('GET', path)).body.items).toEqual([])
  })

  it('verifica formato, depois o grupo, depois quem pertence a ele', async () => {
    const { call } = await setup()
    const path = `/groups/${UNKNOWN_ID}/expenses`
    const valid = { description: 'X', amount_cents: 1, paid_by_id: UNKNOWN_ID }

    expect((await call('POST', path, { ...valid, amount_cents: 0 })).status).toBe(400)
    expect((await call('POST', path, valid)).body.error.code).toBe('group_not_found')
    expect((await call('GET', path)).status).toBe(404)
    expect((await call('GET', '/groups/abc/expenses')).body.error.fields[0].field).toBe('group_id')
  })

  it('lê dados salvos antes de existirem despesas', async () => {
    const storage = signedInStorage()
    const { users, session } = JSON.parse(storage.getItem(MOCK_STORAGE_KEY)!)
    storage.setItem(
      MOCK_STORAGE_KEY,
      JSON.stringify({ users, session, groups: [], participants: [] }),
    )
    const api = createMockApi(storage)

    const response = await api('http://localhost:8000/groups', {
      method: 'POST',
      body: '{"name":"G"}',
    })

    expect(response.status).toBe(201)
  })
})
