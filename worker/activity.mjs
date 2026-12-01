/**
 * متابعة الحسابات للمسؤول: حالة الاتصال وسجل الدخول والخروج وملخص النشاط.
 * - كل الأوقات تُحفظ UTC (ميلي ثانية)، وتعرضها الواجهة بتوقيت القاهرة.
 * - الاتصال: نبضة خفيفة من الموقع كل 45 ثانية تقريباً أثناء ظهور الصفحة واتصالها.
 *   بلا نبضة لأكثر من OFFLINE_MS يُعدّ الحساب غير متصل، ووقت الانقطاع تقريبي (آخر نبضة)، لا وقت إغلاق مؤكد.
 * - «مفتوح» = الصفحة ظاهرة ومتصلة؛ «نشط» = تفاعل حديث (لمس/نقر/كتابة/تمرير) خلال مهلة الخمول. لا يُسجَّل
 *   نص ما يكتبه الطالب ولا ضغطات المفاتيح ولا الشاشة أو الصوت أو الصورة.
 * - لا يُعاد معرّف الجلسة أو أي سر في أي رد.
 * - الاحتفاظ: سجلات الدخول والنشاط اليومي وأحداث الدراسة وسجل اطلاع المسؤول تُحذف بعد RETAIN_DAYS يوماً.
 */
import { requireUser, STUDENTS } from './auth.mjs'
import { all, dayOf, db, one, run } from './db.mjs'

export const BEAT_MS = 45_000
export const OFFLINE_MS = 2 * 60_000
export const RETAIN_DAYS = 180
const MAX_GAP = 90_000

/** خروج صريح أو انتهاء صلاحية الجلسة */
export async function onEnd(DB, sessionId, reason, at = Date.now()) {
  await run(DB, 'UPDATE login_log SET logout_at = ?, end_reason = ? WHERE session_id = ? AND logout_at IS NULL', at, reason, sessionId)
}

/** نبضة الاتصال من الموقع (الطالب والمسؤول؛ يُعرض الطالبان فقط) */
export async function beat(request, env, b) {
  const u = await requireUser(request, env)
  const DB = await db(env)
  const now = Date.now()
  const row = await one(DB, 'SELECT id, last_seen FROM login_log WHERE session_id = ? ORDER BY id DESC LIMIT 1', u.session)
  // جلسة قديمة سبقت هذا السجل: تُسجَّل من الآن (وقت دخولها الحقيقي غير معروف)
  if (!row) await run(DB, 'INSERT INTO login_log (user_id, session_id, login_at, last_seen, approx_login) VALUES (?, ?, ?, ?, 1)', u.id, u.session, now, now)
  const gap = row ? Math.max(0, Math.min(now - row.last_seen, MAX_GAP)) : 0
  const active = b?.active === true
  await DB.batch([
    DB.prepare('UPDATE login_log SET last_seen = ? WHERE session_id = ?').bind(now, u.session),
    DB.prepare('INSERT INTO presence_day (user_id, day, open_ms, active_ms) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, day) DO UPDATE SET open_ms = open_ms + excluded.open_ms, active_ms = active_ms + excluded.active_ms').bind(u.id, dayOf(now), gap, active ? gap : 0),
  ])
  return { ok: true, every: BEAT_MS }
}

