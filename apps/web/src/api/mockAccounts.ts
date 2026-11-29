// Contas, sessão, limite de tentativas e membros da API simulada, conforme docs/api.md.
// Não simula a conferência de origem. As senhas são fictícias e não são guardadas: fica só um
// resumo simples, que não protege nada (a API real usa Argon2id).
import {
  cleanEmail,
  EMAIL_MAX,
  emailProblem,
  PASSWORD_MAX,
  passwordProblem,
} from '../lib/credentials'
import {
  failure,
  invalid,
  invalidFields,
  json,
  load,
  methodNotAllowed,
  noContent,
  problem,
  readObject,
  save,
  timestamp,
  unknownFields,
  UUID,
  uuid,
} from './mockHttp'
import type { Database, MockStorage } from './mockHttp'
import type { FieldError, Member, User } from './types'

const SESSION_MS = 7 * 24 * 60 * 60 * 1000
const MINUTE = 60 * 1000

function digest(password: string): string {
  let hash = 2166136261
  for (const char of password.normalize('NFC')) {
    hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619)
  }
  return (hash >>> 0).toString(16)
}

/** Janela móvel na memória, como na API: zera quando a página é recarregada. */
export function createLimiter() {
  const attempts = new Map<string, number[]>()
  const recent = (key: string, windowMs: number) =>
    (attempts.get(key) ?? []).filter((time) => time > Date.now() - windowMs)

  return {
    reached: (key: string, max: number, windowMs: number) => recent(key, windowMs).length >= max,
    count: (key: string, windowMs: number) => {
      attempts.set(key, [...recent(key, windowMs), Date.now()])
    },
    clear: (key: string) => void attempts.delete(key),
  }
}

type Limiter = ReturnType<typeof createLimiter>

const tooManyAttempts = () =>
  failure(429, 'too_many_attempts', 'Muitas tentativas. Aguarde e tente de novo.')

const publicUser = ({ id, email, created_at }: User): User => ({ id, email, created_at })

/** A conta da sessão, ou `null` sem sessão válida. */
export function sessionUser(db: Database): User | null {
  if (!db.session || db.session.expires_at <= Date.now()) return null
  const user = db.users.find((item) => item.id === db.session!.user_id)
  return user ? publicUser(user) : null
}

export const notAuthenticated = () =>
  failure(401, 'not_authenticated', 'Entre na sua conta para continuar.')

function addUser(db: Database, email: string, password: string) {
  const user = {
    id: uuid(),
    email,
    password_digest: digest(password),
    created_at: timestamp(db),
  }
  db.users.push(user)
  return user
}

function startSession(db: Database, userId: string) {
  db.session = { user_id: userId, expires_at: Date.now() + SESSION_MS }
}

/** Para os testes: entra com uma conta, criando-a se precisar. */
export function signInMock(
  storage: MockStorage,
  email = 'ana@exemplo.com',
  password = 'frase ficticia para exemplo',
): User {
  const db = load(storage)
  const user = db.users.find((item) => item.email === email) ?? addUser(db, email, password)
  startSession(db, user.id)
  save(storage, db)
  return publicUser(user)
}

/** `email` e `password` presentes e em texto, ou os erros deles. */
function readCredentials(body: unknown) {
  const data = readObject(body)
  if (data instanceof Response) return data

  const errors: FieldError[] = unknownFields(data, ['email', 'password'])
  const text = (field: 'email' | 'password') => {
    const value = data[field]
    if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
      errors.push(problem(field, 'required', 'Campo obrigatório.'))
    } else if (typeof value !== 'string') {
      errors.push(problem(field, 'invalid_type', 'Precisa ser texto.'))
    } else {
      return value
    }
    return ''
  }
  const email = text('email')
  const password = text('password')
  return errors.length > 0 ? invalidFields(errors) : { email, password }
}

