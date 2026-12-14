/**
 * بناء بنك الأسئلة والأجوبة من محتوى الدروس الجاهز (جدول lessons في D1)، دون أي ذكاء اصطناعي.
 *
 * - يعيد استخدام ما هو سؤال وجواب أصلاً: أسئلة وأجوبة الدرس (qa)، أسئلة الاختبار (quiz)، أوراق العمل (worksheet)،
 *   أسئلة الفهم داخل الشرح (steps[].check)، البطاقات (cards).
 * - ويحوّل ما هو قابل للتحويل بثقة: المصطلحات وتعريفاتها (terms)، القوانين وصيغها ومعناها (laws)، الأخطاء الشائعة وتصحيحها (mistakes).
 *   الملخصات والنقاط والشرح النصي لا تُحوَّل آلياً (لا تُنشأ أسئلة لا تدعمها إجابة صريحة).
 * - كل سؤال مرتبط بدرسه وكتابه وصفحته (من استشهاد البند [n] في الحزمة). ما وُسم «يحتاج مراجعة» يُخفى حتى يعتمده المسؤول.
 * - ما لا يمكن استخراجه بثقة (إجابة فارغة، خيار صحيح غير موجود بين الخيارات…) يُسجَّل في gaps للدرس ولا يدخل البنك.
 * - إعادة التشغيل آمنة: معرّف السؤال ثابت (من الدرس ونص السؤال)، وما عدّله المسؤول لا يُكتب فوقه، وتقدم الطلاب يبقى.
 *
 * الاستخدام:
 *   node scripts/build-qbank.mjs --fetch        يجلب الدروس من D1 (للقراءة فقط) إلى books-work/qbank/lessons
 *   node scripts/build-qbank.mjs                يبني books-work/qbank/import.sql و report.json
 *   node scripts/build-qbank.mjs --apply-local <sqlite>   ينفذ الاستيراد على قاعدة محلية (للاختبار)
 *   node scripts/build-qbank.mjs --apply        ينفذ الاستيراد على D1 (بعد نسخة احتياطية)
 */
import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const W = 'books-work'
const OUT = `${W}/qbank`
const DUMP = `${OUT}/lessons`
mkdirSync(DUMP, { recursive: true })
const args = process.argv.slice(2)
const d1 = (sql) => {
  if (sql.includes('"')) throw new Error('sql')
  const out = execSync(`npx wrangler d1 execute rafeeq --remote --json --command "${sql}"`, { cwd: 'worker', encoding: 'utf8', maxBuffer: 1 << 30 })
  return JSON.parse(out.slice(out.indexOf('[')))[0].results
}

// ===== 1. جلب الدروس (قراءة فقط) =====
if (args.includes('--fetch')) {
  const books = d1('SELECT book_id, COUNT(*) AS n FROM lessons GROUP BY book_id')
  for (const b of books) {
    if (!/^[A-Za-z0-9_-]+$/.test(b.book_id)) continue
    const rows = d1(`SELECT book_id, section_id, title, json, status FROM lessons WHERE book_id = '${b.book_id}'`)
    writeFileSync(`${DUMP}/${b.book_id}.json`, JSON.stringify(rows))
    console.log(`جُلب ${b.book_id}: ${rows.length} درس`)
  }
}

// ===== 2. فهارس الكتب (الوحدات والدروس) من ملفات الكتب المحزومة =====
const tocs = new Map()
for (const f of readdirSync(`${W}/packs`).filter((x) => x.endsWith('.rafeeq'))) {
  const b = readFileSync(`${W}/packs/${f}`)
  const n = b.readUInt32BE(8)
  const h = JSON.parse(gunzipSync(b.subarray(12, 12 + n)))
  tocs.set(h.meta.id, { title: h.title, subject: h.subject, sections: h.meta.sections ?? [] })
}

// ===== 3. التحويل =====
const norm = (s) => String(s ?? '')
  .replace(/[ً-ْـ]/g, '')
  .replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .replace(/\b(ما|هو|هي|ماذا|اذكر|عرف)\b/g, ' ')
  .replace(/\s+/g, ' ').trim().toLowerCase()
