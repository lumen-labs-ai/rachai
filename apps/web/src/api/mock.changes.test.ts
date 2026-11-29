import { describe, expect, it } from 'vitest'
import { signedInStorage } from '../test/utils'
import { createMockApi, MOCK_STORAGE_KEY } from './mock'
import { computeBalances, suggestTransfers } from './mockBalances'
import type { Expense } from './types'

const UNKNOWN_ID = '3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10'

async function setup() {
  const storage = signedInStorage()
  const api = createMockApi(storage)
  async function call(method: string, path: string, body?: object | string) {
    const response = await api(`http://localhost:8000${path}`, {
      method,
      body: typeof body === 'object' ? JSON.stringify(body) : body,
    })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const create = async (path: string, name: string) =>
    (await call('POST', path, { name })).body.id as string

  const groupId = await create('/groups', 'G')
  const people = `/groups/${groupId}/participants`
  const ids: string[] = []
  for (const name of 'ABC') ids.push(await create(people, name))
  const list = `/groups/${groupId}/expenses`
  const expense: Expense = (
    await call('POST', list, { description: 'Mercado', amount_cents: 1000, paid_by_id: ids[0] })
  ).body
  const path = `${list}/${expense.id}`
  const changes = (data: object = {}) => ({
    description: 'Mercado',
    amount_cents: 1000,
    paid_by_id: ids[0],
    version: 1,
    ...data,
  })

  return { call, create, storage, groupId, people, ids, list, expense, path, changes }
}

const shares = (expense: Expense) => expense.shares.map((share) => share.share_cents)
const codes = (body: { error: { fields: { field: string; code: string }[] } }) =>
  body.error.fields.map((item) => `${item.field}:${item.code}`)

describe('edição na API simulada segue o contrato', () => {
  it.each([
    [1000, undefined, [334, 333, 333]],
    [900, undefined, [300, 300, 300]],
    [1000, [0, 1, 2, 3], [250, 250, 250, 250]],
    [1000, [3], [1000]],
  ])('depois de D entrar: %i entre %j', async (amount, chosen, expected) => {
    const { call, create, people, ids, path, changes, expense } = await setup()
    ids.push(await create(people, 'D'))

    const { status, body } = await call(
      'PUT',
      path,
      changes({
        amount_cents: amount,
        split_between_ids: chosen?.map((index) => ids[index]),
      }),
    )

    expect(status).toBe(200)
    expect(shares(body)).toEqual(expected)
    expect(body).toMatchObject({ id: expense.id, created_at: expense.created_at, version: 2 })
  })

  it('sobe a versão mesmo sem mudança e recusa a antiga com 409', async () => {
    const { call, path, changes, list } = await setup()

    expect((await call('PUT', path, changes())).body.version).toBe(2)
    const old = await call('PUT', path, changes({ description: 'Outra' }))

    expect(old.status).toBe(409)
    expect(old.body.error).toMatchObject({ code: 'expense_changed', fields: [] })
    expect((await call('DELETE', `${path}?version=1`)).status).toBe(409)
    expect((await call('GET', list)).body.items[0]).toMatchObject({
      description: 'Mercado',
      version: 2,
    })
  })

  it.each([
    [{ version: undefined }, 'version:required'],
    [{ version: '1' }, 'version:invalid_type'],
    [{ version: 0 }, 'version:out_of_range'],
    [{ split_between_ids: [] }, 'split_between_ids:required'],
    [{ split_between_ids: null }, 'split_between_ids:required'],
    [{ paid_by_id: UNKNOWN_ID, version: 9 }, 'paid_by_id:not_in_group'],
  ])('responde 400 para %j', async (data, expected) => {
    const { call, path, changes } = await setup()

    const { status, body } = await call('PUT', path, changes(data))

    expect(status).toBe(400)
    expect(codes(body)).toEqual([expected])
  })

  it('segue a ordem: formato, grupo, despesa, pertencimento, conflito', async () => {
    const { call, list, changes } = await setup()
    const missing = `${list}/${UNKNOWN_ID}`

    expect((await call('PUT', `${list}/abc`, changes())).body.error.fields[0].field).toBe(
      'expense_id',
    )
    expect(
      (await call('PUT', `/groups/${UNKNOWN_ID}/expenses/${UNKNOWN_ID}`, changes())).body.error.code,
    ).toBe('group_not_found')
    expect(
      (await call('PUT', missing, changes({ paid_by_id: UNKNOWN_ID }))).body.error.code,
    ).toBe('expense_not_found')
    expect((await call('GET', missing)).status).toBe(405)
  })
})

describe('exclusão na API simulada segue o contrato', () => {
  it('responde 204 sem corpo e depois 404', async () => {
    const { call, path, list, changes } = await setup()

    expect(await call('DELETE', `${path}?version=1`)).toEqual({ status: 204, body: null })

    expect((await call('GET', list)).body.items).toEqual([])
    expect((await call('DELETE', `${path}?version=1`)).body.error.code).toBe('expense_not_found')
    expect((await call('PUT', path, changes())).status).toBe(404)
  })

  it.each([
    ['', 'required'],
    ['?version=', 'invalid_type'],
    ['?version=abc', 'invalid_type'],
    ['?version=1.5', 'invalid_type'],
    ['?version=0', 'out_of_range'],
    ['?version=2147483648', 'out_of_range'],
  ])('recusa a consulta "%s"', async (query, code) => {
    const { call, path } = await setup()

    expect(codes((await call('DELETE', path + query)).body)).toEqual([`version:${code}`])
  })
})

describe('limites de tamanho na API simulada', () => {
  const sized = (name: string, spaces: number) => ({ name: name + ' '.repeat(spaces) })

  it('conta o texto bruto antes de normalizar', async () => {
    const { call } = await setup()

    expect((await call('POST', '/groups', sized('Ana', 997))).body.name).toBe('Ana')
    expect(codes((await call('POST', '/groups', sized('Ana', 998))).body)).toEqual([
      'name:too_long',
    ])
    expect(codes((await call('POST', '/groups', sized('', 1001))).body)).toEqual(['name:too_long'])
  })

  it('no texto bruto longo demais, cita o limite do campo e não 1.000', async () => {
    const { call, people, list, ids } = await setup()
    const raw = `Ana${' '.repeat(998)}`
    const message = async (path: string, body: object) =>
      (await call('POST', path, body)).body.error.fields[0].message

    expect(await message('/groups', { name: raw })).toBe(
      'O nome pode ter no máximo 80 caracteres.',
    )
    expect(await message(people, { name: raw })).toBe('O nome pode ter no máximo 50 caracteres.')
    expect(
      await message(list, { description: raw, amount_cents: 1, paid_by_id: ids[0] }),
    ).toBe('A descrição pode ter no máximo 100 caracteres.')
  })

  it('recusa corpo acima de 65.536 bytes antes de qualquer outra conferência', async () => {
    const { call } = await setup()

    expect((await call('POST', '/nada', 'a'.repeat(65_536))).status).toBe(404)
    const { status, body } = await call('POST', '/nada', 'a'.repeat(65_537))
    expect(status).toBe(413)
    expect(body.error).toMatchObject({ code: 'payload_too_large', fields: [] })
  })
})

describe('saldos na API simulada', () => {
  it('devolve o exemplo do contrato', async () => {
    const { call, ids, groupId, list } = await setup()
    await call('POST', list, {
      description: 'Táxi',
      amount_cents: 2500,
      paid_by_id: ids[1],
      split_between_ids: [ids[0], ids[1]],
    })

    const { body } = await call('GET', `/groups/${groupId}/balances`)

    expect(body.balances.map((item: { balance_cents: number }) => item.balance_cents)).toEqual([
      -584, 917, -333,
    ])
    expect(body.transfers).toEqual([
      { from_participant_id: ids[0], to_participant_id: ids[1], amount_cents: 584 },
      { from_participant_id: ids[2], to_participant_id: ids[1], amount_cents: 333 },
    ])
  })

  // Tabela "Transferências sugeridas" do contrato.
  it.each([
    [[0, 0], []],
    [[666, -333, -333], ['B>A 333', 'C>A 333']],
    [[1000, -400, -600], ['C>A 600', 'B>A 400']],
    [[500, 500, -500, -500], ['C>A 500', 'D>B 500']],
    [[700, 300, -500, -500], ['C>A 500', 'D>B 300', 'D>A 200']],
    [[600, 400, -400, -300, -300], ['C>A 400', 'D>B 300', 'E>A 200', 'E>B 100']],
  ])('sugere transferências para %j', (values, expected) => {
    const balances = values.map((balance_cents, index) => ({
      participant_id: 'ABCDE'[index],
      balance_cents,
    }))

    expect(
      suggestTransfers(balances).map(
        (item) => `${item.from_participant_id}>${item.to_participant_id} ${item.amount_cents}`,
      ),
    ).toEqual(expected)
  })

  it('grupo sem participantes tem as duas listas vazias', () => {
    expect(computeBalances([], [])).toEqual({ balances: [], transfers: [] })
  })

  it('dá versão 1 a despesas salvas antes de existir edição', async () => {
    const { call, storage, list } = await setup()
    const saved = JSON.parse(storage.getItem(MOCK_STORAGE_KEY)!)
    delete saved.expenses[0].version
    storage.setItem(MOCK_STORAGE_KEY, JSON.stringify(saved))

    expect((await call('GET', list)).body.items[0].version).toBe(1)
  })
})
