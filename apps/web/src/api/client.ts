// Único ponto do web que conhece as URLs e o formato das respostas da API.
import { API_URL } from '../config'
import { ApiError, GENERIC_ERROR_MESSAGE } from './errors'
import type {
  Balance,
  Balances,
  Credentials,
  ErrorBody,
  Expense,
  ExpenseChanges,
  Group,
  Member,
  NewExpense,
  NewPayment,
  Participant,
  Payment,
  Share,
  Transfer,
  User,
} from './types'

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

function hasIntegers(value: unknown, keys: string[]): boolean {
  return isRecord(value) && keys.every((key) => Number.isInteger(value[key]))
}

function isRole(value: unknown): boolean {
  return value === 'owner' || value === 'member'
}

function isGroup(value: unknown): value is Group {
  return isRecord(value) && hasStrings(value, ['id', 'name', 'created_at']) && isRole(value.role)
}

function isUser(value: unknown): value is User {
  return hasStrings(value, ['id', 'email', 'created_at'])
}

function isMember(value: unknown): value is Member {
  return (
    isRecord(value) && hasStrings(value, ['user_id', 'email', 'created_at']) && isRole(value.role)
  )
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
    hasIntegers(value, ['amount_cents', 'version']) &&
    Array.isArray(value.shares) &&
    value.shares.every(isShare)
  )
}

function isBalance(value: unknown): value is Balance {
  return (
    hasStrings(value, ['participant_id']) &&
    hasIntegers(value, [
      'paid_cents',
      'share_cents',
      'sent_cents',
      'received_cents',
      'balance_cents',
    ])
  )
}

function isTransfer(value: unknown): value is Transfer {
  return (
    hasStrings(value, ['from_participant_id', 'to_participant_id']) &&
    hasIntegers(value, ['amount_cents'])
  )
}

function isBalances(value: unknown): value is Balances {
  return (
    isRecord(value) &&
    Array.isArray(value.balances) &&
    value.balances.every(isBalance) &&
    Array.isArray(value.transfers) &&
    value.transfers.every(isTransfer)
  )
}

function isPayment(value: unknown): value is Payment {
  return (
    isRecord(value) &&
    hasStrings(value, [
      'id',
      'group_id',
      'from_participant_id',
      'to_participant_id',
      'created_at',
    ]) &&
    hasIntegers(value, ['amount_cents']) &&
    (value.canceled_at === null || typeof value.canceled_at === 'string')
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

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
}

/** Faz a requisição e devolve o corpo de sucesso. Toda falha vira `ApiError`. */
async function request<T>(
  path: string,
  isExpected: (value: unknown, status: number) => value is T,
  { method = 'GET', body }: RequestOptions = {},
): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  const init: RequestInit = {
    method,
    signal: controller.signal,
    // Envia e recebe o cookie da sessão, mesmo com a API em outra porta.
    credentials: 'include',
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  }

  let response: Response
  let data: unknown
  try {
    response = await transport(`${API_URL}${path}`, init)
    // Sem corpo (204) ou corpo que não é JSON: `undefined`.
    data = await response.json().catch(() => undefined)
  } catch {
    throw new ApiError(null, 'network_error', GENERIC_ERROR_MESSAGE)
  } finally {
    clearTimeout(timeout)
  }

  const { ok, status } = response
  if (ok && isExpected(data, status)) return data

  if (!ok && isErrorBody(data)) {
    const { code, message, fields } = data.error
    throw new ApiError(status, code, message, fields)
  }

  // Um 413 pode vir sem o corpo do contrato: ainda é uma recusa clara.
  if (status === 413) {
    throw new ApiError(status, 'payload_too_large', 'A requisição é grande demais.')
  }

  throw new ApiError(status, 'unexpected_response', GENERIC_ERROR_MESSAGE)
}

/** Resposta `204`, sem corpo. */
function isNoContent(value: unknown, status: number): value is undefined {
  return status === 204 && value === undefined
}

const groupPath = (groupId: string) => `/groups/${encodeURIComponent(groupId)}`
const participantsPath = (groupId: string) => `${groupPath(groupId)}/participants`
const expensesPath = (groupId: string) => `${groupPath(groupId)}/expenses`
const expensePath = (groupId: string, expenseId: string) =>
  `${expensesPath(groupId)}/${encodeURIComponent(expenseId)}`

