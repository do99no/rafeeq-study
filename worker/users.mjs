/**
 * إدارة المستخدمين (للمسؤول وحده؛ كل دالة تشترط دور admin في الخادم).
 * - الحسابات: إنشاء بكلمة مرور مؤقتة (تُشتق في متصفح المسؤول فلا تصل إلى الخادم)، تفعيل/تعطيل/أرشفة،
 *   إعادة تعيين كلمة المرور مع خيار تغييرها إجبارياً عند الدخول، إبطال الجلسات، المواد المسموحة، المجموعات.
 * - الحذف: لحساب مؤرشف فقط، بتأكيد صريح، بعد نسخة احتياطية لبياناته. لا يُحذف حساب محمي ولا آخر مسؤول.
 * - كل عملية تُسجَّل في audit_log دون أي كلمة مرور أو مفتاح.
 */
import { requireUser, setPassword, STUDENTS, TESTERS } from './auth.mjs'
import { snapshot } from './data.mjs'
import { all, dayOf, db, one, run } from './db.mjs'
import { DEMO } from './demo.mjs'
import { HttpError, isText } from './http.mjs'
import { SUBJECTS, subjectsFor } from './placement.mjs'

const ID = /^[a-z][a-z0-9_-]{2,31}$/
const ROLES = ['student', 'admin']
const STATUS = ['active', 'disabled', 'archived']
/** حسابات لا تُحذف ولا يتغير دورها: المسؤول الأصلي والطالبان وحساب العرض */
const PROTECTED = new Set(['admin', ...STUDENTS.map((s) => s.id), DEMO.id])
const B64 = (s, n) => typeof s === 'string' && /^[A-Za-z0-9_-]+$/.test(s) && s.length >= n && s.length <= n + 4

export async function audit(DB, admin, action, target = null, detail = null) {
  await run(DB, 'INSERT INTO audit_log (at, admin_id, action, target, detail) VALUES (?, ?, ?, ?, ?)', Date.now(), admin.id, action, target, detail === null ? null : typeof detail === 'string' ? detail : JSON.stringify(detail))
}

async function admin(request, env) {
  const u = await requireUser(request, env, 'admin')
  return { me: u, DB: await db(env) }
}

const cleanSubjects = (x) => {
  if (x === null) return null
  if (!Array.isArray(x) || !x.every((s) => SUBJECTS.includes(s))) throw new HttpError(400, 'bad_request')
  return SUBJECTS.filter((s) => x.includes(s))
}

async function metaOf(DB, id) {
  return (await one(DB, 'SELECT * FROM user_meta WHERE user_id = ?', id)) ?? null
}
async function upsertMeta(DB, id, patch) {
  const cur = (await metaOf(DB, id)) ?? { status: 'active', subjects: null, must_change: 0, created_by: null, note: null }
  const m = { ...cur, ...patch }
  await run(DB, 'INSERT INTO user_meta (user_id, status, subjects, must_change, created_by, note, updated) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET status = excluded.status, subjects = excluded.subjects, must_change = excluded.must_change, note = excluded.note, updated = excluded.updated', id, m.status, m.subjects, m.must_change ? 1 : 0, m.created_by, m.note, Date.now())
}
async function activeAdmins(DB) {
  return (await one(DB, "SELECT COUNT(*) AS n FROM users u LEFT JOIN user_meta m ON m.user_id = u.id WHERE u.role = 'admin' AND u.hash IS NOT NULL AND COALESCE(m.status, 'active') = 'active'"))?.n ?? 0
}
async function revoke(DB, id, why) {
  const now = Date.now()
  await DB.batch([
    DB.prepare('UPDATE login_log SET logout_at = ?, end_reason = ? WHERE user_id = ? AND logout_at IS NULL').bind(now, why, id),
    DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
  ])
}
async function userOr404(DB, id) {
  if (!isText(id, 40)) throw new HttpError(400, 'bad_request')
  const u = await one(DB, 'SELECT id, role, name, hash IS NOT NULL AS ready, pw_at, created, locked_until FROM users WHERE id = ?', id)
  if (!u) throw new HttpError(404, 'not_found')
  return u
}
const kind = (u) => (u.role === 'demo' ? 'demo' : TESTERS.some((t) => t.id === u.id) ? 'tester' : PROTECTED.has(u.id) ? 'core' : 'custom')

