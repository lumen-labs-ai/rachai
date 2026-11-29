// API simulada, conforme docs/api.md, para desenvolver sem a API real (`npm run dev:mock`)
// e para os testes. Os dados ficam no armazenamento do navegador. Ela não reproduz a regra de
// caracteres não permitidos nem a recusa de `1250.0`: quem valida de verdade é a API.
import { AMOUNT_MAX_CENTS } from '../lib/money'
import {
  DESCRIPTION_MAX,
  GROUP_NAME_MAX,
  normalizeName,
  PARTICIPANT_NAME_MAX,
  RAW_TEXT_MAX,
} from '../lib/names'
import {
  createLimiter,
  handleAuth,
  handleMembers,
  notAuthenticated,
  roleIn,
  sessionUser,
} from './mockAccounts'
import { computeBalances } from './mockBalances'
import {
  failure,
  invalid,
  invalidFields,
  json,
  load,
  methodNotAllowed,
  MOCK_STORAGE_KEY,
  noContent,
  problem,
  readObject,
  save,
  timestamp,
  unknownFields,
  UUID,
  uuid,
} from './mockHttp'
import type { MockStorage } from './mockHttp'
import type { Expense, FieldError, Participant, Share } from './types'

export { MOCK_STORAGE_KEY }

const SPLIT_MAX = 500
const BODY_MAX_BYTES = 65_536
const VERSION_MAX = 2_147_483_647

/** Texto de nome ou descrição: devolve o texto normalizado ou o erro do campo. */
function checkText(
  value: unknown,
  field: string,
  max: number,
  subject: string,
): string | FieldError {
  if (value === undefined || value === null) return problem(field, 'required', 'Campo obrigatório.')
  if (typeof value !== 'string') return problem(field, 'invalid_type', 'Precisa ser texto.')

  // Como na API, o texto bruto longo demais recebe a mensagem do limite do campo.
  const tooLong = () => problem(field, 'too_long', `${subject} pode ter no máximo ${max} caracteres.`)
  if ([...value].length > RAW_TEXT_MAX) return tooLong()

  const normalized = normalizeName(value)
  if (!normalized) return problem(field, 'required', 'Campo obrigatório.')
  if ([...normalized].length > max) return tooLong()
  return normalized
}

/** Valida o corpo de um POST de nome. Devolve o nome normalizado ou a resposta de erro. */
function readName(body: unknown, max: number): string | Response {
  const data = readObject(body)
  if (data instanceof Response) return data

  const [unknownField] = unknownFields(data, ['name'])
  if (unknownField) return invalidFields([unknownField])

  const name = checkText(data.name, 'name', max, 'O nome')
  return typeof name === 'string' ? name : invalidFields([name])
}

function checkAmount(value: unknown): number | FieldError {
  const field = 'amount_cents'
  if (value === undefined || value === null) return problem(field, 'required', 'Informe o valor.')
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return problem(field, 'invalid_type', 'O valor precisa ser um inteiro em centavos.')
  }
  if (value < 1 || value > AMOUNT_MAX_CENTS) {
    return problem(field, 'out_of_range', 'O valor precisa ficar entre R$ 0,01 e R$ 1.000.000,00.')
  }
  return value
}

function checkId(value: unknown, field: string): string | FieldError {
  if (value === undefined || value === null) return problem(field, 'required', 'Campo obrigatório.')
  if (typeof value !== 'string') return problem(field, 'invalid_type', 'Precisa ser texto.')
  if (!UUID.test(value)) return problem(field, 'invalid_format', 'Identificador inválido.')
  return value.toLowerCase()
}

/** `split_between_ids`, na ordem de conferência do contrato. `undefined`: todos. */
function checkSplit(value: unknown): string[] | undefined | FieldError {
  const field = 'split_between_ids'
  if (value === undefined) return undefined
  if (value === null) return problem(field, 'required', 'Escolha quem divide.')
  if (!Array.isArray(value)) return problem(field, 'invalid_type', 'Precisa ser uma lista.')
  if (value.length === 0) return problem(field, 'required', 'Escolha quem divide.')
  if (value.length > SPLIT_MAX) {
    return problem(field, 'too_long', `Escolha no máximo ${SPLIT_MAX} pessoas.`)
  }

  const ids: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') return problem(field, 'invalid_type', 'Precisa ser texto.')
    if (!UUID.test(item)) return problem(field, 'invalid_format', 'Identificador inválido.')
    ids.push(item.toLowerCase())
  }
  if (new Set(ids).size < ids.length) return problem(field, 'duplicate', 'Há pessoas repetidas.')
  return ids
}

function checkVersion(value: unknown): number | FieldError {
  const field = 'version'
  if (value === undefined || value === null) return problem(field, 'required', 'Informe a versão.')
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return problem(field, 'invalid_type', 'A versão precisa ser um número inteiro.')
  }
  if (value < 1 || value > VERSION_MAX) {
    return problem(field, 'out_of_range', 'Versão fora dos limites.')
  }
  return value
}

