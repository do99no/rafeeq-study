/**
 * بنك الأسئلة والأجوبة: طريقة الدراسة الأساسية للطالب.
 * - الأسئلة مستخرجة مرة واحدة (scripts/build-qbank.mjs) من محتوى الدروس الجاهز في جدول lessons، دون أي ذكاء اصطناعي،
 *   وكل سؤال مرتبط بدرسه وكتابه وصفحته في الكتاب. محتوى الدروس الأصلي لا يتغير.
 * - تقدم كل طالب في جدول مستقل (qprogress) لكل سؤال: لا يختلط طالب بآخر.
 * - صلاحيات المواد تُفرض هنا في كل مسار (القائمة، الدرس، المراجعة، البحث، الروابط المباشرة).
 * - إظهار طرق الدراسة القديمة إعداد إداري قابل للعكس (app_flags)، والمحتوى القديم لا يُحذف.
 */
import { requireUser } from './auth.mjs'
import { all, db, one, run } from './db.mjs'
import { HttpError, isText } from './http.mjs'
import { allowedOf, excludedOf, heldFor, holdKey, SUBJECTS } from './placement.mjs'
import { audit } from './users.mjs'

const ID = /^[A-Za-z0-9_-]{1,80}$/
const QID = /^q[a-z]?-[a-z0-9]{6,24}$/
export const QTYPES = ['mcq', 'tf', 'fill', 'short', 'reason', 'essay', 'problem', 'define', 'list', 'compare', 'explain', 'steps', 'law', 'fix']
const LEVELS = ['easy', 'medium', 'hard']
const RESULTS = ['right', 'wrong', 'review']
/** الإعدادات العامة: legacy = طرق الدراسة القديمة ظاهرة للطلاب، exams = صفحة الامتحانات، extra = المحتوى الإضافي */
export const FLAGS = { legacy: false, exams: false, extra: true }
const DAY = 86400_000
/** فواصل المراجعة بعد كل إجابة صحيحة متتالية */
const GAPS = [1, 3, 7, 16, 35].map((d) => d * DAY)

async function need(env) {
  const DB = await db(env)
  if (!DB) throw new HttpError(503, 'no_db')
  return DB
}
const J = (x, cache) => Response.json(x, { headers: { 'cache-control': cache ?? 'no-store' } })

export async function flagsOf(DB) {
  const rows = await all(DB, 'SELECT key, value FROM app_flags')
  const f = { ...FLAGS }
  for (const r of rows) if (r.key in f) f[r.key] = r.value === '1'
  return f
}

/** الأسئلة كما يراها الطالب (بلا حقول الإدارة) */
const pubQ = (r) => ({
  id: r.id, q: r.q, answer: r.answer, why: r.why || undefined, options: r.options ? JSON.parse(r.options) : undefined,
  type: r.qtype, level: r.level || undefined, page: r.page || undefined, kind: r.kind, origin: r.origin, mine: !!r.for_user || undefined,
  // لم يُحسم التحقق منه في التدقيق العلمي: يُنبَّه الطالب للرجوع إلى الكتاب
  unsure: r.verify === 'review' || undefined,
})
const lessonOf = (r) => ({ b: r.book_id, s: r.section_id, subject: r.subject, book: r.book_title, unit: r.unit, uo: r.unit_ord, lesson: r.lesson, lo: r.lesson_ord, from: r.from_page, to: r.to_page })

/** الأسئلة المرئية لهذا المستخدم: نشطة، عامة أو مخصصة له، في مادة مسموحة، ودرسها غير مخفي */
function visibleSql(u, alias = 'q') {
  const x = excludedOf(u)
  return {
    where: `${alias}.status = 'active' AND (${alias}.for_user IS NULL OR ${alias}.for_user = ?) AND ${alias}.subject NOT IN (${x.map(() => '?').join(',') || "''"}) AND NOT EXISTS (SELECT 1 FROM lessons l WHERE l.book_id = ${alias}.book_id AND l.section_id = ${alias}.section_id AND l.status = 'hidden')`,
    args: [u.id, ...x],
  }
}
/** أسئلة تحديد المستوى المحجوبة عن الطالب حتى تظهر نتيجته */
async function heldSet(DB, u) {
  const h = await heldFor(DB, u)
  return h?.size ? h : null
}

// ===== الطالب =====