const clean = (s) => String(s ?? '').replace(/\r/g, '').replace(/\s*\[\d+(?:\s*[،,]\s*\d+)*\]/g, '').replace(/[ \t]+\n/g, '\n').trim()
const typeOf = (q) => {
  const t = q.replace(/^[\s\d.)\-–:]+/, '')
  if (/^(عرّف|عرف|ما المقصود|ما مفهوم|ما تعريف|ماذا نعني|ماذا يقصد|ما معنى)/.test(t)) return 'define'
  if (/^(علّل|علل|لماذا|ما سبب|ما السبب|فسّر|فسر|بم تفسر|بمَ تفسر)/.test(t)) return 'reason'
  if (/^(قارن|ما الفرق|ميّز|ميز|وازن|فرّق|فرق بين)/.test(t)) return 'compare'
  if (/(خطوات|مراحل)/.test(t) && /^(اذكر|ما|رتب|رتّب|اكتب|وضح|وضّح|بين|بيّن)/.test(t)) return 'steps'
  if (/^(احسب|أوجد|اوجد|حل |حلّ|جد |أثبت|اثبت|استنتج|ارسم|اكتب معادلة|اكتب المعادلة|بسّط|بسط|كوّن|كون)/.test(t)) return 'problem'
  if (/^(أكمل|اكمل|املأ|املا)/.test(t) || /(\.{4,}|_{3,}|…{2,})/.test(t)) return 'fill'
  if (/^(اذكر|عدّد|عدد|ما أنواع|ما هي أنواع|ما خصائص|ما مميزات|ما شروط|ما العوامل|ما أقسام|ما وظائف|ما استخدامات|ما فوائد|ما أهمية|ما أهم)/.test(t)) return 'list'
  if (/^(اشرح|وضّح|وضح|بيّن|بين|كيف|صف|ناقش)/.test(t)) return 'explain'
  if (/^[A-Za-z]/.test(t)) return /^(define|what is meant)/i.test(t) ? 'define' : /^(why|explain|give reasons?)/i.test(t) ? 'reason' : /^(complete|fill)/i.test(t) ? 'fill' : 'short'
  return 'short'
}
const WS = { mcq: 'mcq', tf: 'tf', fill: 'fill', short: 'short', reason: 'reason', essay: 'essay', problem: 'problem' }
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16)

const report = { lessons: 0, books: 0, existing: 0, extracted: 0, flagged: 0, skipped: 0, withPage: 0, byKind: {}, bySubject: {}, skippedBy: {}, noPack: 0, thin: [] }
const rows = []
const lessonRows = []
const now = Date.now()