/** لوحة «متابعة الطلاب»: للمسؤول فقط (يرفض الخادم غيره) */
export async function overview(request, env) {
  const admin = await requireUser(request, env, 'admin')
  const DB = await db(env)
  const now = Date.now()
  const old = now - RETAIN_DAYS * 86400_000
  // سياسة الاحتفاظ، وسجل اطلاع المسؤول (مرة كل عشر دقائق على الأكثر رغم التحديث التلقائي)
  const lastAudit = await one(DB, "SELECT at FROM admin_audit WHERE admin_id = ? AND action = 'activity_view' ORDER BY id DESC LIMIT 1", admin.id)
  await DB.batch([
    DB.prepare('DELETE FROM login_log WHERE login_at < ?').bind(old),
    DB.prepare('DELETE FROM presence_day WHERE day < ?').bind(dayOf(old)),
    DB.prepare('DELETE FROM admin_audit WHERE at < ?').bind(old),
    DB.prepare('DELETE FROM events WHERE at < ?').bind(old),
    ...(!lastAudit || lastAudit.at < now - 10 * 60_000 ? [DB.prepare("INSERT INTO admin_audit (at, admin_id, action) VALUES (?, ?, 'activity_view')").bind(now, admin.id)] : []),
  ])
  const since = now - 14 * 86400_000
  const students = []
  for (const s of STUDENTS) {
    const user = await one(DB, 'SELECT id FROM users WHERE id = ?', s.id)
    if (!user) continue
    const log = await all(DB, 'SELECT login_at, logout_at, last_seen, end_reason, approx_login, (SELECT expires FROM sessions WHERE sessions.id = login_log.session_id) AS expires FROM login_log WHERE user_id = ? ORDER BY login_at DESC LIMIT 60', s.id)
    const sessions = log.map((r) => {
      const live = !r.logout_at && r.expires && r.expires > now
      const online = live && r.last_seen > now - OFFLINE_MS
      // انتهاء الجلسة: خروج صريح، أو انتهاء صلاحية، أو انقطاع (تقديري: آخر نبضة)
      const end = r.logout_at ?? (online ? null : r.last_seen)
      const reason = r.end_reason ?? (online ? null : !r.expires || r.expires <= now ? 'expired' : 'timeout')
      return { login: r.login_at, approxLogin: !!r.approx_login, end, endApprox: !r.logout_at && !online, reason, lastSeen: r.last_seen, online, ms: (end ?? now) - r.login_at }
    })
    const current = sessions.find((x) => x.online) ?? null
    const lastSeen = sessions.reduce((m, x) => Math.max(m, x.lastSeen), 0) || null
    const days = await all(DB, 'SELECT day, open_ms, active_ms FROM presence_day WHERE user_id = ? AND day >= ? ORDER BY day', s.id, dayOf(since))
    const study = await all(DB, 'SELECT day, SUM(active_ms) AS ms FROM study_time WHERE user_id = ? AND day >= ? GROUP BY day', s.id, dayOf(since))
    const subjects = await all(DB, "SELECT subject, SUM(active_ms) AS ms FROM study_time WHERE user_id = ? AND day >= ? AND subject != '' GROUP BY subject ORDER BY ms DESC", s.id, dayOf(since))
    const lessons = await all(DB, "SELECT lesson, subject, MAX(at) AS at, COUNT(*) AS n FROM events WHERE user_id = ? AND at >= ? AND type = 'lesson_open' AND lesson IS NOT NULL GROUP BY lesson, subject ORDER BY at DESC LIMIT 30", s.id, since)
    const tests = await all(DB, "SELECT type, detail, subject, at FROM events WHERE user_id = ? AND at >= ? AND type IN ('quiz_done', 'output_open') ORDER BY at DESC LIMIT 30", s.id, since)
    const lastStudy = await one(DB, "SELECT type, subject, lesson, at FROM events WHERE user_id = ? AND type NOT IN ('session_start','session_end','hidden','visible','idle','active','offline','online','pagehide','logout') ORDER BY at DESC LIMIT 1", s.id)
    const lastLesson = lessons[0] ?? null
    students.push({
      id: s.id, name: s.name, online: !!current, lastSeen, lastLogin: sessions[0]?.login ?? null, current,
      sessions: sessions.slice(0, 40), days, study, subjects, lessons, tests: tests.filter((t) => t.type === 'quiz_done'), lastStudy, lastLesson,
    })
  }
  const audit = await all(DB, 'SELECT at, admin_id, action FROM admin_audit ORDER BY id DESC LIMIT 20')
  return { now, offlineAfterMs: OFFLINE_MS, beatMs: BEAT_MS, retainDays: RETAIN_DAYS, students, audit }
}