/** `version` da consulta do `DELETE`. */
function readVersionQuery(params: URLSearchParams): number | FieldError {
  const text = params.get('version')
  if (text === null) return checkVersion(undefined)
  return checkVersion(/^-?[0-9]+$/.test(text) ? Number(text) : text)
}

/** Corpo de uma despesa, na criação (`POST`) ou na edição (`PUT`). */
function readExpense(body: unknown, editing: boolean) {
  const data = readObject(body)
  if (data instanceof Response) return data

  const description = checkText(data.description, 'description', DESCRIPTION_MAX, 'A descrição')
  const amount = checkAmount(data.amount_cents)
  const payer = checkId(data.paid_by_id, 'paid_by_id')
  const split = checkSplit(data.split_between_ids)
  const version = editing ? checkVersion(data.version) : 1
  const unknown = unknownFields(data, [
    'description',
    'amount_cents',
    'paid_by_id',
    'split_between_ids',
    ...(editing ? ['version'] : []),
  ])

  if (
    unknown.length > 0 ||
    typeof description !== 'string' ||
    typeof amount !== 'number' ||
    typeof payer !== 'string' ||
    typeof version !== 'number' ||
    (split !== undefined && !Array.isArray(split))
  ) {
    const found = [
      typeof description === 'string' ? null : description,
      typeof amount === 'number' ? null : amount,
      typeof payer === 'string' ? null : payer,
      split === undefined || Array.isArray(split) ? null : split,
      typeof version === 'number' ? null : version,
    ]
    return invalidFields([...found.filter((item) => item !== null), ...unknown])
  }
  return { description, amount, payer, split, version }
}

/** Quem pagou e quem divide precisam ser do grupo. */
function outsiders(memberIds: string[], payer: string, split: string[] | undefined) {
  const found: FieldError[] = []
  if (!memberIds.includes(payer)) {
    found.push(
      problem('paid_by_id', 'not_in_group', 'Quem pagou precisa ser participante do grupo.'),
    )
  }
  if (split?.some((id) => !memberIds.includes(id))) {
    found.push(
      problem('split_between_ids', 'not_in_group', 'Escolha somente participantes do grupo.'),
    )
  }
  return found
}

type Created = { created_at: string; id: string }

const oldestFirst = (a: Created, b: Created) =>
  a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)

const newestFirst = (a: Created, b: Created) =>
  b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)

/** Divisão igual: o resto vai, um centavo por pessoa, às primeiras na ordem recebida. */
function splitShares(total: number, participantIds: string[]): Share[] {
  const remainder = total % participantIds.length
  const base = (total - remainder) / participantIds.length
  return participantIds.map((participant_id, index) => ({
    participant_id,
    share_cents: base + (index < remainder ? 1 : 0),
  }))
}