/** GET /admin/users: كل الحسابات مع حالتها وآخر نشاط ومجموعاتها (دون أي سر) */
export async function list(request, env) {
  const { DB } = await admin(request, env)
  const now = Date.now()
  const users = await all(DB, `SELECT u.id, u.role, u.name, u.hash IS NOT NULL AS ready, u.pw_at, u.created, u.locked_until, m.status, m.subjects, m.must_change, m.note,
      l.last AS last_login, l.n AS logins,
      (SELECT MAX(last_seen) FROM login_log g WHERE g.user_id = u.id) AS last_seen,
      (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires > ?) AS sessions,
      (SELECT COALESCE(SUM(active_ms), 0) FROM study_time t WHERE t.user_id = u.id AND t.day >= ?) AS study7
    FROM users u LEFT JOIN user_meta m ON m.user_id = u.id LEFT JOIN logins l ON l.user_id = u.id ORDER BY u.role, u.created`, now, dayOf(now - 6 * 86400_000))
  const members = await all(DB, 'SELECT group_id, user_id FROM group_members')
  const groups = await all(DB, 'SELECT id, name, created FROM groups ORDER BY name')
  return {
    subjects: SUBJECTS,
    groups: groups.map((g) => ({ ...g, members: members.filter((m) => m.group_id === g.id).map((m) => m.user_id) })),
    users: users.map((u) => ({
      id: u.id, role: u.role, name: u.name, ready: !!u.ready, kind: kind(u), protected: PROTECTED.has(u.id),
      status: u.role === 'demo' ? null : (u.status ?? 'active'), mustChange: !!u.must_change, note: u.note ?? '',
      subjects: u.subjects ? JSON.parse(u.subjects) : null, defaultSubjects: u.role === 'admin' ? SUBJECTS : subjectsFor(u.id),
      created: u.created, pwAt: u.pw_at, lockedUntil: u.locked_until > now ? u.locked_until : null,
      lastLogin: u.last_login ?? null, logins: u.logins ?? 0, lastSeen: u.last_seen ?? null, sessions: u.sessions, study7: u.study7,
      groups: members.filter((m) => m.user_id === u.id).map((m) => m.group_id),
    })),
  }
}

/** GET /admin/users/<id>: سجل الدخول وملخص الاستخدام الدراسي (أرقام فقط، لا محادثات) */
export async function detail(request, env, id) {
  const { DB } = await admin(request, env)
  const u = await userOr404(DB, id)
  const now = Date.now()
  const [log, days, subjects, docs, events] = await Promise.all([
    all(DB, 'SELECT login_at, logout_at, last_seen, end_reason, approx_login FROM login_log WHERE user_id = ? ORDER BY id DESC LIMIT 20', id),
    all(DB, 'SELECT day, SUM(active_ms) AS ms FROM study_time WHERE user_id = ? AND day >= ? GROUP BY day ORDER BY day DESC', id, dayOf(now - 13 * 86400_000)),
    all(DB, 'SELECT subject, SUM(active_ms) AS ms FROM study_time WHERE user_id = ? AND day >= ? GROUP BY subject ORDER BY ms DESC', id, dayOf(now - 29 * 86400_000)),
    one(DB, 'SELECT COUNT(*) AS n, COALESCE(SUM(length(json)), 0) AS size FROM docs WHERE user_id = ?', id),
    all(DB, "SELECT type, COUNT(*) AS n FROM events WHERE user_id = ? AND at >= ? GROUP BY type ORDER BY n DESC", id, now - 30 * 86400_000),
  ])
  return { id: u.id, role: u.role, log, days, subjects, docs: docs?.n ?? 0, docsSize: docs?.size ?? 0, events }
}

/** POST /admin/users: {id, name, role, subjects?, mustChange, salt, proof, note?} */
export async function create(request, env, b) {
  const { me, DB } = await admin(request, env)
  if (!ID.test(b?.id ?? '') || PROTECTED.has(b.id) || TESTERS.some((t) => t.id === b.id)) throw new HttpError(400, 'bad_id')
  if (!isText(b.name, 60) || !ROLES.includes(b.role) || !B64(b.salt, 22) || !B64(b.proof, 43)) throw new HttpError(400, 'bad_request')
  if (await one(DB, 'SELECT id FROM users WHERE id = ?', b.id)) throw new HttpError(409, 'exists')
  const subjects = b.role === 'admin' || b.subjects === undefined ? null : cleanSubjects(b.subjects)
  const now = Date.now()
  await run(DB, 'INSERT INTO users (id, role, name, created) VALUES (?, ?, ?, ?)', b.id, b.role, b.name.trim(), now)
  await setPassword(DB, b.id, { salt: b.salt, proof: b.proof }, env)
  await upsertMeta(DB, b.id, { status: 'active', subjects: subjects ? JSON.stringify(subjects) : null, must_change: b.mustChange !== false, created_by: me.id, note: isText(b.note, 300) ? b.note : null })
  await audit(DB, me, 'user:create', b.id, { role: b.role, subjects, mustChange: b.mustChange !== false })
  return { ok: true, id: b.id }
}