for (const f of readdirSync(DUMP).filter((x) => x.endsWith('.json'))) {
  const list = JSON.parse(readFileSync(`${DUMP}/${f}`, 'utf8'))
  if (!list.length) continue
  const bookId = list[0].book_id
  const toc = tocs.get(bookId)
  report.books++
  // ترتيب الدروس ووحداتها من فهرس الكتاب
  const secs = toc?.sections ?? []
  const pos = new Map()
  let unit = '', unitOrd = 0
  secs.forEach((s, i) => {
    const hasKids = s.level === 1 && secs[i + 1]?.level === 2
    if (s.level === 1) { unit = s.title; unitOrd = i }
    pos.set(s.id, { unit: s.level === 1 && !hasKids ? s.title : unit, unitOrd, ord: i, title: s.title, from: s.page, to: s.endPage, leaf: !hasKids })
  })
  const packed = new Set(list.map((r) => r.section_id))
  // دروس في فهرس الكتاب لم يُجهَّز محتواها بعد: تظهر في التغطية على أنها غير مكتملة
  for (const [sid, p] of pos) {
    if (packed.has(sid) || !p.leaf) continue
    report.noPack++
    lessonRows.push({ book_id: bookId, section_id: sid, subject: toc.subject, book_title: toc.title, unit: p.unit, unit_ord: p.unitOrd, lesson: p.title, lesson_ord: p.ord, from_page: p.from, to_page: p.to, has_pack: 0, gaps: ['لم يُجهَّز محتوى هذا الدرس بعد، فلا أسئلة له'] })
  }
  for (const r of list) {
    const pk = JSON.parse(r.json)
    const subject = pk.subject
    const p = pos.get(r.section_id) ?? { unit: '', unitOrd: 9999, ord: 9999, title: pk.title, from: pk.from, to: pk.to }
    const pageOf = new Map((pk.cites ?? []).map((c) => [c.n, c]))
    const gaps = []
    const skip = (why) => { report.skipped++; report.skippedBy[why] = (report.skippedBy[why] ?? 0) + 1; const g = gaps.find((x) => x.why === why); if (g) g.n++; else gaps.push({ why, n: 1 }) }
    const seen = new Set()
    const items = []
    const add = (kind, origin, it) => {
      const q = clean(it.q), answer = clean(it.answer)
      if (q.length < 4) return skip('نص السؤال ناقص')
      if (!answer) return skip('لا توجد إجابة في المحتوى الأصلي')
      let options = it.options?.map(clean).filter(Boolean)
      if (it.qtype === 'mcq' || it.qtype === 'tf') {
        if (!options?.length) options = it.qtype === 'tf' ? ['صح', 'خطأ'] : null
        if (!options) return skip('سؤال اختيار بلا خيارات')
        if (!options.includes(answer)) {
          // الإجابة حرف أو رقم الخيار: تُطابق مع نص الخيار، وإلا لا يدخل البنك
          const idx = 'أبجدهوزح'.indexOf(answer.replace(/[().\s]/g, '')) >= 0 ? 'أبجدهوزح'.indexOf(answer.replace(/[().\s]/g, '')) : /^[a-d]$/i.test(answer) ? answer.toLowerCase().charCodeAt(0) - 97 : -1
          if (idx >= 0 && options[idx]) it.answer = options[idx]
          else if (it.qtype === 'tf' && /^(صح|صحيح|صحيحة|true)$/i.test(answer)) it.answer = options[0]
          else if (it.qtype === 'tf' && /^(خطأ|خطا|خاطئ|خاطئة|false)$/i.test(answer)) it.answer = options[1]
          else return skip('الإجابة الصحيحة ليست بين الخيارات')
        }
      }
      const key = (it.key ?? norm(q))
      if (!key || seen.has(key)) return
      seen.add(key)
      const c = Number.isInteger(it.n) ? pageOf.get(it.n) : null
      const flagged = !!it.flag
      items.push({
        id: `q-${hash(`${bookId}|${r.section_id}|${kind}|${norm(q)}`)}`, kind, origin, qtype: it.qtype, level: it.level ?? null,
        q, answer: clean(it.answer), why: clean(it.why) || null, options: options ? JSON.stringify(options) : null,
        page: c?.page ?? null, quote: c?.quote ? clean(c.quote).slice(0, 200) : null,
        verify: flagged ? 'flagged' : 'source', status: flagged ? 'hidden' : 'active', show: it.show,
      })
      if (flagged) report.flagged++
      if (c?.page) report.withPage++
      report.byKind[kind] = (report.byKind[kind] ?? 0) + 1
      report[origin]++
      report.bySubject[subject] ??= { existing: 0, extracted: 0, lessons: 0 }
      report.bySubject[subject][origin]++
    }
    // أولوية إزالة التكرار: الأغنى إجابة أولاً (أوراق العمل بخطوات الحل، ثم أسئلة الدرس…)
    for (const w of pk.worksheet ?? []) add('worksheet', 'existing', { q: w.q, answer: w.answer, qtype: WS[w.type] === 'short' ? typeOf(w.q) : WS[w.type] ?? typeOf(w.q), n: w.n, flag: w.flag, show: 6 })
    for (const x of pk.qa ?? []) add('qa', 'existing', { q: x.q, answer: x.a, qtype: typeOf(x.q), n: x.n, flag: x.flag, show: 2 })
    for (const x of pk.quiz ?? []) add('quiz', 'existing', { q: x.q, answer: x.answer, why: x.why, options: x.options, qtype: WS[x.type] === 'short' ? typeOf(x.q) : WS[x.type] ?? typeOf(x.q), level: ['easy', 'medium', 'hard'].includes(x.level) ? x.level : null, n: x.n, flag: x.flag, show: 7 })
    for (const s of pk.steps ?? []) if (s.check?.q) add('check', 'existing', { q: s.check.q, answer: s.check.answer, options: s.check.options, qtype: s.check.options?.length ? (s.check.options.length === 2 ? 'tf' : 'mcq') : typeOf(s.check.q), n: s.check.n, show: 1 })
    for (const t of pk.terms ?? []) if (t.term && t.def) add('term', 'extracted', { q: /^[A-Za-z]/.test(t.term) ? `What is meant by "${t.term}"?` : `ما المقصود بـ «${t.term}»؟`, answer: t.def, qtype: 'define', n: t.n, key: 'def:' + norm(t.term), show: 3 })
    for (const c of pk.cards ?? []) {
      const front = clean(c.front)
      if (!front) continue
      if (c.type === 'term') add('card', 'existing', { q: /^[A-Za-z]/.test(front) ? `What is meant by "${front}"?` : `ما المقصود بـ «${front}»؟`, answer: c.back, qtype: 'define', n: c.n, flag: c.flag, key: 'def:' + norm(front), show: 5 })
      else if (c.type === 'question' || /[؟?]$/.test(front)) add('card', 'existing', { q: front, answer: c.back, qtype: typeOf(front), n: c.n, flag: c.flag, show: 5 })
      else if (c.type === 'law') add('card', 'existing', { q: /^[A-Za-z]/.test(front) ? `Write: ${front}` : /^ال/.test(front) ? `ما ${front}؟` : `اكتب العلاقة أو القاعدة: ${front}`, answer: c.back, qtype: 'law', n: c.n, flag: c.flag, key: 'law:' + norm(front), show: 5 })
      else if (c.type === 'example') add('card', 'existing', { q: /^(مثال|اذكر)/.test(front) ? front : `اذكر مثالاً على: ${front}`, answer: c.back, qtype: 'short', n: c.n, flag: c.flag, show: 5 })
      else add('card', 'existing', { q: /^ال/.test(front) ? `ماذا تعرف عن ${front}؟` : `أكمل المعلومة: ${front}`, answer: c.back, qtype: 'short', n: c.n, flag: c.flag, show: 5 })
    }
    for (const l of pk.laws ?? []) if (l.name && l.formula) add('law', 'extracted', { q: /^[A-Za-z]/.test(l.name) ? `Write the rule: ${l.name}` : `اكتب ${/^ال/.test(l.name) ? '' : 'قانون '}${l.name}، ووضّح معناه.`, answer: [l.formula, l.meaning].filter(Boolean).join('\n\n'), qtype: 'law', n: l.n, key: 'law:' + norm(l.name), show: 4 })
    for (const m of pk.mistakes ?? []) if (m.mistake && m.fix) add('mistake', 'extracted', { q: `صحّح الخطأ الشائع: «${clean(m.mistake).replace(/[.。]$/, '')}»`, answer: m.fix, qtype: 'fix', n: m.n, show: 8 })
    // ترتيب العرض يتبع مسار الدرس: أسئلة الفهم، ثم الأسئلة والأجوبة، فالتعريفات والقوانين، فالبطاقات، فالمسائل، فالاختبار، فالأخطاء
    items.sort((a, b) => a.show - b.show)
    items.forEach((it, i) => rows.push({ ...it, ord: i + 1, subject, book_id: bookId, section_id: r.section_id }))
    const active = items.filter((x) => x.status === 'active').length
    const fl = items.length - active
    if (fl) gaps.push({ why: 'بنود وسمها التحقق بأنها تحتاج مراجعة (مخفية حتى يعتمدها المسؤول)', n: fl })
    if (pk.unseen?.length) gaps.push({ why: `صفحات من الدرس لم تُقرأ عند التجهيز: ${pk.unseen.slice(0, 12).join('، ')}`, n: pk.unseen.length })
    if (active < 5) { gaps.push({ why: 'أسئلة الدرس أقل من ٥', n: active }); report.thin.push(`${toc?.title ?? bookId} / ${r.title}: ${active}`) }
    if (r.status === 'hidden') gaps.push({ why: 'الدرس مخفي من مراجعة المحتوى', n: 0 })
    report.lessons++
    report.bySubject[subject] ??= { existing: 0, extracted: 0, lessons: 0 }
    report.bySubject[subject].lessons++
    lessonRows.push({ book_id: bookId, section_id: r.section_id, subject, book_title: toc?.title ?? pk.bookTitle, unit: p.unit, unit_ord: p.unitOrd, lesson: p.title || r.title, lesson_ord: p.ord, from_page: pk.from ?? p.from, to_page: pk.to ?? p.to, has_pack: 1, gaps: gaps.map((g) => (g.n > 1 && !g.why.includes(':') ? `${g.why} (${g.n})` : g.why)) })
  }
}