export function createMockApi(storage: MockStorage, { delayMs = 0 } = {}) {
  const limiter = createLimiter()

  return async function mockFetch(url: string, init: RequestInit = {}): Promise<Response> {
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))

    const method = init.method ?? 'GET'
    const { pathname, searchParams } = new URL(url)
    const db = load(storage)
    const persist = () => save(storage, db)
    const groupNotFound = () => failure(404, 'group_not_found', 'Grupo não encontrado.')

    // O tamanho do corpo é conferido antes de tudo.
    if (
      typeof init.body === 'string' &&
      new TextEncoder().encode(init.body).length > BODY_MAX_BYTES
    ) {
      return failure(413, 'payload_too_large', 'A requisição é grande demais.')
    }

    if (pathname === '/health') return json(200, { status: 'ok' })

    if (pathname.startsWith('/auth/')) {
      const action = pathname.slice('/auth/'.length)
      return handleAuth(db, action, method, init.body, limiter, persist)
    }

    // Todas as outras rotas exigem sessão.
    const me = sessionUser(db)
    if (!me) return notAuthenticated()

    if (pathname === '/groups') {
      if (method === 'GET') {
        const items = db.groups.sort(newestFirst).flatMap((group) => {
          const role = roleIn(db, group.id, me.id)
          return role ? [{ ...group, role }] : []
        })
        return json(200, { items })
      }
      if (method !== 'POST') return methodNotAllowed()

      const name = readName(init.body, GROUP_NAME_MAX)
      if (name instanceof Response) return name
      const group = { id: uuid(), name, created_at: timestamp(db) }
      db.groups.push(group)
      db.members.push({
        group_id: group.id,
        user_id: me.id,
        role: 'owner',
        created_at: group.created_at,
      })
      persist()
      return json(201, { ...group, role: 'owner' })
    }

    const match =
      /^\/groups\/([^/]+)\/(participants|expenses|balances|members)(?:\/([^/]+))?$/.exec(pathname)
    const [, rawGroupId, resource, rawItemId] = match ?? []
    const rawExpenseId = resource === 'expenses' ? rawItemId : undefined
    if (!match || (rawItemId && resource !== 'expenses' && resource !== 'members')) {
      return failure(404, 'not_found', 'Rota não encontrada.')
    }
    if (resource !== 'members') {
      const accepted = rawExpenseId
        ? ['PUT', 'DELETE']
        : resource === 'balances'
          ? ['GET']
          : ['GET', 'POST']
      if (!accepted.includes(method)) return methodNotAllowed()
    }

    // Ordem do contrato: formato (400), existência (404), pertencimento (400), conflito (409).
    if (!UUID.test(rawGroupId)) {
      return invalid('group_id', 'invalid_format', 'Identificador de grupo inválido.')
    }
    const groupId = rawGroupId.toLowerCase()
    // Grupo que não existe e grupo sem acesso respondem igual.
    const exists = roleIn(db, groupId, me.id) !== undefined
    const members = db.participants.filter((item) => item.group_id === groupId).sort(oldestFirst)

    const groupExpenses = () => db.expenses.filter((item) => item.group_id === groupId)

    if (resource === 'members') {
      if (!exists) return groupNotFound()
      return handleMembers(db, groupId, rawItemId, method, init.body, me, limiter, persist)
    }

    if (resource === 'balances') {
      if (!exists) return groupNotFound()
      const memberIds = members.map((member) => member.id)
      return json(200, computeBalances(memberIds, groupExpenses()))
    }

    if (rawExpenseId) {
      if (!UUID.test(rawExpenseId)) {
        return invalid('expense_id', 'invalid_format', 'Identificador de despesa inválido.')
      }
      const expenseId = rawExpenseId.toLowerCase()

      let changes: Exclude<ReturnType<typeof readExpense>, Response> | null = null
      let version: number
      if (method === 'PUT') {
        const read = readExpense(init.body, true)
        if (read instanceof Response) return read
        changes = read
        version = read.version
      } else {
        const read = readVersionQuery(searchParams)
        if (typeof read !== 'number') return invalidFields([read])
        version = read
      }

      if (!exists) return groupNotFound()
      const current = groupExpenses().find((item) => item.id === expenseId)
      if (!current) return failure(404, 'expense_not_found', 'Despesa não encontrada.')

      const memberIds = members.map((member) => member.id)
      if (changes) {
        const found = outsiders(memberIds, changes.payer, changes.split)
        if (found.length > 0) return invalidFields(found)
      }
      if (version !== current.version) {
        return failure(
          409,
          'expense_changed',
          'A despesa foi alterada. Recarregue e tente de novo.',
        )
      }

      const index = db.expenses.indexOf(current)
      if (!changes) {
        db.expenses.splice(index, 1)
        persist()
        return noContent()
      }
      // Sem lista nova, continuam as pessoas que já dividem.
      const split = changes.split ?? current.shares.map((share) => share.participant_id)
      const updated: Expense = {
        ...current,
        description: changes.description,
        amount_cents: changes.amount,
        paid_by_id: changes.payer,
        shares: splitShares(
          changes.amount,
          memberIds.filter((id) => split.includes(id)),
        ),
        version: current.version + 1,
      }
      db.expenses[index] = updated
      persist()
      return json(200, updated)
    }

    if (resource === 'participants') {
      const name = method === 'POST' ? readName(init.body, PARTICIPANT_NAME_MAX) : ''
      if (name instanceof Response) return name
      if (!exists) return groupNotFound()
      if (method === 'GET') return json(200, { items: members })

      if (members.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
        return failure(
          409,
          'participant_name_taken',
          'Já existe um participante com esse nome no grupo.',
        )
      }
      const participant: Participant = {
        id: uuid(),
        group_id: groupId,
        name,
        created_at: timestamp(db),
      }
      db.participants.push(participant)
      persist()
      return json(201, participant)
    }

    if (method === 'GET') {
      if (!exists) return groupNotFound()
      return json(200, { items: groupExpenses().sort(newestFirst) })
    }

    const read = readExpense(init.body, false)
    if (read instanceof Response) return read
    if (!exists) return groupNotFound()

    const memberIds = members.map((member) => member.id)
    // Grupo sem participantes cai aqui: o pagador não pertence a ele.
    const found = outsiders(memberIds, read.payer, read.split)
    if (found.length > 0) return invalidFields(found)

    const expense: Expense = {
      id: uuid(),
      group_id: groupId,
      description: read.description,
      amount_cents: read.amount,
      paid_by_id: read.payer,
      // A ordem enviada não importa: vale a ordem de inclusão no grupo.
      shares: splitShares(
        read.amount,
        memberIds.filter((id) => read.split?.includes(id) ?? true),
      ),
      created_at: timestamp(db),
      version: 1,
    }
    db.expenses.push(expense)
    persist()
    return json(201, expense)
  }
}