/** PATCH /admin/users/<id>: {name?, role?, subjects? (مصفوفة، أو null للقاعدة الأصلية), groups?, note?} */
export async function patch(request, env, id, b) {
  const { me, DB } = await admin(request, env)
  const u = await userOr404(DB, id)
  const changes = {}
  if (b.name !== undefined) {
    if (!isText(b.name, 60)) throw new HttpError(400, 'bad_request')
    await run(DB, 'UPDATE users SET name = ? WHERE id = ?', b.name.trim(), id)
    changes.name = b.name.trim()
  }
  if (b.role !== undefined && b.role !== u.role) {
    if (!ROLES.includes(b.role) || PROTECTED.has(id) || u.role === 'demo') throw new HttpError(400, 'protected')
    if (u.role === 'admin' && (await activeAdmins(DB)) <= 1) throw new HttpError(409, 'last_admin')
    await run(DB, 'UPDATE users SET role = ? WHERE id = ?', b.role, id)
    // تغيير الدور ينهي الجلسات كي لا تبقى صلاحية قديمة
    await revoke(DB, id, 'role')
    changes.role = b.role
  }
  if (b.subjects !== undefined) {
    if (u.role === 'admin') throw new HttpError(400, 'bad_request')
    const s = cleanSubjects(b.subjects)
    await upsertMeta(DB, id, { subjects: s ? JSON.stringify(s) : null })
    changes.subjects = s
  }
  if (b.note !== undefined) {
    if (b.note !== '' && !isText(b.note, 300)) throw new HttpError(400, 'bad_request')
    await upsertMeta(DB, id, { note: b.note || null })
  }
  if (b.groups !== undefined) {
    if (!Array.isArray(b.groups) || b.groups.length > 50 || !b.groups.every((g) => isText(g, 40))) throw new HttpError(400, 'bad_request')
    const known = new Set((await all(DB, 'SELECT id FROM groups')).map((g) => g.id))
    if (!b.groups.every((g) => known.has(g))) throw new HttpError(400, 'bad_request')
    await DB.batch([DB.prepare('DELETE FROM group_members WHERE user_id = ?').bind(id), ...b.groups.map((g) => DB.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)').bind(g, id))])
    changes.groups = b.groups
  }
  await audit(DB, me, 'user:update', id, changes)
  return { ok: true }
}

/** POST /admin/users/<id>/status: {status: active|disabled|archived}. غير النشط يُبطل كل الجلسات فوراً */
export async function setStatus(request, env, id, b) {
  const { me, DB } = await admin(request, env)
  const u = await userOr404(DB, id)
  if (!STATUS.includes(b?.status) || u.role === 'demo') throw new HttpError(400, 'bad_request')
  if (b.status !== 'active') {
    if (id === me.id) throw new HttpError(409, 'self')
    if (u.role === 'admin' && (await activeAdmins(DB)) <= 1) throw new HttpError(409, 'last_admin')
  }
  await upsertMeta(DB, id, { status: b.status })
  if (b.status !== 'active') await revoke(DB, id, b.status)
  await audit(DB, me, `user:${b.status}`, id)
  return { ok: true }
}

/** POST /admin/users/<id>/password: {salt, proof, mustChange}. تنتهي كل جلسات الحساب */
export async function resetPassword(request, env, id, b) {
  const { me, DB } = await admin(request, env)
  const u = await userOr404(DB, id)
  if (u.role === 'demo') throw new HttpError(400, 'use_demo_panel')
  if (!B64(b?.salt, 22) || !B64(b?.proof, 43)) throw new HttpError(400, 'bad_request')
  await setPassword(DB, id, { salt: b.salt, proof: b.proof }, env)
  // المسؤول نفسه لا يُجبر على تغيير كلمته من هنا
  await upsertMeta(DB, id, { must_change: id !== me.id && b.mustChange === true })
  await audit(DB, me, 'user:password-reset', id, { mustChange: id !== me.id && b.mustChange === true })
  return { ok: true }
}

export async function revokeSessions(request, env, id) {
  const { me, DB } = await admin(request, env)
  await userOr404(DB, id)
  if (id === me.id) throw new HttpError(409, 'self')
  await revoke(DB, id, 'revoked')
  await audit(DB, me, 'user:revoke', id)
  return { ok: true }
}

/** DELETE /admin/users/<id>: {confirm: id, purge?}. لمؤرشف فقط؛ نسخة احتياطية للبيانات أولاً (تبقى 30 يوماً) */
export async function remove(request, env, id, b) {
  const { me, DB } = await admin(request, env)
  const u = await userOr404(DB, id)
  if (PROTECTED.has(id) || TESTERS.some((t) => t.id === id) || id === me.id) throw new HttpError(409, 'protected')
  if (b?.confirm !== id) throw new HttpError(400, 'confirm')
  if ((await metaOf(DB, id))?.status !== 'archived') throw new HttpError(409, 'archive_first')
  if (u.role === 'admin' && (await activeAdmins(DB)) <= 1) throw new HttpError(409, 'last_admin')
  const backup = await snapshot(DB, id, 'before-delete')
  const purge = b.purge === true
  await DB.batch([
    DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    DB.prepare('DELETE FROM users WHERE id = ?').bind(id),
    DB.prepare('DELETE FROM user_meta WHERE user_id = ?').bind(id),
    DB.prepare('DELETE FROM group_members WHERE user_id = ?').bind(id),
    DB.prepare("DELETE FROM content_targets WHERE kind = 'user' AND target = ?").bind(id),
    DB.prepare('DELETE FROM logins WHERE user_id = ?').bind(id),
    // السجلات التعليمية تبقى ما لم يُطلب المسح النهائي صراحة (والنسخة الاحتياطية تحفظها 30 يوماً)
    ...(purge ? ['docs', 'study', 'study_time', 'events', 'plans', 'placement', 'placement_journey', 'presence_day', 'study_credit', 'qprogress'].map((t) => DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(id)) : []),
  ])
  await audit(DB, me, 'user:delete', id, { purge, backup })
  return { ok: true, backup }
}

// ===== المجموعات =====
const GID = /^[a-z0-9_-]{2,40}$/
export async function saveGroup(request, env, b) {
  const { me, DB } = await admin(request, env)
  if (!isText(b?.name, 60)) throw new HttpError(400, 'bad_request')
  const id = b.id ?? `g-${Date.now().toString(36)}`
  if (!GID.test(id)) throw new HttpError(400, 'bad_request')
  const exists = await one(DB, 'SELECT id FROM groups WHERE id = ?', id)
  if (exists) await run(DB, 'UPDATE groups SET name = ? WHERE id = ?', b.name.trim(), id)
  else await run(DB, 'INSERT INTO groups (id, name, created) VALUES (?, ?, ?)', id, b.name.trim(), Date.now())
  if (b.members !== undefined) {
    if (!Array.isArray(b.members) || b.members.length > 200 || !b.members.every((m) => isText(m, 40))) throw new HttpError(400, 'bad_request')
    const known = new Set((await all(DB, 'SELECT id FROM users')).map((u) => u.id))
    const members = b.members.filter((m) => known.has(m))
    await DB.batch([DB.prepare('DELETE FROM group_members WHERE group_id = ?').bind(id), ...members.map((m) => DB.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)').bind(id, m))])
  }
  await audit(DB, me, exists ? 'group:update' : 'group:create', id, { name: b.name.trim(), members: b.members })
  return { ok: true, id }
}
export async function deleteGroup(request, env, id) {
  const { me, DB } = await admin(request, env)
  if (!GID.test(id)) throw new HttpError(400, 'bad_request')
  await DB.batch([
    DB.prepare('DELETE FROM groups WHERE id = ?').bind(id),
    DB.prepare('DELETE FROM group_members WHERE group_id = ?').bind(id),
    // التخصيص يُزال، والمحتوى نفسه يبقى
    DB.prepare("DELETE FROM content_targets WHERE kind = 'group' AND target = ?").bind(id),
  ])
  await audit(DB, me, 'group:delete', id)
  return { ok: true }
}

/** GET /admin/audit: آخر 300 عملية إدارية */
export async function auditLog(request, env, url) {
  const { DB } = await admin(request, env)
  const target = url.searchParams.get('target')
  const rows = target && isText(target, 60)
    ? await all(DB, 'SELECT * FROM audit_log WHERE target = ? ORDER BY id DESC LIMIT 300', target)
    : await all(DB, 'SELECT * FROM audit_log ORDER BY id DESC LIMIT 300')
  return { log: rows }
}
