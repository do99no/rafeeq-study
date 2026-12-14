/**
 * المحتوى الإضافي: يكتبه المسؤول من لوحته دون تعديل الكود، ويُتاح لمن خُصص له فقط.
 * - مستقل عن الدروس والكتب الأصلية (جداول content و content_targets)، فلا يغيّر المنهج الأساسي.
 * - الجمهور: الكل، أو مستخدم، أو مجموعة، أو دور (student / demo). مع مادة اختيارية تخضع لصلاحيات المستخدم الأصلية.
 * - الإتاحة تُحسب عند كل طلب: منشور + حلّ تاريخ النشر + لم ينتهِ تاريخ الانتهاء. لا Cron ولا خدمة إضافية.
 * - النص يُخزَّن نصاً خاماً (تنسيق مبسط) ويُعرض في الواجهة دون أي HTML، فلا مجال لـ XSS.
 * - الملفات في Workers KV (المخزن نفسه المستخدم لأوراق الامتحانات)، ولا تُعطى إلا بعد التحقق من الصلاحية.
 * - كل إنشاء وتعديل ونشر وأرشفة وحذف يُسجَّل في content_history و audit_log.
 */
import { requireUser } from './auth.mjs'
import { all, db, one, run } from './db.mjs'
import { HttpError, isText } from './http.mjs'
import { allowedOf, SUBJECTS } from './placement.mjs'
import { audit } from './users.mjs'

export const TYPES = ['lesson', 'pdf', 'book', 'video', 'link', 'summary', 'mindmap', 'cards', 'quiz', 'worksheet', 'review', 'announcement', 'enrichment']
const STATUS = ['draft', 'published', 'hidden', 'archived']
const TARGET_KINDS = ['all', 'user', 'group', 'role']
const ROLES = ['student', 'demo']
const MAX_BODY = 200_000
const MAX_FILE = 20 * 1024 * 1024
const MAX_COVER = 1024 * 1024
/** أنواع الملفات المسموحة (الامتداد ← النوع)؛ أي شيء آخر يُرفض */
const FILES = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'video/mp4', txt: 'text/plain; charset=utf-8',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
const COVERS = ['png', 'jpg', 'jpeg', 'webp']
const ID = /^c-[a-z0-9]{6,20}$/
const kvKey = (id, what) => `content/${id}/${what}`

const safeUrl = (s) => {
  if (s === null || s === '') return null
  if (!isText(s, 2000)) throw new HttpError(400, 'bad_link')
  let u
  try {
    u = new URL(s)
  } catch {
    throw new HttpError(400, 'bad_link')
  }
  if (u.protocol !== 'https:') throw new HttpError(400, 'bad_link')
  return u.href
}
const ms = (x) => (x === null || x === undefined || x === '' ? null : Number.isFinite(Number(x)) && Number(x) > 0 ? Math.round(Number(x)) : (() => { throw new HttpError(400, 'bad_date') })())

async function groupsOf(DB, uid) {
  return new Set((await all(DB, 'SELECT group_id FROM group_members WHERE user_id = ?', uid)).map((r) => r.group_id))
}
/** هل يرى هذا المستخدم هذا المحتوى؟ (المسؤول يرى كل شيء) */
function visible(c, targets, u, groups, now) {
  if (u.role === 'admin') return true
  if (c.status !== 'published') return false
  if (c.publish_at && c.publish_at > now) return false
  if (c.expire_at && c.expire_at <= now) return false
  if (c.subject && !allowedOf(u).includes(c.subject)) return false
  return targets.some((t) => t.kind === 'all' || (t.kind === 'user' && t.target === u.id) || (t.kind === 'role' && t.target === u.role) || (t.kind === 'group' && groups.has(t.target)))
}
const pub = (c, extra = {}) => ({
  id: c.id, type: c.type, title: c.title, description: c.description, subject: c.subject, bookId: c.book_id, sectionId: c.section_id, lesson: c.lesson,
  link: c.link, file: c.file ? JSON.parse(c.file) : null, cover: !!c.cover, author: c.author, updated: c.updated, publishAt: c.publish_at, expireAt: c.expire_at, ...extra,
})

async function targetsMap(DB) {
  const m = new Map()
  for (const t of await all(DB, 'SELECT content_id, kind, target FROM content_targets')) {
    if (!m.has(t.content_id)) m.set(t.content_id, [])
    m.get(t.content_id).push({ kind: t.kind, target: t.target })
  }
  return m
}

