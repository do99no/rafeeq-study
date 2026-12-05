/**
 * حساب العرض التجريبي (rafeeq-demo): دور مستقل «demo» لمعاينة المنصة من شخص خارجي.
 * - يرى المواد والكتب والدروس والأدوات كلها، ويجرب الاختبارات والبطاقات والمحادثات في بيانات خاصة به
 *   (كل بياناته مقيدة بمعرّفه في الخادم كبقية الحسابات، فلا يرى بيانات الطالبين ولا يكتب فيها).
 * - لا يصل إلى أي مسار /admin (الخادم يشترط دور admin)، ولا يظهر في لوحات المتابعة.
 * - التفعيل والتعطيل وحدود الذكاء الاصطناعي اليومية يحددها المسؤول هنا، وتُفرض في الخادم.
 *   الحساب المعطَّل يُرفض دخوله، وتسقط كل جلساته فوراً، وأي طلب بجلسة قديمة يُرفض (auth.sessionUser).
 */
import { all, dayOf, db, one, run } from './db.mjs'
import { HttpError } from './http.mjs'

export const DEMO = { id: 'rafeeq-demo', name: 'حساب العرض التجريبي' }
/** حدود افتراضية محافظة: تكفي لتجربة المحادثة والشرح دون استنزاف حصة الطالبين المجانية */
export const DEFAULT_LIMITS = { chatPerDay: 20, embedPerDay: 150, maxTokens: 2500, images: false, maxDocs: 40 }
const BOUNDS = { chatPerDay: [0, 200], embedPerDay: [0, 2000], maxTokens: [500, 8000], maxDocs: [5, 200] }

export async function configOf(DB) {
  const r = await one(DB, 'SELECT enabled, limits, updated FROM demo_config WHERE id = ?', DEMO.id)
  return { enabled: !!r?.enabled, limits: { ...DEFAULT_LIMITS, ...(r ? JSON.parse(r.limits) : {}) }, updated: r?.updated ?? null }
}

function cleanLimits(x, cur) {
  const out = { ...cur }
  for (const [k, [lo, hi]] of Object.entries(BOUNDS)) if (x?.[k] !== undefined) {
    const n = Number(x[k])
    if (!Number.isInteger(n) || n < lo || n > hi) throw new HttpError(400, 'bad_request')
    out[k] = n
  }
  if (x?.images !== undefined) out.images = x.images === true
  return out
}

const audit = (DB, admin, action) => run(DB, 'INSERT INTO admin_audit (at, admin_id, action) VALUES (?, ?, ?)', Date.now(), admin.id, action)

/** ينهي كل جلسات حساب العرض ويغلق سجلاتها */
async function revokeAll(DB, why) {
  const now = Date.now()
  await DB.batch([
    DB.prepare('UPDATE login_log SET logout_at = ?, end_reason = ? WHERE user_id = ? AND logout_at IS NULL').bind(now, why, DEMO.id),
    DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(DEMO.id),
  ])
}

/** يُنشئ الحساب إن لم يوجد (معطلاً حتى تُحدد كلمة مروره) */
async function ensure(DB) {
  const now = Date.now()
  await DB.batch([
    DB.prepare("INSERT OR IGNORE INTO users (id, role, name, created) VALUES (?, 'demo', ?, ?)").bind(DEMO.id, DEMO.name, now),
    DB.prepare('INSERT OR IGNORE INTO demo_config (id, enabled, limits, updated) VALUES (?, 0, ?, ?)').bind(DEMO.id, JSON.stringify(DEFAULT_LIMITS), now),
  ])
}

// ===== المسؤول (كل دالة تتحقق من دور admin بنفسها) =====

export async function adminView(request, env, requireUser) {
  await requireUser(request, env, 'admin')
  const DB = await db(env)
  const u = await one(DB, 'SELECT id, role, name, hash IS NOT NULL AS ready, pw_at, created, locked_until FROM users WHERE id = ?', DEMO.id)
  if (!u) return { exists: false, id: DEMO.id, limits: DEFAULT_LIMITS }
  const cfg = await configOf(DB)
  const now = Date.now()
  const [login, sessions, lastSeen, log, usage, docs] = await Promise.all([
    one(DB, 'SELECT last, n FROM logins WHERE user_id = ?', DEMO.id),
    one(DB, 'SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires > ?', DEMO.id, now),
    one(DB, 'SELECT MAX(last_seen) AS at FROM login_log WHERE user_id = ?', DEMO.id),
    all(DB, 'SELECT login_at, logout_at, last_seen, end_reason FROM login_log WHERE user_id = ? ORDER BY id DESC LIMIT 10', DEMO.id),
    all(DB, 'SELECT day, kind, n FROM demo_usage WHERE day >= ? ORDER BY day DESC', dayOf(now - 6 * 86400_000)),
    one(DB, 'SELECT COUNT(*) AS n, COALESCE(SUM(length(json)), 0) AS size FROM docs WHERE user_id = ?', DEMO.id),
  ])
  return {
    exists: true, id: DEMO.id, name: u.name, role: u.role, ready: !!u.ready, enabled: cfg.enabled, limits: cfg.limits,
    pwAt: u.pw_at, created: u.created, lockedUntil: u.locked_until > now ? u.locked_until : null,
    lastLogin: login?.last ?? null, logins: login?.n ?? 0, activeSessions: sessions?.n ?? 0, lastSeen: lastSeen?.at ?? null,
    log, usage, today: dayOf(now), docs: docs?.n ?? 0, docsSize: docs?.size ?? 0,
  }
}