/** GET /flags: ما يظهر للطالب من طرق الدراسة */
export async function flags(request, env) {
  await requireUser(request, env)
  return J({ flags: await flagsOf(await need(env)) })
}

/** GET /qbank/tree: المواد ← الكتب ← الوحدات ← الدروس، مع عدد الأسئلة وتقدمي في كل درس */
export async function tree(request, env) {
  const u = await requireUser(request, env)
  const DB = await need(env)
  const x = excludedOf(u)
  const rows = await all(DB, `SELECT k.* FROM qbank_lessons k WHERE k.subject NOT IN (${x.map(() => '?').join(',') || "''"}) AND NOT EXISTS (SELECT 1 FROM lessons l WHERE l.book_id = k.book_id AND l.section_id = k.section_id AND l.status = 'hidden') ORDER BY k.subject, k.book_title, k.unit_ord, k.lesson_ord`, ...x)
  const v = visibleSql(u)
  // عدد الأسئلة العامة محسوب مسبقاً (qbank_lessons.n)؛ ويُضاف إليه ما خصصه المسؤول لهذا الطالب (بالفهرس)، فلا يُقرأ البنك كله
  const own = await all(DB, "SELECT book_id, section_id, COUNT(*) AS n FROM qbank WHERE for_user = ? AND status = 'active' GROUP BY 1, 2", u.id)
  const extraN = new Map(own.map((c) => [`${c.book_id}|${c.section_id}`, c.n]))
  const mine = await all(DB, `SELECT q.book_id, q.section_id, p.state, SUM(p.marked) AS marked, COUNT(*) AS n FROM qprogress p JOIN qbank q ON q.id = p.qid WHERE p.user_id = ? AND ${v.where} GROUP BY 1, 2, 3`, u.id, ...v.args)
  const prog = {}
  for (const m of mine) {
    const k = `${m.book_id}|${m.section_id}`
    prog[k] ??= { right: 0, wrong: 0, review: 0, marked: 0 }
    if (m.state in prog[k]) prog[k][m.state] += m.n
    prog[k].marked += m.marked ?? 0
  }
  const ver = await one(DB, 'SELECT MAX(updated) AS v FROM qbank_lessons')
  return J({
    v: `${(ver?.v ?? 0).toString(36)}.${await holdKey(DB, u)}`,
    subjects: allowedOf(u),
    lessons: rows.map((r) => ({ ...lessonOf(r), n: r.n + (extraN.get(`${r.book_id}|${r.section_id}`) ?? 0) })).filter((l) => l.n > 0),
    progress: prog,
  })
}

async function lessonRow(DB, u, b, s) {
  if (!ID.test(b) || !ID.test(s)) throw new HttpError(404, 'not_found')
  const r = await one(DB, 'SELECT * FROM qbank_lessons WHERE book_id = ? AND section_id = ?', b, s)
  // مادة ممنوعة أو درس مخفي: لا يكشف وجوده
  if (!r || excludedOf(u).includes(r.subject)) throw new HttpError(404, 'not_found')
  const hidden = await one(DB, "SELECT 1 AS x FROM lessons WHERE book_id = ? AND section_id = ? AND status = 'hidden'", b, s)
  if (hidden && u.role !== 'admin') throw new HttpError(404, 'not_found')
  return r
}

/** GET /qbank/lesson/<book>/<section>: أسئلة الدرس (المحتوى فقط؛ يُخزَّن في المتصفح حسب نسخة البنك) */
export async function lesson(request, env, b, s) {
  const u = await requireUser(request, env)
  const DB = await need(env)
  const r = await lessonRow(DB, u, b, s)
  const v = visibleSql(u)
  const held = await heldSet(DB, u)
  const qs = (await all(DB, `SELECT * FROM qbank q WHERE q.book_id = ? AND q.section_id = ? AND ${v.where} ORDER BY q.ord, q.id`, b, s, ...v.args)).filter((q) => !held?.has(q.q))
  const cache = new URL(request.url).searchParams.get('v') ? 'private, max-age=604800' : 'no-store'
  return J({ lesson: lessonOf(r), questions: qs.map(pubQ) }, cache)
}