/** يرجع المحتوى إن كان مرئياً لهذا المستخدم، وإلا 404 (لا يكشف وجوده) */
async function readable(DB, u, id) {
  if (!ID.test(id)) throw new HttpError(404, 'not_found')
  const c = await one(DB, 'SELECT * FROM content WHERE id = ?', id)
  if (!c) throw new HttpError(404, 'not_found')
  const targets = await all(DB, 'SELECT kind, target FROM content_targets WHERE content_id = ?', id)
  if (!visible(c, targets, u, await groupsOf(DB, u.id), Date.now())) throw new HttpError(404, 'not_found')
  return c
}

// ===== الطالب (وكل مستخدم بجلسة) =====

/** GET /content: قائمة ما يُتاح لي (دون النص الكامل) */
export async function mine(request, env) {
  const u = await requireUser(request, env)
  const DB = await db(env)
  const now = Date.now()
  const rows = await all(DB, "SELECT id, type, title, description, subject, book_id, section_id, lesson, link, file, cover, author, status, publish_at, expire_at, updated FROM content WHERE status = 'published' ORDER BY updated DESC LIMIT 500")
  const tm = await targetsMap(DB)
  const groups = await groupsOf(DB, u.id)
  return { items: rows.filter((c) => visible(c, tm.get(c.id) ?? [], u, groups, now)).map((c) => pub(c)), at: now }
}

/** GET /content/<id>: المحتوى كاملاً بعد التحقق من الصلاحية */
export async function get(request, env, id) {
  const u = await requireUser(request, env)
  const DB = await db(env)
  const c = await readable(DB, u, id)
  return { item: pub(c, { body: c.body, ...(u.role === 'admin' ? { status: c.status } : {}) }) }
}

/** GET /content/<id>/file | cover: الملف بعد التحقق من الصلاحية، بلا رابط عام */
export async function file(request, env, id, what) {
  const u = await requireUser(request, env)
  const DB = await db(env)
  const c = await readable(DB, u, id)
  if (!env.EXAMS) throw new HttpError(503, 'no_storage')
  const meta = what === 'cover' ? (c.cover ? JSON.parse(c.cover) : null) : c.file ? JSON.parse(c.file) : null
  if (!meta) throw new HttpError(404, 'not_found')
  const buf = await env.EXAMS.get(kvKey(id, what), 'arrayBuffer')
  if (!buf) throw new HttpError(404, 'not_found')
  const name = encodeURIComponent(meta.name ?? 'file')
  return new Response(buf, {
    headers: {
      'content-type': FILES[meta.ext] ?? 'application/octet-stream',
      'content-disposition': `${['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'mp3', 'm4a', 'mp4', 'txt'].includes(meta.ext) ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`,
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'cache-control': 'private, no-store',
    },
  })
}

// ===== المسؤول =====

async function admin(request, env) {
  return { me: await requireUser(request, env, 'admin'), DB: await db(env) }
}
async function history(DB, me, id, action) {
  const c = await one(DB, 'SELECT * FROM content WHERE id = ?', id)
  const targets = await all(DB, 'SELECT kind, target FROM content_targets WHERE content_id = ?', id)
  await run(DB, 'INSERT INTO content_history (content_id, at, admin_id, action, snapshot) VALUES (?, ?, ?, ?, ?)', id, Date.now(), me.id, action, JSON.stringify({ ...c, body: c?.body?.slice(0, 50_000), targets }))
  await audit(DB, me, `content:${action}`, id, { title: c?.title, status: c?.status })
}

/** GET /admin/content: كل المحتوى مع جمهوره */
export async function adminList(request, env) {
  const { DB } = await admin(request, env)
  const rows = await all(DB, 'SELECT id, type, title, description, subject, book_id, section_id, lesson, link, file, cover, author, status, publish_at, expire_at, created_by, created, updated_by, updated, published_by, published_at, length(body) AS body_len FROM content ORDER BY updated DESC')
  const tm = await targetsMap(DB)
  return { types: TYPES, subjects: SUBJECTS, items: rows.map((c) => ({ ...pub(c), status: c.status, createdBy: c.created_by, created: c.created, updatedBy: c.updated_by, publishedBy: c.published_by, publishedAt: c.published_at, bodyLen: c.body_len, targets: tm.get(c.id) ?? [] })) }
}

