// API simulada, conforme docs/api.md, para desenvolver sem a API real (`npm run dev:mock`)
// e para os testes. Os dados ficam no armazenamento do navegador. Ela não reproduz a regra de
// caracteres não permitidos nem a recusa de `1250.0`: quem valida de verdade é a API.
import {
  DESCRIPTION_MAX,
  GROUP_NAME_MAX,
  PARTICIPANT_NAME_MAX,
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
import { checkAmount, checkId, checkText, readName } from './mockChecks'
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
import { handlePayments } from './mockPayments'

export { MOCK_STORAGE_KEY }

const SPLIT_MAX = 500
const BODY_MAX_BYTES = 65_536
const VERSION_MAX = 2_147_483_647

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
        const items = db.groups.sort(newestFirst).flatMap(({ deleted_at, ...group }) => {
          const role = roleIn(db, group.id, me.id)
          return role && !deleted_at ? [{ ...group, role }] : []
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
      /^\/groups\/([^/]+)(?:\/(participants|expenses|balances|members|payments)(?:\/([^/]+)(\/cancel)?)?)?$/.exec(
        pathname,
      )
    const [, rawGroupId, resource, rawItemId, cancel] = match ?? []
    const rawExpenseId = resource === 'expenses' ? rawItemId : undefined
    const rawParticipantId = resource === 'participants' ? rawItemId : undefined
    // `cancel` só existe em um pagamento, e um pagamento só tem essa ação.
    if (
      !match ||
      (resource === 'balances' && rawItemId) ||
      (resource === 'payments' ? Boolean(rawItemId) !== Boolean(cancel) : cancel)
    ) {
      return failure(404, 'not_found', 'Rota não encontrada.')
    }
    if (resource !== 'members') {
      const accepted = !resource
        ? ['PUT', 'DELETE']
        : rawExpenseId || rawParticipantId
          ? ['PUT', 'DELETE']
          : resource === 'balances'
            ? ['GET']
            : cancel
              ? ['POST']
              : ['GET', 'POST']
      if (!accepted.includes(method)) return methodNotAllowed()
    }

    // Ordem do contrato: formato (400), existência (404), pertencimento (400), conflito (409).
    if (!UUID.test(rawGroupId)) {
      return invalid('group_id', 'invalid_format', 'Identificador de grupo inválido.')
    }
    const groupId = rawGroupId.toLowerCase()
    // Grupo que não existe, excluído ou sem acesso respondem igual.
    const group = db.groups.find((item) => item.id === groupId && !item.deleted_at)
    const role = group && roleIn(db, groupId, me.id)
    const exists = role !== undefined
    const ownerRequired = () =>
      failure(403, 'owner_required', 'Só o dono do grupo pode fazer isso.')
    const members = db.participants.filter((item) => item.group_id === groupId).sort(oldestFirst)

    const groupExpenses = () => db.expenses.filter((item) => item.group_id === groupId)

    if (!resource) {
      const name = method === 'PUT' ? readName(init.body, GROUP_NAME_MAX) : ''
      if (name instanceof Response) return name
      if (!group || !role) return groupNotFound()
      if (role !== 'owner') return ownerRequired()
      if (method === 'DELETE') {
        // Exclusão lógica: os dados continuam guardados.
        group.deleted_at = timestamp(db)
        persist()
        return noContent()
      }
      group.name = name
      persist()
      return json(200, { id: group.id, name, created_at: group.created_at, role })
    }

    if (resource === 'payments') {
      return handlePayments(db, {
        groupId,
        exists,
        rawPaymentId: rawItemId,
        method,
        body: init.body,
        memberIds: members.map((member) => member.id),
        expenses: groupExpenses(),
        persist,
      })
    }

    if (rawParticipantId) {
      if (!UUID.test(rawParticipantId)) {
        return invalid('participant_id', 'invalid_format', 'Identificador inválido.')
      }
      const name = method === 'PUT' ? readName(init.body, PARTICIPANT_NAME_MAX) : ''
      if (name instanceof Response) return name
      if (!exists) return groupNotFound()
      if (role !== 'owner') return ownerRequired()
      const id = rawParticipantId.toLowerCase()
      const participant = members.find((item) => item.id === id)
      if (!participant) {
        return failure(404, 'participant_not_found', 'Participante não encontrado.')
      }
      if (method === 'DELETE') {
        // Pagamento desfeito também conta: o registro continua guardado.
        const used =
          groupExpenses().some(
            (item) =>
              item.paid_by_id === id || item.shares.some((share) => share.participant_id === id),
          ) ||
          db.payments.some(
            (item) => item.from_participant_id === id || item.to_participant_id === id,
          )
        if (used) {
          return failure(
            409,
            'participant_in_use',
            'O participante está em despesa ou pagamento.',
          )
        }
        db.participants = db.participants.filter((item) => item.id !== id)
        persist()
        return noContent()
      }
      const taken = members.some(
        (item) => item.id !== id && item.name.toLowerCase() === name.toLowerCase(),
      )
      if (taken) {
        return failure(
          409,
          'participant_name_taken',
          'Já existe um participante com esse nome no grupo.',
        )
      }
      participant.name = name
      persist()
      return json(200, participant)
    }

    if (resource === 'members') {
      if (!exists) return groupNotFound()
      return handleMembers(db, groupId, rawItemId, method, init.body, me, limiter, persist)
    }

    if (resource === 'balances') {
      if (!exists) return groupNotFound()
      const memberIds = members.map((member) => member.id)
      const payments = db.payments.filter((item) => item.group_id === groupId)
      return json(200, computeBalances(memberIds, groupExpenses(), payments))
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