/** GET /qbank/progress?b=&s=: تقدمي في أسئلة درس (أو كله إن لم يُحدَّد درس) */
export async function progress(request, env) {
  const u = await requireUser(request, env)
  const DB = await need(env)
  const sp = new URL(request.url).searchParams
  const b = sp.get('b'), s = sp.get('s')
  if (b && s && (!ID.test(b) || !ID.test(s))) throw new HttpError(400, 'bad_request')
  const rows = b && s
    ? await all(DB, 'SELECT p.qid, p.state, p.marked, p.attempts, p.last, p.due FROM qprogress p JOIN qbank q ON q.id = p.qid WHERE p.user_id = ? AND q.book_id = ? AND q.section_id = ?', u.id, b, s)
    : await all(DB, 'SELECT qid, state, marked, attempts, last, due FROM qprogress WHERE user_id = ? LIMIT 20000', u.id)
  return J({ progress: Object.fromEntries(rows.map((p) => [p.qid, { state: p.state, marked: !!p.marked, attempts: p.attempts, last: p.last, due: p.due }])) })
}

/** POST /qbank/progress {qid, result?, marked?}: كشف الإجابة وحده لا يُسجَّل إتقاناً؛ التقييم هو الذي يُسجَّل */
export async function record(request, env, body) {
  const u = await requireUser(request, env)
  const DB = await need(env)
  const qid = body?.qid
  if (typeof qid !== 'string' || !QID.test(qid)) throw new HttpError(400, 'bad_request')
  const result = body.result ?? null
  if (result !== null && !RESULTS.includes(result)) throw new HttpError(400, 'bad_request')
  if (body.marked !== undefined && typeof body.marked !== 'boolean') throw new HttpError(400, 'bad_request')
  if (result === null && body.marked === undefined) throw new HttpError(400, 'bad_request')
  // السؤال يجب أن يكون مرئياً لهذا المستخدم (لا تسجيل على سؤال مادة ممنوعة)
  const v = visibleSql(u)
  const q = await one(DB, `SELECT q.id FROM qbank q WHERE q.id = ? AND ${v.where}`, qid, ...v.args)
  if (!q) throw new HttpError(404, 'not_found')
  const now = Date.now()
  const old = await one(DB, 'SELECT * FROM qprogress WHERE user_id = ? AND qid = ?', u.id, qid)
  const p = old ?? { state: 'new', marked: 0, attempts: 0, right_n: 0, wrong_n: 0, streak: 0, last: null, due: null }
  if (result) {
    p.attempts += 1
    p.last = now
    p.state = result
    if (result === 'right') {
      p.right_n += 1
      p.streak += 1
      p.due = now + GAPS[Math.min(p.streak - 1, GAPS.length - 1)]
    } else {
      if (result === 'wrong') p.wrong_n += 1
      p.streak = 0
      p.due = now
    }
  }
  if (body.marked !== undefined) p.marked = body.marked ? 1 : 0
  await run(DB, `INSERT INTO qprogress (user_id, qid, state, marked, attempts, right_n, wrong_n, streak, last, due, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, qid) DO UPDATE SET state = excluded.state, marked = excluded.marked, attempts = excluded.attempts, right_n = excluded.right_n, wrong_n = excluded.wrong_n, streak = excluded.streak, last = excluded.last, due = excluded.due, updated = excluded.updated`,
    u.id, qid, p.state, p.marked, p.attempts, p.right_n, p.wrong_n, p.streak, p.last, p.due, now)
  return J({ ok: true, progress: { state: p.state, marked: !!p.marked, attempts: p.attempts, last: p.last, due: p.due } })
}

/**
 * GET /qbank/review?mode=mistakes|marked|quick&subject=&limit=
 * mistakes: ما أخطأت فيه أو صنفته «يحتاج مراجعة» (الأقدم أولاً)؛ marked: ما وضعت عليه علامة؛
 * quick: مراجعة قصيرة: ما حان موعد مراجعته، ثم أسئلة من دروس بدأتها.
 */