function fieldsOf(b, cur = {}) {
  const f = { ...cur }
  if (b.type !== undefined) { if (!TYPES.includes(b.type)) throw new HttpError(400, 'bad_type'); f.type = b.type }
  if (b.title !== undefined) { if (!isText(b.title?.trim(), 200)) throw new HttpError(400, 'bad_title'); f.title = b.title.trim() }
  if (b.description !== undefined) { if (typeof b.description !== 'string' || b.description.length > 1000) throw new HttpError(400, 'bad_request'); f.description = b.description }
  if (b.subject !== undefined) { if (b.subject !== null && !SUBJECTS.includes(b.subject)) throw new HttpError(400, 'bad_subject'); f.subject = b.subject }
  for (const [k, col, max] of [['bookId', 'book_id', 80], ['sectionId', 'section_id', 80], ['lesson', 'lesson', 200], ['author', 'author', 80]])
    if (b[k] !== undefined) { if (b[k] !== null && b[k] !== '' && !isText(b[k], max)) throw new HttpError(400, 'bad_request'); f[col] = b[k] || (col === 'author' ? '' : null) }
  if (b.body !== undefined) { if (typeof b.body !== 'string' || b.body.length > MAX_BODY) throw new HttpError(400, 'too_large'); f.body = b.body }
  if (b.link !== undefined) f.link = safeUrl(b.link)
  if (b.publishAt !== undefined) f.publish_at = ms(b.publishAt)
  if (b.expireAt !== undefined) f.expire_at = ms(b.expireAt)
  if (f.publish_at && f.expire_at && f.expire_at <= f.publish_at) throw new HttpError(400, 'bad_date')
  return f
}
/** يتحقق من الجمهور كله قبل أي كتابة (فلا يبقى محتوى ناقص إن رُفض الطلب) */
async function checkTargets(DB, targets) {
  if (!Array.isArray(targets) || targets.length > 300) throw new HttpError(400, 'bad_request')
  const users = new Set((await all(DB, 'SELECT id FROM users')).map((u) => u.id))
  const groups = new Set((await all(DB, 'SELECT id FROM groups')).map((g) => g.id))
  for (const t of targets) {
    if (!TARGET_KINDS.includes(t?.kind)) throw new HttpError(400, 'bad_target')
    if (t.kind === 'user' && !users.has(t.target)) throw new HttpError(400, 'bad_target')
    if (t.kind === 'group' && !groups.has(t.target)) throw new HttpError(400, 'bad_target')
    if (t.kind === 'role' && !ROLES.includes(t.target)) throw new HttpError(400, 'bad_target')
  }
}
async function setTargets(DB, id, targets) {
  const uniq = [...new Map(targets.map((t) => [`${t.kind}:${t.kind === 'all' ? '*' : t.target}`, { kind: t.kind, target: t.kind === 'all' ? '*' : t.target }])).values()]
  await DB.batch([DB.prepare('DELETE FROM content_targets WHERE content_id = ?').bind(id), ...uniq.map((t) => DB.prepare('INSERT INTO content_targets (content_id, kind, target) VALUES (?, ?, ?)').bind(id, t.kind, t.target))])
}

