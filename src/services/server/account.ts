import { useSyncExternalStore } from 'react'
import { getAI } from '../ai/manager'
import { load, remove, save } from '../storage/local'

/**
 * حسابات الطالبين على الخادم. إذا لم يكن الخادم مهيأً للحسابات يبقى رفيق في الوضع المحلي كما كان.
 * الجلسة رمز عشوائي يحفظه هذا الجهاز؛ كلمة المرور لا تُحفظ أبداً.
 */
export interface User {
  id: string
  role: 'student' | 'admin'
  name: string
  /** حساب العرض التجريبي: يُعرض كطالب ببيانات خاصة به، والخادم يفرض دوره المستقل (demo) وحدوده */
  demo?: boolean
  /** المواد المسموحة كما يحددها الخادم */
  subjects?: string[]
  /** كلمة مرور مؤقتة: يجب تغييرها قبل أي شيء آخر */
  mustChange?: boolean
}
export interface Status {
  accounts: boolean
  setup?: boolean
  students?: { id: string; name: string; ready: boolean }[]
}
interface Session {
  token: string
  expires: number
  user: User
}
interface AccountState {
  /** checking: يُفحص الخادم. local: دون حسابات. accounts: الحسابات مفعلة */
  mode: 'checking' | 'local' | 'accounts'
  status: Status | null
  session: Session | null
  /** تعذر الوصول إلى الخادم الآن (يعمل الطالب بما على جهازه) */
  offline: boolean
}

let state: AccountState = {
  mode: 'checking',
  status: load<Status>('accounts'),
  session: load<Session>('session'),
  offline: false,
}
if (state.session && state.session.expires < Date.now()) state.session = null
const listeners = new Set<() => void>()
const set = (patch: Partial<AccountState>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
export const useAccount = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => state,
  )
export const getAccount = () => state
export const sessionToken = () => state.session?.token ?? null
export const currentUser = () => state.session?.user ?? null

const base = () => getAI().config.url.replace(/\/+$/, '')

export class ServerError extends Error {
  constructor(public code: string, public status: number, public extra: Record<string, unknown> = {}) {
    super(code)
  }
}
/** نهاية الجلسة تُبلَّغ إلى من يهمه (مسح بيانات الجهاز) */
const expiredHandlers = new Set<() => void>()
export const onSessionEnd = (f: () => void) => void expiredHandlers.add(f)

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; keepalive?: boolean; signal?: AbortSignal; raw?: string } = {}): Promise<T> {
  const url = base()
  if (!url) throw new ServerError('no_server', 0)
  let res: Response
  try {
    res = await fetch(url + path, {
      method: opts.method ?? (opts.body !== undefined || opts.raw !== undefined ? 'POST' : 'GET'),
      headers: { ...(state.session ? { authorization: `Bearer s:${state.session.token}` } : {}), ...(opts.body !== undefined || opts.raw !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      keepalive: opts.keepalive,
      signal: opts.signal,
      cache: 'no-store',
    })
  } catch (e) {
    if (opts.signal?.aborted) throw e
    if (!state.offline) set({ offline: true })
    throw new ServerError('network', 0)
  }
  if (state.offline) set({ offline: false })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && j.code === 'session' && state.session) endLocal()
    throw new ServerError(j.code ?? 'server', res.status, j)
  }
  return j as T
}

/** ملف ثنائي من الخادم بجلسة الطالب (مثل أوراق الامتحانات المشفرة) */
export async function apiBytes(path: string): Promise<ArrayBuffer> {
  const url = base()
  if (!url) throw new ServerError('no_server', 0)
  const res = await fetch(url + path, { headers: state.session ? { authorization: `Bearer s:${state.session.token}` } : {} })
  if (!res.ok) throw new ServerError('server', res.status)
  return res.arrayBuffer()
}

/** رفع ملف خام (PUT) إلى مسار للمسؤول، مثل مرفقات المحتوى الإضافي */
export async function apiUpload<T = unknown>(path: string, data: Blob): Promise<T> {
  const url = base()
  if (!url) throw new ServerError('no_server', 0)
  const res = await fetch(url + path, { method: 'PUT', headers: { ...(state.session ? { authorization: `Bearer s:${state.session.token}` } : {}), 'content-type': 'application/octet-stream' }, body: data })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new ServerError(j.code ?? 'server', res.status, j)
  return j as T
}

/** يحدد الوضع عند فتح التطبيق. الحالة المحفوظة تسمح بالعمل دون اتصال. */
export async function initAccounts() {
  if (!base()) return set({ mode: state.session ? 'accounts' : 'local' })
  try {
    const s = await api<Status>('/auth/status', { signal: AbortSignal.timeout(8000) })
    save('accounts', s)
    set({ status: s, mode: s.accounts ? 'accounts' : 'local' })
    // جلسة محفوظة: يتأكد الخادم منها
    if (s.accounts && state.session)
      await api<{ user: User & { role: string } }>('/auth/me')
        .then((r) => adoptUser(r.user))
        .catch((e) => e instanceof ServerError && e.status === 401 && endLocal())
  } catch {
    // دون اتصال: الحسابات المعروفة سابقاً تبقى، والجلسة المحفوظة تكفي للدراسة بما على الجهاز
    set({ mode: state.status?.accounts || state.session ? 'accounts' : 'local', offline: true })
  }
}