export async function review(request, env) {
  const u = await requireUser(request, env)
  const DB = await need(env)
  const sp = new URL(request.url).searchParams
  const mode = sp.get('mode') ?? 'mistakes'
  const subject = sp.get('subject')
  const limit = Math.min(Math.max(Number(sp.get('limit')) || 10, 1), 60)
  if (!['mistakes', 'marked', 'quick'].includes(mode) || (subject && !SUBJECTS.includes(subject))) throw new HttpError(400, 'bad_request')
  if (subject && excludedOf(u).includes(subject)) throw new HttpError(404, 'not_found')
  const v = visibleSql(u)
  const sub = subject ? ' AND q.subject = ?' : ''
  const sa = subject ? [subject] : []
  const now = Date.now()
  let rows
  if (mode === 'mistakes') rows = await all(DB, `SELECT q.*, p.state AS pstate FROM qprogress p JOIN qbank q ON q.id = p.qid WHERE p.user_id = ? AND p.state IN ('wrong', 'review') AND ${v.where}${sub} ORDER BY p.last LIMIT ?`, u.id, ...v.args, ...sa, limit)
  else if (mode === 'marked') rows = await all(DB, `SELECT q.*, p.state AS pstate FROM qprogress p JOIN qbank q ON q.id = p.qid WHERE p.user_id = ? AND p.marked = 1 AND ${v.where}${sub} ORDER BY p.updated DESC LIMIT ?`, u.id, ...v.args, ...sa, limit)
  else {
    const due = await all(DB, `SELECT q.*, p.state AS pstate FROM qprogress p JOIN qbank q ON q.id = p.qid WHERE p.user_id = ? AND p.due IS NOT NULL AND p.due <= ? AND ${v.where}${sub} ORDER BY p.due LIMIT ?`, u.id, now, ...v.args, ...sa, limit)
    rows = due
    if (rows.length < limit) {
      // أسئلة لم تُدرس بعد من دروس بدأها الطالب، وإلا من دروس مسموحة عشوائية؛ كل درس يُقرأ بالفهرس (لا يُقرأ البنك كله)
      const started = await all(DB, `SELECT DISTINCT q.book_id, q.section_id FROM qprogress p JOIN qbank q ON q.id = p.qid WHERE p.user_id = ?${sub}`, u.id, ...sa)
      const x = excludedOf(u)
      const random = await all(DB, `SELECT book_id, section_id FROM qbank_lessons WHERE n > 0 AND subject NOT IN (${x.map(() => '?').join(',') || "''"})${subject ? ' AND subject = ?' : ''} ORDER BY RANDOM() LIMIT 4`, ...x, ...sa)
      const pool = [...started.sort(() => Math.random() - 0.5).slice(0, 4), ...random]
      const have = new Set(rows.map((r) => r.id))
      for (const l of pool) {
        if (rows.length >= limit) break
        const fresh = await all(DB, `SELECT q.* FROM qbank q WHERE q.book_id = ? AND q.section_id = ? AND ${v.where} AND q.qtype IN ('mcq', 'tf', 'define', 'short', 'fill', 'reason', 'law', 'list', 'compare', 'fix') AND NOT EXISTS (SELECT 1 FROM qprogress p WHERE p.user_id = ? AND p.qid = q.id) ORDER BY RANDOM() LIMIT ?`, l.book_id, l.section_id, ...v.args, u.id, Math.min(4, limit - rows.length))
        for (const r of fresh) if (!have.has(r.id)) (have.add(r.id), rows.push(r))
      }
    }
  }
  const held = await heldSet(DB, u)
  const keys = [...new Set(rows.map((r) => `${r.book_id}|${r.section_id}`))]
  const ls = keys.length ? await all(DB, `SELECT * FROM qbank_lessons WHERE (book_id || '|' || section_id) IN (${keys.map(() => '?').join(',')})`, ...keys) : []
  return J({
    mode,
    questions: rows.filter((r) => !held?.has(r.q)).map((r) => ({ ...pubQ(r), b: r.book_id, s: r.section_id })),
    lessons: Object.fromEntries(ls.map((r) => [`${r.book_id}|${r.section_id}`, lessonOf(r)])),
  })
}