// ===== 4. ملف SQL (إضافة وتحديث فقط؛ لا حذف) =====
const lit = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`)
const { SCHEMA } = await import('../worker/db.mjs')
const sql = SCHEMA.filter((x) => /qbank|qprogress|app_flags/.test(x)).map((x) => x + ';')
for (const l of lessonRows)
  sql.push(`INSERT INTO qbank_lessons (book_id, section_id, subject, book_title, unit, unit_ord, lesson, lesson_ord, from_page, to_page, has_pack, n, gaps, updated) VALUES (${[l.book_id, l.section_id, l.subject, l.book_title, l.unit, l.unit_ord, l.lesson, l.lesson_ord, l.from_page ?? null, l.to_page ?? null, l.has_pack, 0, JSON.stringify(l.gaps), now].map(lit).join(', ')}) ON CONFLICT (book_id, section_id) DO UPDATE SET subject = excluded.subject, book_title = excluded.book_title, unit = excluded.unit, unit_ord = excluded.unit_ord, lesson = excluded.lesson, lesson_ord = excluded.lesson_ord, from_page = excluded.from_page, to_page = excluded.to_page, has_pack = excluded.has_pack, gaps = excluded.gaps, updated = excluded.updated;`)
for (const q of rows)
  sql.push(`INSERT INTO qbank (id, subject, book_id, section_id, kind, qtype, level, q, answer, why, options, page, quote, verify, status, origin, for_user, edited, ord, updated, updated_by) VALUES (${[q.id, q.subject, q.book_id, q.section_id, q.kind, q.qtype, q.level, q.q, q.answer, q.why, q.options, q.page, q.quote, q.verify, q.status, q.origin, null, 0, q.ord, now, 'import'].map(lit).join(', ')}) ON CONFLICT (id) DO UPDATE SET subject = excluded.subject, kind = excluded.kind, qtype = excluded.qtype, level = excluded.level, q = excluded.q, answer = excluded.answer, why = excluded.why, options = excluded.options, page = excluded.page, quote = excluded.quote, verify = excluded.verify, status = excluded.status, ord = excluded.ord, updated = excluded.updated WHERE qbank.edited = 0;`)
// سؤال مستخرج سابقاً اختفى من الدرس بعد إعادة تجهيزه: يُخفى (لا يُحذف) ما لم يعدّله المسؤول
sql.push(`UPDATE qbank SET status = 'hidden', verify = 'stale' WHERE origin != 'admin' AND edited = 0 AND updated < ${now} AND status = 'active';`)
sql.push(`UPDATE qbank_lessons SET n = (SELECT COUNT(*) FROM qbank q WHERE q.book_id = qbank_lessons.book_id AND q.section_id = qbank_lessons.section_id AND q.status = 'active' AND q.for_user IS NULL);`)
writeFileSync(`${OUT}/import.sql`, sql.join('\n') + '\n')
report.total = rows.length
report.active = rows.filter((r) => r.status === 'active').length
report.lessonRows = lessonRows.length
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1))
console.log(JSON.stringify({ ...report, thin: report.thin.length }, null, 1))

if (args.includes('--apply-local')) {
  const { DatabaseSync } = await import('node:sqlite')
  const file = args[args.indexOf('--apply-local') + 1]
  const dbx = new DatabaseSync(file)
  for (const s of SCHEMA) dbx.exec(s)
  dbx.exec('BEGIN')
  for (const s of sql) dbx.exec(s)
  dbx.exec('COMMIT')
  console.log('طُبّق محلياً على', file)
}
if (args.includes('--apply')) {
  if (!existsSync('worker/.local') || !readdirSync('worker/.local').some((x) => x.startsWith('backup-before-qbank'))) throw new Error('لا نسخة احتياطية: صدّر D1 أولاً')
  execSync(`npx wrangler d1 execute rafeeq --remote --yes --file ../${OUT}/import.sql`, { cwd: 'worker', stdio: 'inherit' })
}