/** POST /admin/content: ينشأ مسودة دائماً */
export async function create(request, env, b) {
  const { me, DB } = await admin(request, env)
  const f = fieldsOf(b, { type: 'lesson', description: '', subject: null, book_id: null, section_id: null, lesson: null, body: '', link: null, author: me.name ?? '', publish_at: null, expire_at: null })
  if (!f.title) throw new HttpError(400, 'bad_title')
  if (b.targets !== undefined) await checkTargets(DB, b.targets)
  const id = 'c-' + crypto.getRandomValues(new Uint32Array(2)).reduce((s, x) => s + x.toString(36), '').slice(0, 12)
  const now = Date.now()
  await run(DB, 'INSERT INTO content (id, type, title, description, subject, book_id, section_id, lesson, body, link, author, status, publish_at, expire_at, created_by, created, updated_by, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, f.type, f.title, f.description, f.subject, f.book_id, f.section_id, f.lesson, f.body, f.link, f.author, 'draft', f.publish_at, f.expire_at, me.id, now, me.id, now)
  if (b.targets !== undefined) await setTargets(DB, id, b.targets)
  await history(DB, me, id, 'create')
  return { ok: true, id }
}

/** PUT /admin/content/<id>: تعديل الحقول والجمهور */
export async function update(request, env, id, b) {
  const { me, DB } = await admin(request, env)
  const c = await one(DB, 'SELECT * FROM content WHERE id = ?', id)
  if (!c) throw new HttpError(404, 'not_found')
  const f = fieldsOf(b, c)
  if (b.targets !== undefined) await checkTargets(DB, b.targets)
  await run(DB, 'UPDATE content SET type = ?, title = ?, description = ?, subject = ?, book_id = ?, section_id = ?, lesson = ?, body = ?, link = ?, author = ?, publish_at = ?, expire_at = ?, updated_by = ?, updated = ? WHERE id = ?',
    f.type, f.title, f.description, f.subject, f.book_id, f.section_id, f.lesson, f.body, f.link, f.author, f.publish_at, f.expire_at, me.id, Date.now(), id)
  if (b.targets !== undefined) await setTargets(DB, id, b.targets)
  await history(DB, me, id, b.targets !== undefined ? 'update+audience' : 'update')
  return { ok: true }
}

/** POST /admin/content/<id>/status: {status} مسودة/منشور/مخفي/مؤرشف */
export async function setStatus(request, env, id, b) {
  const { me, DB } = await admin(request, env)
  if (!STATUS.includes(b?.status)) throw new HttpError(400, 'bad_request')
  const c = await one(DB, 'SELECT status FROM content WHERE id = ?', id)
  if (!c) throw new HttpError(404, 'not_found')
  const now = Date.now()
  if (b.status === 'published') await run(DB, 'UPDATE content SET status = ?, published_by = ?, published_at = ?, updated_by = ?, updated = ? WHERE id = ?', b.status, me.id, now, me.id, now, id)
  else await run(DB, 'UPDATE content SET status = ?, updated_by = ?, updated = ? WHERE id = ?', b.status, me.id, now, id)
  await history(DB, me, id, b.status)
  return { ok: true }
}

/** DELETE /admin/content/<id>: {confirm: id}. يحذف المحتوى وملفاته وتخصيصه؛ يبقى أثره في السجل */
export async function remove(request, env, id, b) {
  const { me, DB } = await admin(request, env)
  if (b?.confirm !== id) throw new HttpError(400, 'confirm')
  const c = await one(DB, 'SELECT id FROM content WHERE id = ?', id)
  if (!c) throw new HttpError(404, 'not_found')
  await history(DB, me, id, 'delete')
  await DB.batch([DB.prepare('DELETE FROM content WHERE id = ?').bind(id), DB.prepare('DELETE FROM content_targets WHERE content_id = ?').bind(id)])
  if (env.EXAMS) await Promise.all(['file', 'cover'].map((w) => env.EXAMS.delete(kvKey(id, w)).catch(() => {})))
  return { ok: true }
}

/** PUT /admin/content/<id>/file|cover?name=...: رفع ملف خام (نوع مسموح وحجم محدود) */
export async function upload(request, env, id, what, url) {
  const { me, DB } = await admin(request, env)
  if (!ID.test(id) || !['file', 'cover'].includes(what)) throw new HttpError(400, 'bad_request')
  if (!(await one(DB, 'SELECT id FROM content WHERE id = ?', id))) throw new HttpError(404, 'not_found')
  const name = (url.searchParams.get('name') ?? '').slice(0, 160)
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (!name || !FILES[ext] || (what === 'cover' && !COVERS.includes(ext))) throw new HttpError(400, 'bad_file_type')
  if (!env.EXAMS) throw new HttpError(503, 'no_storage')
  const max = what === 'cover' ? MAX_COVER : MAX_FILE
  if (Number(request.headers.get('content-length')) > max) throw new HttpError(413, 'too_large')
  const buf = await request.arrayBuffer()
  if (!buf.byteLength || buf.byteLength > max) throw new HttpError(413, 'too_large')
  await env.EXAMS.put(kvKey(id, what), buf)
  const meta = JSON.stringify({ name, ext, size: buf.byteLength })
  await run(DB, `UPDATE content SET ${what === 'cover' ? 'cover' : 'file'} = ?, updated_by = ?, updated = ? WHERE id = ?`, meta, me.id, Date.now(), id)
  await history(DB, me, id, `upload:${what}`)
  return { ok: true, file: JSON.parse(meta) }
}
export async function dropFile(request, env, id, what) {
  const { me, DB } = await admin(request, env)
  if (!ID.test(id) || !['file', 'cover'].includes(what)) throw new HttpError(400, 'bad_request')
  if (env.EXAMS) await env.EXAMS.delete(kvKey(id, what)).catch(() => {})
  await run(DB, `UPDATE content SET ${what === 'cover' ? 'cover' : 'file'} = NULL, updated_by = ?, updated = ? WHERE id = ?`, me.id, Date.now(), id)
  await history(DB, me, id, `remove:${what}`)
  return { ok: true }
}

/** GET /admin/content/<id>/history: سجل التعديلات (دون النص الكامل في القائمة) */
export async function historyOf(request, env, id) {
  const { DB } = await admin(request, env)
  const rows = await all(DB, 'SELECT id, at, admin_id, action, snapshot FROM content_history WHERE content_id = ? ORDER BY id DESC LIMIT 100', id)
  return { history: rows.map((r) => { const s = JSON.parse(r.snapshot); return { id: r.id, at: r.at, admin: r.admin_id, action: r.action, title: s?.title, status: s?.status, bodyLen: s?.body?.length ?? 0 } }) }
}