/** GET /qbank/search?q=: بحث في نصوص الأسئلة والدروس ضمن المواد المسموحة فقط */
export async function search(request, env) {
  const u = await requireUser(request, env)
  const DB = await need(env)
  const term = (new URL(request.url).searchParams.get('q') ?? '').trim()
  if (term.length < 2 || term.length > 80) return J({ lessons: [], questions: [] })
  const like = `%${term.replace(/[%_\\]/g, (c) => '\\' + c)}%`
  const x = excludedOf(u)
  const ex = `(${x.map(() => '?').join(',') || "''"})`
  const lessons = await all(DB, `SELECT * FROM qbank_lessons k WHERE k.subject NOT IN ${ex} AND (k.lesson LIKE ? ESCAPE '\\' OR k.unit LIKE ? ESCAPE '\\') AND k.n > 0 LIMIT 12`, ...x, like, like)
  const v = visibleSql(u)
  const held = await heldSet(DB, u)
  const qs = await all(DB, `SELECT q.id, q.q, q.book_id, q.section_id, q.subject FROM qbank q WHERE ${v.where} AND q.q LIKE ? ESCAPE '\\' LIMIT 30`, ...v.args, like)
  const keys = [...new Set(qs.map((r) => `${r.book_id}|${r.section_id}`))]
  const ql = keys.length ? await all(DB, `SELECT * FROM qbank_lessons WHERE (book_id || '|' || section_id) IN (${keys.map(() => '?').join(',')})`, ...keys) : []
  const lm = new Map(ql.map((r) => [`${r.book_id}|${r.section_id}`, r]))
  return J({
    lessons: lessons.map(lessonOf),
    questions: qs.filter((r) => !held?.has(r.q)).map((r) => ({ id: r.id, q: r.q, b: r.book_id, s: r.section_id, subject: r.subject, lesson: lm.get(`${r.book_id}|${r.section_id}`)?.lesson })),
  })
}

// ===== المسؤول =====

async function admin(request, env) {
  return { me: await requireUser(request, env, 'admin'), DB: await need(env) }
}
/** عدد الأسئلة الظاهرة لكل درس (يُعاد حسابه بعد كل تعديل إداري) */
async function recount(DB, b, s) {
  await run(DB, "UPDATE qbank_lessons SET n = (SELECT COUNT(*) FROM qbank q WHERE q.book_id = ? AND q.section_id = ? AND q.status = 'active' AND q.for_user IS NULL), updated = ? WHERE book_id = ? AND section_id = ?", b, s, Date.now(), b, s)
}
const adminQ = (r) => ({ ...pubQ(r), b: r.book_id, s: r.section_id, subject: r.subject, status: r.status, verify: r.verify, forUser: r.for_user, quote: r.quote || undefined, edited: !!r.edited, updated: r.updated, updatedBy: r.updated_by })

const VERIFY = ['source', 'flagged', 'admin', 'stale', 'audited', 'corrected', 'review', 'error', 'duplicate']

/** GET /admin/qbank?subject=&b=&s=&status=&verify=&origin=&text=&offset= */
export async function adminList(request, env) {
  const { DB } = await admin(request, env)
  const sp = new URL(request.url).searchParams
  const w = []
  const a = []
  const eq = (col, key, ok) => {
    const v = sp.get(key)
    if (!v) return
    if (!ok(v)) throw new HttpError(400, 'bad_request')
    w.push(`${col} = ?`)
    a.push(v)
  }
  eq('subject', 'subject', (v) => SUBJECTS.includes(v))
  eq('book_id', 'b', (v) => ID.test(v))
  eq('section_id', 's', (v) => ID.test(v))
  eq('status', 'status', (v) => ['active', 'hidden', 'deleted'].includes(v))
  eq('verify', 'verify', (v) => VERIFY.includes(v))
  eq('origin', 'origin', (v) => ['existing', 'extracted', 'admin'].includes(v))
  if (sp.get('status') !== 'deleted' && !sp.get('status')) w.push("status != 'deleted'")
  const text = (sp.get('text') ?? '').trim()
  if (text) {
    if (text.length > 80) throw new HttpError(400, 'bad_request')
    w.push("(q LIKE ? ESCAPE '\\' OR answer LIKE ? ESCAPE '\\')")
    const like = `%${text.replace(/[%_\\]/g, (c) => '\\' + c)}%`
    a.push(like, like)
  }
  const offset = Math.max(0, Math.min(Number(sp.get('offset')) || 0, 100_000))
  const where = w.length ? `WHERE ${w.join(' AND ')}` : ''
  const total = (await one(DB, `SELECT COUNT(*) AS n FROM qbank ${where}`, ...a)).n
  const rows = await all(DB, `SELECT * FROM qbank ${where} ORDER BY subject, book_id, CAST(section_id AS INTEGER), section_id, ord LIMIT 50 OFFSET ?`, ...a, offset)
  return J({ total, offset, items: rows.map(adminQ) })
}

