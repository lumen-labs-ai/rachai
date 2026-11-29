// Único ponto do web que conhece as URLs e o formato das respostas da API.
import { API_URL } from '../config'
import { ApiError, GENERIC_ERROR_MESSAGE } from './errors'
import type { ErrorBody, Expense, Group, NewExpense, Participant, Share } from './types'

export const REQUEST_TIMEOUT_MS = 10_000

type Transport = (url: string, init: RequestInit) => Promise<Response>

const browserTransport: Transport = (url, init) => fetch(url, init)

let transport = browserTransport

/** Troca quem faz as requisições. Usado pelo modo de dados simulados. */
export function setTransport(next: Transport): void {
  transport = next
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasStrings(value: unknown, keys: string[]): boolean {
  return isRecord(value) && keys.every((key) => typeof value[key] === 'string')
}

function isGroup(value: unknown): value is Group {
  return hasStrings(value, ['id', 'name', 'created_at'])
}

function isParticipant(value: unknown): value is Participant {
  return hasStrings(value, ['id', 'group_id', 'name', 'created_at'])
}

function isShare(value: unknown): value is Share {
  return (
    isRecord(value) &&
    typeof value.participant_id === 'string' &&
    Number.isInteger(value.share_cents)
  )
}

function isExpense(value: unknown): value is Expense {
  return (
    isRecord(value) &&
    hasStrings(value, ['id', 'group_id', 'description', 'paid_by_id', 'created_at']) &&
    Number.isInteger(value.amount_cents) &&
    Array.isArray(value.shares) &&
    value.shares.every(isShare)
  )
}

function isListOf<T>(isItem: (value: unknown) => value is T) {
  return (value: unknown): value is { items: T[] } =>
    isRecord(value) && Array.isArray(value.items) && value.items.every(isItem)
}

function isHealth(value: unknown): value is { status: 'ok' } {
  return isRecord(value) && value.status === 'ok'
}

function isErrorBody(value: unknown): value is ErrorBody {
  if (!isRecord(value) || !isRecord(value.error)) return false
  const { fields } = value.error
  return (
    hasStrings(value.error, ['code', 'message']) &&
    Array.isArray(fields) &&
    fields.every((item) => hasStrings(item, ['field', 'code', 'message']))
  )
}

/** Faz um GET, ou um POST quando há `body`. Toda falha vira `ApiError`. */
async function request<T>(
  path: string,
  isExpected: (value: unknown) => value is T,
  body?: unknown,
): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  const init: RequestInit =
    body === undefined
      ? { method: 'GET', signal: controller.signal }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        }

  let response: Response
  let data: unknown
  try {
    response = await transport(`${API_URL}${path}`, init)
    // Corpo que não é JSON conta como resposta fora do formato.
    data = await response.json().catch(() => undefined)
  } catch {
    throw new ApiError(null, 'network_error', GENERIC_ERROR_MESSAGE)
  } finally {
    clearTimeout(timeout)
  }

  if (response.ok && isExpected(data)) return data

  if (!response.ok && isErrorBody(data)) {
    const { code, message, fields } = data.error
    throw new ApiError(response.status, code, message, fields)
  }

  throw new ApiError(response.status, 'unexpected_response', GENERIC_ERROR_MESSAGE)
}

const groupPath = (groupId: string) => `/groups/${encodeURIComponent(groupId)}`
const participantsPath = (groupId: string) => `${groupPath(groupId)}/participants`
const expensesPath = (groupId: string) => `${groupPath(groupId)}/expenses`

export async function listGroups(): Promise<Group[]> {
  return (await request('/groups', isListOf(isGroup))).items
}

export function createGroup(name: string): Promise<Group> {
  return request('/groups', isGroup, { name })
}

export async function listParticipants(groupId: string): Promise<Participant[]> {
  return (await request(participantsPath(groupId), isListOf(isParticipant))).items
}

export function addParticipant(groupId: string, name: string): Promise<Participant> {
  return request(participantsPath(groupId), isParticipant, { name })
}

export async function listExpenses(groupId: string): Promise<Expense[]> {
  return (await request(expensesPath(groupId), isListOf(isExpense))).items
}

export function createExpense(groupId: string, expense: NewExpense): Promise<Expense> {
  return request(expensesPath(groupId), isExpense, expense)
}

export async function checkHealth(): Promise<true> {
  await request('/health', isHealth)
  return true
}
