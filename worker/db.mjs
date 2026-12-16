/**
 * قاعدة بيانات رفيق (Cloudflare D1). الفصل بين الطالبين مفروض هنا: كل استعلام يقيّد بـ user_id
 * المأخوذ من الجلسة في الخادم، لا من الطلب.
 */
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, role TEXT NOT NULL, name TEXT NOT NULL, salt TEXT, hash TEXT, iters INTEGER, pw_at INTEGER, failed INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, seen INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS login_fails (ip TEXT PRIMARY KEY, since INTEGER NOT NULL, n INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS docs (user_id TEXT NOT NULL, key TEXT NOT NULL, json TEXT NOT NULL, v INTEGER NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (user_id, key))`,
  `CREATE TABLE IF NOT EXISTS backups (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, at INTEGER NOT NULL, why TEXT NOT NULL, json TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS backups_user ON backups(user_id, at)`,
  `CREATE TABLE IF NOT EXISTS study (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, prev_id TEXT, start INTEGER NOT NULL, last INTEGER NOT NULL, end INTEGER, active_ms INTEGER NOT NULL DEFAULT 0, paused_ms INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, returns INTEGER NOT NULL DEFAULT 0, offline INTEGER NOT NULL DEFAULT 0, idle INTEGER NOT NULL DEFAULT 0, end_reason TEXT, subject TEXT, book_id TEXT, book TEXT, lesson TEXT, tasks TEXT NOT NULL DEFAULT '{}', seq INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS study_user ON study(user_id, start)`,
  `CREATE TABLE IF NOT EXISTS study_time (user_id TEXT NOT NULL, day TEXT NOT NULL, subject TEXT NOT NULL, book TEXT NOT NULL, lesson TEXT NOT NULL, active_ms INTEGER NOT NULL, PRIMARY KEY (user_id, day, subject, book, lesson))`,
  `CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, at INTEGER NOT NULL, type TEXT NOT NULL, subject TEXT, book TEXT, lesson TEXT, detail TEXT, session_id TEXT, queued INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS events_user ON events(user_id, at)`,
  `CREATE TABLE IF NOT EXISTS plans (user_id TEXT PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL)`,
  // آخر لحظة احتُسب حتى نهايتها وقت دراسة للطالب: يمنع احتساب الوقت مرتين من تبويبين أو جهازين
  `CREATE TABLE IF NOT EXISTS logins (user_id TEXT PRIMARY KEY, last INTEGER NOT NULL, n INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS study_credit (user_id TEXT PRIMARY KEY, until INTEGER NOT NULL)`,
  // المجموعة المشتركة لمفاتيح الذكاء الاصطناعي (worker/keys.mjs)
  `CREATE TABLE IF NOT EXISTS ai_keys (id TEXT PRIMARY KEY, provider TEXT NOT NULL, label TEXT NOT NULL, owner TEXT NOT NULL DEFAULT 'unassigned', project TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, env_name TEXT, enc TEXT, last4 TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'unknown', last_ok INTEGER, last_used INTEGER, last_error TEXT, last_error_at INTEGER, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ai_quota (provider TEXT NOT NULL, project TEXT NOT NULL, cool_until INTEGER NOT NULL, reason TEXT NOT NULL, PRIMARY KEY (provider, project))`,
  `CREATE TABLE IF NOT EXISTS ai_usage (day TEXT NOT NULL, key_id TEXT NOT NULL, provider TEXT NOT NULL, project TEXT NOT NULL, model TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL, requests INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 0, errors INTEGER NOT NULL DEFAULT 0, tokens_in INTEGER NOT NULL DEFAULT 0, tokens_out INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, key_id, model, user_id, kind))`,
  `CREATE TABLE IF NOT EXISTS ai_errors (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, key_id TEXT, provider TEXT NOT NULL, project TEXT, model TEXT, code TEXT NOT NULL, status INTEGER, user_id TEXT)`,
  // مهلة الحصة لكل نموذج: Google تحسب حد الدقيقة واليوم لكل نموذج في المشروع
  `CREATE TABLE IF NOT EXISTS ai_cool (provider TEXT NOT NULL, project TEXT NOT NULL, model TEXT NOT NULL, cool_until INTEGER NOT NULL, reason TEXT NOT NULL, PRIMARY KEY (provider, project, model))`,
  // محتوى الدروس الجاهز (worker/lessons.mjs): مشترك بين الطالبين، يكتبه المسؤول فقط
  `CREATE TABLE IF NOT EXISTS lessons (book_id TEXT NOT NULL, section_id TEXT NOT NULL, title TEXT NOT NULL, json TEXT NOT NULL, parts TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ai', model TEXT, updated INTEGER NOT NULL, size INTEGER NOT NULL, PRIMARY KEY (book_id, section_id))`,
  // اختبار تحديد المستوى (worker/placement.mjs)
  `CREATE TABLE IF NOT EXISTS placement_bank (subject TEXT PRIMARY KEY, json TEXT NOT NULL, n INTEGER NOT NULL, published INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS placement_journey (user_id TEXT PRIMARY KEY, subjects TEXT NOT NULL, started INTEGER NOT NULL, completed INTEGER)`,
  `CREATE TABLE IF NOT EXISTS placement (user_id TEXT NOT NULL, subject TEXT NOT NULL, status TEXT NOT NULL, json TEXT NOT NULL, answers TEXT NOT NULL DEFAULT '{}', elapsed_ms INTEGER NOT NULL DEFAULT 0, started INTEGER NOT NULL, saved INTEGER NOT NULL, submitted INTEGER, score INTEGER, total INTEGER, PRIMARY KEY (user_id, subject))`,
  `CREATE TABLE IF NOT EXISTS placement_archive (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, at INTEGER NOT NULL, json TEXT NOT NULL)`,
  // متابعة الحسابات للمسؤول (worker/activity.mjs)
  `CREATE TABLE IF NOT EXISTS login_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, session_id TEXT NOT NULL, login_at INTEGER NOT NULL, logout_at INTEGER, last_seen INTEGER NOT NULL, end_reason TEXT, approx_login INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS login_log_user ON login_log(user_id, login_at)`,
  `CREATE INDEX IF NOT EXISTS login_log_session ON login_log(session_id)`,
  `CREATE TABLE IF NOT EXISTS presence_day (user_id TEXT NOT NULL, day TEXT NOT NULL, open_ms INTEGER NOT NULL DEFAULT 0, active_ms INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, day))`,
  `CREATE TABLE IF NOT EXISTS admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, admin_id TEXT NOT NULL, action TEXT NOT NULL)`,
  // حساب العرض التجريبي (worker/demo.mjs): التفعيل والحدود، وعدّاد الاستخدام اليومي
  `CREATE TABLE IF NOT EXISTS demo_config (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, limits TEXT NOT NULL, updated INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS demo_usage (day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind))`,
  // إدارة المستخدمين (worker/users.mjs): الحالة والمواد المسموحة وتغيير كلمة المرور الإجباري. غياب الصف = القواعد الأصلية
  `CREATE TABLE IF NOT EXISTS user_meta (user_id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'active', subjects TEXT, must_change INTEGER NOT NULL DEFAULT 0, created_by TEXT, note TEXT, updated INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS group_members (group_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (group_id, user_id))`,
  // المحتوى الإضافي (worker/content.mjs): مستقل عن الدروس والكتب الأصلية، ويُتاح حسب الجمهور والتاريخ والمادة
  `CREATE TABLE IF NOT EXISTS content (id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', subject TEXT, book_id TEXT, section_id TEXT, lesson TEXT, body TEXT NOT NULL DEFAULT '', link TEXT, file TEXT, cover TEXT, author TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft', publish_at INTEGER, expire_at INTEGER, created_by TEXT NOT NULL, created INTEGER NOT NULL, updated_by TEXT NOT NULL, updated INTEGER NOT NULL, published_by TEXT, published_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS content_targets (content_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, PRIMARY KEY (content_id, kind, target))`,
  `CREATE TABLE IF NOT EXISTS content_history (id INTEGER PRIMARY KEY AUTOINCREMENT, content_id TEXT NOT NULL, at INTEGER NOT NULL, admin_id TEXT NOT NULL, action TEXT NOT NULL, snapshot TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS content_history_c ON content_history(content_id, at)`,
  // سجل التدقيق الإداري: من فعل ماذا ولمن، دون كلمات مرور أو مفاتيح أو نصوص محادثات
  `CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, admin_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT)`,
  `CREATE TABLE IF NOT EXISTS ai_providers (id TEXT PRIMARY KEY, approved INTEGER NOT NULL DEFAULT 0, approved_at INTEGER, confirm TEXT)`,
  // بنك الأسئلة والأجوبة (إضافة فقط؛ محتوى الدروس الأصلي في lessons لا يتغير)
  `CREATE TABLE IF NOT EXISTS qbank (id TEXT PRIMARY KEY, subject TEXT NOT NULL, book_id TEXT NOT NULL, section_id TEXT NOT NULL, kind TEXT NOT NULL, qtype TEXT NOT NULL, level TEXT, q TEXT NOT NULL, answer TEXT NOT NULL, why TEXT, options TEXT, page INTEGER, quote TEXT, verify TEXT NOT NULL DEFAULT 'source', status TEXT NOT NULL DEFAULT 'active', origin TEXT NOT NULL, for_user TEXT, edited INTEGER NOT NULL DEFAULT 0, ord INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT 'import')`,
  `CREATE INDEX IF NOT EXISTS qbank_lesson ON qbank (book_id, section_id)`,
  `CREATE INDEX IF NOT EXISTS qbank_subject ON qbank (subject, status)`,
  `CREATE INDEX IF NOT EXISTS qbank_for_user ON qbank (for_user)`,
  // التدقيق العلمي: حكم كل سؤال، وسجل كل تعديل بالنص القديم والجديد (يمكن استعادة الأصل دائماً)
  `CREATE TABLE IF NOT EXISTS qbank_audit (qid TEXT PRIMARY KEY, verdict TEXT NOT NULL, note TEXT, src TEXT, round TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS qbank_revisions (rid INTEGER PRIMARY KEY AUTOINCREMENT, qid TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL, reason TEXT, src TEXT, old TEXT NOT NULL, new TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS qbank_revisions_q ON qbank_revisions (qid, at)`,
  `CREATE TABLE IF NOT EXISTS qbank_lessons (book_id TEXT NOT NULL, section_id TEXT NOT NULL, subject TEXT NOT NULL, book_title TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '', unit_ord INTEGER NOT NULL DEFAULT 0, lesson TEXT NOT NULL, lesson_ord INTEGER NOT NULL DEFAULT 0, from_page INTEGER, to_page INTEGER, has_pack INTEGER NOT NULL DEFAULT 1, n INTEGER NOT NULL DEFAULT 0, gaps TEXT, updated INTEGER NOT NULL, PRIMARY KEY (book_id, section_id))`,
  `CREATE TABLE IF NOT EXISTS qprogress (user_id TEXT NOT NULL, qid TEXT NOT NULL, state TEXT NOT NULL, marked INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, right_n INTEGER NOT NULL DEFAULT 0, wrong_n INTEGER NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0, last INTEGER, due INTEGER, updated INTEGER NOT NULL, PRIMARY KEY (user_id, qid))`,
  `CREATE TABLE IF NOT EXISTS app_flags (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL, updated_by TEXT NOT NULL)`,
]

const ready = new WeakSet()
export async function db(env) {
  if (!env.DB) return null
  if (!ready.has(env.DB)) {
    await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)))
    ready.add(env.DB)
  }
  return env.DB
}

export const q = (DB, sql, ...args) => DB.prepare(sql).bind(...args)
export const one = (DB, sql, ...args) => q(DB, sql, ...args).first()
export const all = async (DB, sql, ...args) => (await q(DB, sql, ...args).all()).results ?? []
export const run = (DB, sql, ...args) => q(DB, sql, ...args).run()

/** يوم الدراسة بتوقيت السودان (UTC+2) */
export const dayOf = (ms) => new Date(ms + 2 * 3600_000).toISOString().slice(0, 10)