/** GET /admin/qbank/coverage: التغطية لكل مادة ودرس، والأجزاء التي تحتاج معالجة */
export async function coverage(request, env) {
  const { DB } = await admin(request, env)
  const ls = await all(DB, 'SELECT * FROM qbank_lessons ORDER BY subject, book_title, unit_ord, lesson_ord')
  const st = await all(DB, 'SELECT book_id, section_id, status, verify, origin, COUNT(*) AS n FROM qbank GROUP BY 1, 2, 3, 4, 5')
  const by = new Map()
  for (const r of st) {
    const k = `${r.book_id}|${r.section_id}`
    const o = by.get(k) ?? { active: 0, hidden: 0, deleted: 0, flagged: 0, existing: 0, extracted: 0, admin: 0 }
    o[r.status] += r.n
    if (r.verify === 'flagged' && r.status !== 'deleted') o.flagged += r.n
    if (r.status !== 'deleted' && ['audited', 'corrected', 'review'].includes(r.verify)) o[r.verify] = (o[r.verify] ?? 0) + r.n
    if (['error', 'duplicate'].includes(r.verify)) o.auditHidden = (o.auditHidden ?? 0) + r.n
    if (r.status !== 'deleted') o[r.origin] += r.n
    by.set(k, o)
  }
  return J({
    lessons: ls.map((r) => ({ ...lessonOf(r), hasPack: !!r.has_pack, n: r.n, gaps: r.gaps ? JSON.parse(r.gaps) : [], ...(by.get(`${r.book_id}|${r.section_id}`) ?? {}) })),
  })
}

const str = (v, max, opt = false) => {
  if (opt && (v === undefined || v === null || v === '')) return null
  if (!isText(v, max) || !v.trim()) throw new HttpError(400, 'bad_request')
  return v.trim()
}
function fields(b, partial) {
  const f = {}
  if (!partial || b.q !== undefined) f.q = str(b.q, 2000)
  if (!partial || b.answer !== undefined) f.answer = str(b.answer, 8000)
  if (b.why !== undefined) f.why = str(b.why, 3000, true)
  if (b.type !== undefined || !partial) {
    if (!QTYPES.includes(b.type)) throw new HttpError(400, 'bad_type')
    f.qtype = b.type
  }
  if (b.level !== undefined) {
    if (b.level !== null && !LEVELS.includes(b.level)) throw new HttpError(400, 'bad_request')
    f.level = b.level
  }
  if (b.options !== undefined) {
    if (b.options !== null && (!Array.isArray(b.options) || b.options.length > 8 || !b.options.every((o) => isText(o, 500)))) throw new HttpError(400, 'bad_request')
    f.options = b.options?.length ? JSON.stringify(b.options) : null
  }
  if (b.page !== undefined) {
    if (b.page !== null && !(Number.isInteger(b.page) && b.page > 0 && b.page < 5000)) throw new HttpError(400, 'bad_request')
    f.page = b.page
  }
  const qt = f.qtype ?? b.type
  if ((qt === 'mcq' || qt === 'tf') && f.options !== undefined && f.options && f.answer && !JSON.parse(f.options).includes(f.answer)) throw new HttpError(400, 'answer_not_in_options')
  return f
}
async function userOk(DB, id) {
  if (id === null || id === undefined || id === '') return null
  if (typeof id !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(id)) throw new HttpError(400, 'bad_user')
  const r = await one(DB, "SELECT id FROM users WHERE id = ? AND role IN ('student', 'demo')", id)
  if (!r) throw new HttpError(400, 'bad_user')
  return id
}

/** POST /admin/qbank: سؤال جديد يكتبه المسؤول في درس موجود (اختيارياً لطالب محدد) */
export async function create(request, env, b) {
  const { me, DB } = await admin(request, env)
  if (!ID.test(b?.b ?? '') || !ID.test(b?.s ?? '')) throw new HttpError(400, 'bad_request')
  const l = await one(DB, 'SELECT * FROM qbank_lessons WHERE book_id = ? AND section_id = ?', b.b, b.s)
  if (!l) throw new HttpError(400, 'bad_lesson')
  const f = fields(b, false)
  const forUser = await userOk(DB, b.forUser)
  const id = `qa-${[...crypto.getRandomValues(new Uint8Array(10))].map((x) => (x % 36).toString(36)).join('')}`
  const now = Date.now()
  const ord = ((await one(DB, 'SELECT MAX(ord) AS m FROM qbank WHERE book_id = ? AND section_id = ?', b.b, b.s))?.m ?? 0) + 1
  await run(DB, `INSERT INTO qbank (id, subject, book_id, section_id, kind, qtype, level, q, answer, why, options, page, quote, verify, status, origin, for_user, edited, ord, updated, updated_by)
    VALUES (?, ?, ?, ?, 'admin', ?, ?, ?, ?, ?, ?, ?, NULL, 'admin', ?, 'admin', ?, 1, ?, ?, ?)`,
    id, l.subject, b.b, b.s, f.qtype, f.level ?? null, f.q, f.answer, f.why ?? null, f.options ?? null, f.page ?? null, b.status === 'hidden' ? 'hidden' : 'active', forUser, ord, now, me.id)
  await recount(DB, b.b, b.s)
  await audit(DB, me, 'qbank.create', id, { lesson: `${b.b}/${b.s}`, forUser })
  return J({ ok: true, id })
}