export function register(credentials: Credentials): Promise<User> {
  return request('/auth/register', isUser, { method: 'POST', body: credentials })
}

export function login(credentials: Credentials): Promise<User> {
  return request('/auth/login', isUser, { method: 'POST', body: credentials })
}

export function logout(): Promise<void> {
  return request('/auth/logout', isNoContent, { method: 'POST' })
}

export function getMe(): Promise<User> {
  return request('/auth/me', isUser)
}

const membersPath = (groupId: string) => `${groupPath(groupId)}/members`

export async function listMembers(groupId: string): Promise<Member[]> {
  return (await request(membersPath(groupId), isListOf(isMember))).items
}

export function addMember(groupId: string, email: string): Promise<Member> {
  return request(membersPath(groupId), isMember, { method: 'POST', body: { email } })
}

/** Remove um membro; com a própria conta, sai do grupo. */
export function removeMember(groupId: string, userId: string): Promise<void> {
  return request(`${membersPath(groupId)}/${encodeURIComponent(userId)}`, isNoContent, {
    method: 'DELETE',
  })
}

export async function listGroups(): Promise<Group[]> {
  return (await request('/groups', isListOf(isGroup))).items
}

export function createGroup(name: string): Promise<Group> {
  return request('/groups', isGroup, { method: 'POST', body: { name } })
}

export async function listParticipants(groupId: string): Promise<Participant[]> {
  return (await request(participantsPath(groupId), isListOf(isParticipant))).items
}

export function addParticipant(groupId: string, name: string): Promise<Participant> {
  return request(participantsPath(groupId), isParticipant, { method: 'POST', body: { name } })
}

export async function listExpenses(groupId: string): Promise<Expense[]> {
  return (await request(expensesPath(groupId), isListOf(isExpense))).items
}

export function createExpense(groupId: string, expense: NewExpense): Promise<Expense> {
  return request(expensesPath(groupId), isExpense, { method: 'POST', body: expense })
}

export function updateExpense(
  groupId: string,
  expenseId: string,
  changes: ExpenseChanges,
): Promise<Expense> {
  return request(expensePath(groupId, expenseId), isExpense, { method: 'PUT', body: changes })
}

export function deleteExpense(groupId: string, expenseId: string, version: number): Promise<void> {
  return request(`${expensePath(groupId, expenseId)}?version=${version}`, isNoContent, {
    method: 'DELETE',
  })
}

export function getBalances(groupId: string): Promise<Balances> {
  return request(`${groupPath(groupId)}/balances`, isBalances)
}

export async function checkHealth(): Promise<true> {
  await request('/health', isHealth)
  return true
}

export function renameGroup(groupId: string, name: string): Promise<Group> {
  return request(groupPath(groupId), isGroup, { method: 'PUT', body: { name } })
}

export function deleteGroup(groupId: string): Promise<void> {
  return request(groupPath(groupId), isNoContent, { method: 'DELETE' })
}

const participantPath = (groupId: string, participantId: string) =>
  `${participantsPath(groupId)}/${encodeURIComponent(participantId)}`

export function renameParticipant(
  groupId: string,
  participantId: string,
  name: string,
): Promise<Participant> {
  return request(participantPath(groupId, participantId), isParticipant, {
    method: 'PUT',
    body: { name },
  })
}

export function deleteParticipant(groupId: string, participantId: string): Promise<void> {
  return request(participantPath(groupId, participantId), isNoContent, { method: 'DELETE' })
}

const paymentsPath = (groupId: string) => `${groupPath(groupId)}/payments`

export async function listPayments(groupId: string): Promise<Payment[]> {
  return (await request(paymentsPath(groupId), isListOf(isPayment))).items
}

export function createPayment(groupId: string, payment: NewPayment): Promise<Payment> {
  return request(paymentsPath(groupId), isPayment, { method: 'POST', body: payment })
}

export function cancelPayment(groupId: string, paymentId: string): Promise<Payment> {
  return request(`${paymentsPath(groupId)}/${encodeURIComponent(paymentId)}/cancel`, isPayment, {
    method: 'POST',
  })
}
