// API simulada, conforme docs/api.md, para desenvolver sem a API real (`npm run dev:mock`)
// e para os testes. Os dados ficam no armazenamento do navegador. Ela não reproduz a regra de
// caracteres não permitidos: quem valida de verdade é a API.
import { GROUP_NAME_MAX, normalizeName, PARTICIPANT_NAME_MAX } from '../lib/names'
import type { FieldError, Group, Participant } from './types'

export const MOCK_STORAGE_KEY = 'rachai-mock-v1'

type MockStorage = Pick<Storage, 'getItem' | 'setItem'>

interface Database {
  groups: Group[]
  participants: Participant[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function load(storage: MockStorage): Database {
  const saved = storage.getItem(MOCK_STORAGE_KEY)
  return saved ? (JSON.parse(saved) as Database) : { groups: [], participants: [] }
}

// `crypto.randomUUID` não existe em página aberta por http em um endereço de rede, como no
// celular. `getRandomValues` existe.
function uuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function failure(status: number, code: string, message: string, fields: FieldError[] = []) {
  return json(status, { error: { code, message, fields } })
}

function invalid(field: string, code: string, message: string) {
  return failure(400, 'validation_error', 'Dados inválidos.', [{ field, code, message }])
}

/** Valida o corpo de um POST. Devolve o nome normalizado ou a resposta de erro. */
function readName(body: unknown, max: number): string | Response {
  if (typeof body !== 'string') return invalid('body', 'required', 'Envie os dados.')

  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return invalid('body', 'invalid_json', 'O corpo não é um JSON válido.')
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return invalid('body', 'invalid_type', 'O corpo precisa ser um objeto.')
  }

  const unknownField = Object.keys(data).find((key) => key !== 'name')
  if (unknownField) return invalid(unknownField, 'unknown_field', 'Campo não aceito.')

  const { name } = data as { name?: unknown }
  if (name === undefined || name === null) return invalid('name', 'required', 'Informe o nome.')
  if (typeof name !== 'string') return invalid('name', 'invalid_type', 'O nome precisa ser texto.')

  const normalized = normalizeName(name)
  if (!normalized) return invalid('name', 'required', 'Informe o nome.')
  if ([...normalized].length > max) {
    return invalid('name', 'too_long', `O nome pode ter no máximo ${max} caracteres.`)
  }
  return normalized
}

type Created = { created_at: string; id: string }

const oldestFirst = (a: Created, b: Created) =>
  a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)

const newestFirst = (a: Created, b: Created) =>
  b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)

export function createMockApi(storage: MockStorage, { delayMs = 0 } = {}) {
  return async function mockFetch(url: string, init: RequestInit = {}): Promise<Response> {
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))

    const method = init.method ?? 'GET'
    const { pathname } = new URL(url)
    const db = load(storage)
    const save = () => storage.setItem(MOCK_STORAGE_KEY, JSON.stringify(db))
    const methodNotAllowed = () => failure(405, 'method_not_allowed', 'Método não aceito.')

    if (pathname === '/health') return json(200, { status: 'ok' })

    if (pathname === '/groups') {
      if (method === 'GET') return json(200, { items: db.groups.sort(newestFirst) })
      if (method !== 'POST') return methodNotAllowed()

      const name = readName(init.body, GROUP_NAME_MAX)
      if (name instanceof Response) return name
      const group: Group = { id: uuid(), name, created_at: new Date().toISOString() }
      db.groups.push(group)
      save()
      return json(201, group)
    }

    const match = /^\/groups\/([^/]+)\/participants$/.exec(pathname)
    if (!match) return failure(404, 'not_found', 'Rota não encontrada.')
    if (method !== 'GET' && method !== 'POST') return methodNotAllowed()

    // Ordem do contrato: validação (400), existência (404), conflito (409).
    const groupId = match[1]
    if (!UUID.test(groupId)) {
      return invalid('group_id', 'invalid_format', 'Identificador de grupo inválido.')
    }
    const name = method === 'POST' ? readName(init.body, PARTICIPANT_NAME_MAX) : ''
    if (name instanceof Response) return name
    if (!db.groups.some((group) => group.id === groupId)) {
      return failure(404, 'group_not_found', 'Grupo não encontrado.')
    }

    const members = db.participants.filter((item) => item.group_id === groupId)
    if (method === 'GET') return json(200, { items: members.sort(oldestFirst) })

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
      created_at: new Date().toISOString(),
    }
    db.participants.push(participant)
    save()
    return json(201, participant)
  }
}