async function rowOf(DB, id) {
  if (!QID.test(id)) throw new HttpError(404, 'not_found')
  const r = await one(DB, 'SELECT * FROM qbank WHERE id = ?', id)
  if (!r) throw new HttpError(404, 'not_found')
  return r
}

/** PUT /admin/qbank/<id>: تعديل السؤال أو الإجابة أو ربطه بالمصدر (درس آخر أو صفحة) */
export async function update(request, env, id, b) {
  const { me, DB } = await admin(request, env)
  const r = await rowOf(DB, id)
  const f = fields({ type: r.qtype, ...b }, true)
  if (f.options === undefined && (f.qtype ?? r.qtype) && ['mcq', 'tf'].includes(f.qtype ?? r.qtype) && r.options && f.answer && !JSON.parse(r.options).includes(f.answer)) throw new HttpError(400, 'answer_not_in_options')
  let move = null
  if (b.b !== undefined || b.s !== undefined) {
    if (!ID.test(b.b ?? '') || !ID.test(b.s ?? '')) throw new HttpError(400, 'bad_request')
    const l = await one(DB, 'SELECT subject FROM qbank_lessons WHERE book_id = ? AND section_id = ?', b.b, b.s)
    if (!l) throw new HttpError(400, 'bad_lesson')
    move = { b: b.b, s: b.s, subject: l.subject }
  }
  const forUser = b.forUser !== undefined ? await userOk(DB, b.forUser) : undefined
  const set = { ...f, ...(move ? { book_id: move.b, section_id: move.s, subject: move.subject } : {}), ...(forUser !== undefined ? { for_user: forUser } : {}) }
  if (!Object.keys(set).length) throw new HttpError(400, 'bad_request')
  // سؤال عدّله المسؤول: لا يكتب فوقه استخراج لاحق، وتصبح إجابته «راجعها المسؤول»
  const cols = Object.keys(set)
  await run(DB, 'INSERT INTO qbank_revisions (qid, at, by, reason, src, old, new) VALUES (?, ?, ?, ?, NULL, ?, ?)', id, Date.now(), me.id, 'تعديل المسؤول', JSON.stringify(Object.fromEntries(cols.map((c) => [c, r[c]]))), JSON.stringify(set))
  await run(DB, `UPDATE qbank SET ${cols.map((c) => `${c} = ?`).join(', ')}, edited = 1, verify = 'admin', updated = ?, updated_by = ? WHERE id = ?`, ...cols.map((c) => set[c]), Date.now(), me.id, id)
  await recount(DB, r.book_id, r.section_id)
  if (move) await recount(DB, move.b, move.s)
  await audit(DB, me, 'qbank.update', id, { fields: cols, before: { q: r.q.slice(0, 300), answer: r.answer.slice(0, 600) } })
  return J({ ok: true })
}

/** GET /admin/qbank/<id>/history: حكم التدقيق العلمي وكل التعديلات بالنص القديم والجديد */
export async function history(request, env, id) {
  const { DB } = await admin(request, env)
  await rowOf(DB, id)
  const a = await one(DB, 'SELECT verdict, note, src, round, at FROM qbank_audit WHERE qid = ?', id)
  const revs = await all(DB, 'SELECT rid, at, by, reason, src, old, new FROM qbank_revisions WHERE qid = ? ORDER BY at DESC, rid DESC LIMIT 50', id)
  return J({ audit: a ?? null, revisions: revs.map((x) => ({ ...x, old: JSON.parse(x.old), new: JSON.parse(x.new) })) })
}