/** PUT /admin/demo: {enabled?, limits?}. التعطيل يسقط كل الجلسات فوراً */
export async function adminPut(request, env, b, requireUser) {
  const admin = await requireUser(request, env, 'admin')
  const DB = await db(env)
  await ensure(DB)
  const cfg = await configOf(DB)
  const limits = b?.limits !== undefined ? cleanLimits(b.limits, cfg.limits) : cfg.limits
  let enabled = cfg.enabled
  if (b?.enabled !== undefined) {
    if (typeof b.enabled !== 'boolean') throw new HttpError(400, 'bad_request')
    // لا تفعيل قبل تحديد كلمة مرور
    if (b.enabled && !(await one(DB, 'SELECT 1 AS x FROM users WHERE id = ? AND hash IS NOT NULL', DEMO.id))) throw new HttpError(409, 'no_password')
    enabled = b.enabled
  }
  await run(DB, 'UPDATE demo_config SET enabled = ?, limits = ?, updated = ? WHERE id = ?', enabled ? 1 : 0, JSON.stringify(limits), Date.now(), DEMO.id)
  if (!enabled) await revokeAll(DB, 'disabled')
  await audit(DB, admin, `demo:${enabled ? 'enabled' : 'disabled'}${b?.limits ? ':limits' : ''}`)
  return { ok: true, enabled, limits }
}

/** POST /admin/demo/revoke: إبطال كل الجلسات دون تعطيل */
export async function adminRevoke(request, env, requireUser) {
  const admin = await requireUser(request, env, 'admin')
  const DB = await db(env)
  await revokeAll(DB, 'revoked')
  await audit(DB, admin, 'demo:revoke')
  return { ok: true }
}

/** POST /admin/demo/reset-data: يمسح بيانات التجربة الخاصة بحساب العرض وحده */
export async function adminResetData(request, env, requireUser) {
  const admin = await requireUser(request, env, 'admin')
  const DB = await db(env)
  await DB.batch(['docs', 'study', 'study_time', 'events', 'plans', 'placement', 'placement_journey', 'presence_day', 'study_credit'].map((t) => DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(DEMO.id)))
  await audit(DB, admin, 'demo:reset-data')
  return { ok: true }
}

/** قبل كلمة المرور: الحساب يجب أن يوجد بدوره المستقل (لا يُحوَّل حساب آخر) */
export async function ensureForPassword(DB) {
  await ensure(DB)
  const u = await one(DB, 'SELECT role FROM users WHERE id = ?', DEMO.id)
  if (u?.role !== 'demo') throw new HttpError(409, 'bad_role')
}

// ===== فرض الحدود على طلبات حساب العرض =====

/** يُستدعى لكل طلب ذكاء اصطناعي من حساب العرض قبل تنفيذه: يرفض ما تجاوز الحد اليومي ويقيّد الطلب */
export async function charge(env, path, b) {
  const DB = await db(env)
  const { enabled, limits } = await configOf(DB)
  if (!enabled) throw new HttpError(401, 'session')
  const kind = path === '/chat' ? 'chat' : path === '/embed' ? 'embed' : null
  if (!kind) throw new HttpError(403, 'demo_forbidden')
  const cap = kind === 'chat' ? limits.chatPerDay : limits.embedPerDay
  const day = dayOf(Date.now())
  const used = (await one(DB, 'SELECT n FROM demo_usage WHERE day = ? AND kind = ?', day, kind))?.n ?? 0
  if (used >= cap) throw new HttpError(429, 'demo_limit', { kind, cap })
  if (kind === 'chat') {
    if (!limits.images && Array.isArray(b?.messages) && b.messages.some((m) => Array.isArray(m?.images) && m.images.length)) throw new HttpError(403, 'demo_images')
    // لا اختبار احتياطي ولا نماذج المسؤول، وحد أقصى للطول
    b.maxTokens = Math.min(Number(b.maxTokens) || limits.maxTokens, limits.maxTokens)
    delete b.testFallback
    delete b.mainOnly
  }
  await run(DB, 'INSERT INTO demo_usage (day, kind, n) VALUES (?, ?, 1) ON CONFLICT(day, kind) DO UPDATE SET n = n + 1', day, kind)
  await run(DB, 'DELETE FROM demo_usage WHERE day < ?', dayOf(Date.now() - 30 * 86400_000))
}

/** عدد مستندات البيانات المسموح لحساب العرض (حماية مساحة القاعدة) */
export async function docsAllowed(DB, key) {
  const { limits } = await configOf(DB)
  const has = await one(DB, 'SELECT 1 AS x FROM docs WHERE user_id = ? AND key = ?', DEMO.id, key)
  if (has) return
  const n = (await one(DB, 'SELECT COUNT(*) AS n FROM docs WHERE user_id = ?', DEMO.id))?.n ?? 0
  if (n >= limits.maxDocs) throw new HttpError(429, 'demo_limit', { kind: 'docs', cap: limits.maxDocs })
}