export function handleAuth(
  db: Database,
  action: string,
  method: string,
  body: unknown,
  limiter: Limiter,
  persist: () => void,
): Response {
  if (action === 'me') {
    if (method !== 'GET') return methodNotAllowed()
    const user = sessionUser(db)
    return user ? json(200, user) : notAuthenticated()
  }
  if (!['register', 'login', 'logout'].includes(action)) {
    return failure(404, 'not_found', 'Rota não encontrada.')
  }
  if (method !== 'POST') return methodNotAllowed()
  if (action === 'logout') {
    db.session = null
    persist()
    return noContent()
  }

  const credentials = readCredentials(body)
  if (credentials instanceof Response) return credentials
  const email = cleanEmail(credentials.email)
  const password = credentials.password.normalize('NFC')

  if (action === 'register') {
    const errors = [
      ['email', emailProblem(email)] as const,
      ['password', passwordProblem(password)] as const,
    ].flatMap(([field, code]) => (code ? [problem(field, code, 'Valor inválido.')] : []))
    if (errors.length > 0) return invalidFields(errors)

    if (limiter.reached('register', 20, 60 * MINUTE)) return tooManyAttempts()
    limiter.count('register', 60 * MINUTE)
    if (db.users.some((user) => user.email === email)) {
      return failure(409, 'email_taken', 'Já existe uma conta com esse e-mail.')
    }
    const user = addUser(db, email, password)
    startSession(db, user.id)
    persist()
    return json(201, publicUser(user))
  }

  // Login: não aplica as regras do cadastro, só os tamanhos máximos.
  if (email.length > EMAIL_MAX) return invalid('email', 'too_long', 'E-mail longo demais.')
  if ([...password].length > PASSWORD_MAX) {
    return invalid('password', 'too_long', 'Senha longa demais.')
  }
  const key = `login:${email}`
  if (limiter.reached(key, 5, 15 * MINUTE)) return tooManyAttempts()
  const user = db.users.find((item) => item.email === email)
  if (!user || user.password_digest !== digest(password)) {
    limiter.count(key, 15 * MINUTE)
    return failure(401, 'invalid_credentials', 'E-mail ou senha incorretos.')
  }
  limiter.clear(key)
  startSession(db, user.id)
  persist()
  return json(200, publicUser(user))
}

export const roleIn = (db: Database, groupId: string, userId: string) =>
  db.members.find((item) => item.group_id === groupId && item.user_id === userId)?.role

const ownerRequired = () =>
  failure(403, 'owner_required', 'Só o dono do grupo pode fazer isso.')

/** Rotas de membros, com o acesso ao grupo já conferido. */
export function handleMembers(
  db: Database,
  groupId: string,
  rawUserId: string | undefined,
  method: string,
  body: unknown,
  me: User,
  limiter: Limiter,
  persist: () => void,
): Response {
  const owner = roleIn(db, groupId, me.id) === 'owner'
  const view = (member: Database['members'][number]): Member => ({
    user_id: member.user_id,
    email: db.users.find((user) => user.id === member.user_id)!.email,
    role: member.role,
    created_at: member.created_at,
  })

  if (rawUserId) {
    if (method !== 'DELETE') return methodNotAllowed()
    if (!UUID.test(rawUserId)) return invalid('user_id', 'invalid_format', 'Identificador inválido.')
    const userId = rawUserId.toLowerCase()
    if (!owner && userId !== me.id) return ownerRequired()
    const role = roleIn(db, groupId, userId)
    if (!role) return failure(404, 'member_not_found', 'Essa conta não é membro do grupo.')
    if (role === 'owner') {
      return failure(409, 'owner_cannot_leave', 'O dono não pode sair do grupo.')
    }
    db.members = db.members.filter(
      (item) => item.group_id !== groupId || item.user_id !== userId,
    )
    persist()
    return noContent()
  }

  if (method === 'GET') {
    const items = db.members
      .filter((item) => item.group_id === groupId)
      .sort(
        (a, b) =>
          Number(b.role === 'owner') - Number(a.role === 'owner') ||
          a.created_at.localeCompare(b.created_at) ||
          a.user_id.localeCompare(b.user_id),
      )
    return json(200, { items: items.map(view) })
  }
  if (method !== 'POST') return methodNotAllowed()

  const data = readObject(body)
  if (data instanceof Response) return data
  const [unknown] = unknownFields(data, ['email'])
  if (unknown) return invalidFields([unknown])
  if (typeof data.email !== 'string' || !data.email.trim()) {
    return invalid('email', data.email ? 'invalid_type' : 'required', 'Informe o e-mail.')
  }
  const email = cleanEmail(data.email)
  const code = emailProblem(email)
  if (code) return invalid('email', code, 'E-mail inválido.')

  if (!owner) return ownerRequired()
  const key = `member:${me.id}`
  if (limiter.reached(key, 30, 60 * MINUTE)) return tooManyAttempts()
  limiter.count(key, 60 * MINUTE)
  const user = db.users.find((item) => item.email === email)
  if (!user) return failure(404, 'user_not_found', 'Não encontramos conta com esse e-mail.')
  if (roleIn(db, groupId, user.id)) {
    return failure(409, 'already_member', 'Essa conta já tem acesso ao grupo.')
  }
  const member = {
    group_id: groupId,
    user_id: user.id,
    role: 'member' as const,
    created_at: timestamp(db),
  }
  db.members.push(member)
  persist()
  return json(201, view(member))
}