/** POST /admin/qbank/<id>/status {status: active|hidden}: إخفاء مؤقت أو إظهار (ومنه اعتماد سؤال يحتاج مراجعة) */
export async function setStatus(request, env, id, b) {
  const { me, DB } = await admin(request, env)
  const r = await rowOf(DB, id)
  if (!['active', 'hidden'].includes(b?.status)) throw new HttpError(400, 'bad_request')
  await run(DB, `UPDATE qbank SET status = ?, edited = 1${b.status === 'active' && r.verify === 'flagged' ? ", verify = 'admin'" : ''}, updated = ?, updated_by = ? WHERE id = ?`, b.status, Date.now(), me.id, id)
  await recount(DB, r.book_id, r.section_id)
  await audit(DB, me, `qbank.${b.status === 'active' ? 'show' : 'hide'}`, id)
  return J({ ok: true })
}

/**
 * DELETE /admin/qbank/<id> {confirm: true}: حذف من البنك. السؤال المستخرج من الدرس يُعلَّم محذوفاً (فلا يعود عند إعادة الاستخراج،
 * ويبقى الدرس الأصلي كما هو)؛ سؤال المسؤول يُحذف فعلاً وتُحفظ نسخته في سجل التدقيق.
 */
export async function remove(request, env, id, b) {
  const { me, DB } = await admin(request, env)
  if (b?.confirm !== true) throw new HttpError(400, 'confirm')
  const r = await rowOf(DB, id)
  if (r.origin === 'admin') {
    await run(DB, 'DELETE FROM qprogress WHERE qid = ?', id)
    await run(DB, 'DELETE FROM qbank WHERE id = ?', id)
  } else await run(DB, "UPDATE qbank SET status = 'deleted', edited = 1, updated = ?, updated_by = ? WHERE id = ?", Date.now(), me.id, id)
  await recount(DB, r.book_id, r.section_id)
  await audit(DB, me, 'qbank.delete', id, { lesson: `${r.book_id}/${r.section_id}`, q: r.q.slice(0, 500), answer: r.answer.slice(0, 1500), origin: r.origin })
  return J({ ok: true })
}

/** POST /admin/qbank/<id>/restore: إعادة سؤال مستخرج حُذف */
export async function restore(request, env, id) {
  const { me, DB } = await admin(request, env)
  const r = await rowOf(DB, id)
  if (r.status !== 'deleted') throw new HttpError(400, 'bad_request')
  await run(DB, "UPDATE qbank SET status = 'hidden', updated = ?, updated_by = ? WHERE id = ?", Date.now(), me.id, id)
  await audit(DB, me, 'qbank.restore', id)
  return J({ ok: true })
}

/** GET /admin/flags، PUT /admin/flags {legacy?, exams?, extra?}: إعادة إظهار الطرق القديمة دون إعادة بناء الموقع */
export async function adminFlags(request, env) {
  const { DB } = await admin(request, env)
  return J({ flags: await flagsOf(DB), defaults: FLAGS })
}
export async function putFlags(request, env, b) {
  const { me, DB } = await admin(request, env)
  const keys = Object.keys(b ?? {}).filter((k) => k in FLAGS)
  if (!keys.length || keys.some((k) => typeof b[k] !== 'boolean')) throw new HttpError(400, 'bad_request')
  const now = Date.now()
  for (const k of keys) await run(DB, 'INSERT INTO app_flags (key, value, updated, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated = excluded.updated, updated_by = excluded.updated_by', k, b[k] ? '1' : '0', now, me.id)
  await audit(DB, me, 'flags.update', null, Object.fromEntries(keys.map((k) => [k, b[k]])))
  return J({ ok: true, flags: await flagsOf(DB) })
}

/** GET /admin/qbank/student/<id>: ملخص تقدم طالب في البنك (للمسؤول) */
export async function studentSummary(request, env, id) {
  const { DB } = await admin(request, env)
  if (!/^[a-z0-9_-]{1,40}$/.test(id)) throw new HttpError(400, 'bad_request')
  const rows = await all(DB, 'SELECT q.subject, p.state, COUNT(*) AS n, SUM(p.marked) AS marked FROM qprogress p JOIN qbank q ON q.id = p.qid WHERE p.user_id = ? GROUP BY 1, 2', id)
  return J({ rows })
}