/**
 * كلمة المرور لا تغادر الجهاز: يُشتق منها في المتصفح برهان PBKDF2-SHA256 (600000 تكرار) بملح الحساب،
 * والخادم يحفظ HMAC فوقه بفلفل سري. هكذا يبقى الدخول ضمن حد المعالج في Cloudflare المجانية دون إضعاف الحماية.
 */
const b64u = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
async function proofOf(password: string, salt: string, iters: number) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits'])
  return b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64u(salt), iterations: iters }, base, 256))
}
/** ملح جديد وبرهان لكلمة مرور جديدة (8 أحرف على الأقل، يُفحص هنا لأن الخادم لا يرى الكلمة) */
export async function newSecret(password: string) {
  if ([...password].length < 8 || password.length > 128) throw new ServerError('weak_password', 400)
  const salt = b64u(crypto.getRandomValues(new Uint8Array(16)))
  return { salt, proof: await proofOf(password, salt, 600_000) }
}
/** برهان كلمة المرور الحالية لحساب: c1، أو الكلمة نفسها لتجزئات المخطط القديم */
async function credOf(id: string, password: string): Promise<{ proof?: string; password?: string }> {
  const s = await api<{ salt: string; iters: number; legacy?: boolean }>('/auth/salt', { body: { id } })
  return s.legacy ? { password } : { proof: await proofOf(password, s.salt, s.iters) }
}

// دور demo من الخادم: الواجهة تعامله كطالب (كل الصلاحيات الحقيقية يفرضها الخادم)
const asUser = (raw: Omit<User, 'role'> & { role: string }): User => (raw.role === 'demo' ? { ...raw, role: 'student', demo: true } : (raw as User))
/** يحدّث بيانات المستخدم في الجلسة المحفوظة (المواد المسموحة وحالة كلمة المرور) */
function adoptUser(raw: Omit<User, 'role'> & { role: string }) {
  if (!state.session || raw.id !== state.session.user.id) return
  const u = asUser(raw)
  const user = { ...state.session.user, name: u.name, subjects: u.subjects, mustChange: !!u.mustChange }
  if (JSON.stringify(user) === JSON.stringify(state.session.user)) return
  const session = { ...state.session, user }
  save('session', session)
  set({ session })
}

export async function login(id: string, password: string) {
  const r = await api<Session & { user: User }>('/auth/login', { body: { id, ...(await credOf(id, password)) } })
  // دور demo من الخادم: الواجهة تعامله كطالب (كل الصلاحيات الحقيقية يفرضها الخادم)
  const session = { token: r.token, expires: r.expires, user: asUser(r.user as User & { role: string }) }
  save('session', session)
  set({ session, mode: 'accounts' })
  // المواد المسموحة من الخادم
  void api<{ user: User & { role: string } }>('/auth/me').then((x) => adoptUser(x.user)).catch(() => {})
  return session.user
}

/** يمسح الجلسة وبيانات الطالب المخزنة على هذا الجهاز */
function endLocal() {
  remove('session')
  set({ session: null })
  expiredHandlers.forEach((f) => f())
}
export async function logout() {
  await api('/auth/logout', { method: 'POST' }).catch(() => {})
  endLocal()
}
export const setupAdmin = async (code: string, password: string) => api('/auth/setup', { body: { code, ...(await newSecret(password)) } })
export async function changePassword(current: string, next: string) {
  const me = state.session?.user.id ?? ''
  const cur = await credOf(me, current)
  const r = await api<{ ok: boolean; token?: string; expires?: number }>('/auth/password', { body: { currentProof: cur.proof, current: cur.password, ...(await newSecret(next)) } })
  // الخادم ينهي الجلسات القديمة ويعطي هذا الجهاز جلسة جديدة
  if (r.token && state.session) {
    const session = { ...state.session, token: r.token, expires: r.expires ?? state.session.expires, user: { ...state.session.user, mustChange: false } }
    save('session', session)
    set({ session })
  }
  return r
}
/** المسؤول يحدد كلمة مرور طالب: تُشتق في متصفح المسؤول ولا تصل إلى الخادم */
export const adminSetPassword = async (userId: string, password: string) => api('/admin/password', { body: { userId, ...(await newSecret(password)) } })
export const refreshStatus = async () => {
  const s = await api<Status>('/auth/status')
  save('accounts', s)
  set({ status: s })
  return s
}
/** رمز المكتبة من الخادم إن أعدّه المسؤول، فلا يكتبه الطالب */
export const serverLibraryCode = () => api<{ library: string | null }>('/auth/me').then((r) => r.library)
