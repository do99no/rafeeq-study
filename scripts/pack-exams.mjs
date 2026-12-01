// يشفّر أوراق امتحانات الشهادة والتدريب إلى public/exams بمفتاح المكتبة نفسه (لا تُنشر الملفات مقروءة).
// المدخل: books-work/exams/catalog.json (خارج Git): [{ id, file, subject, title, year, session, kind, official, source, sourceUrl, answers, note }]
//   file: مسار PDF محلي في books-work/exams/files. official: نص الدليل على الرسمية أو null.
// المخرج: public/exams/index.bin (الفهرس مشفراً، على الموقع) و books-work/exams/sealed/<بصمة>.bin لكل ورقة،
// تُرفع إلى Workers KV (EXAMS) فيعطيها الخادم بجلسة فقط: لا تُنشر الملفات على الموقع العام.
// node scripts/pack-exams.mjs
import { createCipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { plainMath } from './plain-math.mjs'

const W = 'books-work'
const code = readFileSync(`${W}/library-code.txt`, 'utf8').trim()
const info = JSON.parse(readFileSync('public/library/info.json', 'utf8'))
const key = pbkdf2Sync(code, Buffer.from(info.salt, 'base64'), info.rounds, 32, 'sha256')
const seal = (buf) => {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  return Buffer.concat([iv, c.update(buf), c.final(), c.getAuthTag()])
}
const catalog = JSON.parse(readFileSync(`${W}/exams/catalog.json`, 'utf8'))
const OUT = 'books-work/exams/sealed'
mkdirSync(OUT, { recursive: true })
mkdirSync('public/exams', { recursive: true })
const index = []
const seen = new Map()
for (const e of catalog) {
  const buf = readFileSync(e.file)
  const hash = createHash('sha256').update(buf).digest('hex')
  // الورقة نفسها بأسماء مختلفة تُحفظ مرة واحدة
  if (seen.has(hash)) { console.log('duplicate of', seen.get(hash), '←', e.id); continue }
  seen.set(hash, e.id)
  let pages = 0
  try {
    const doc = await getDocument({ data: new Uint8Array(buf), verbosity: 0 }).promise
    pages = doc.numPages
    await doc.cleanup?.()
  } catch (err) {
    console.log('unreadable PDF, skipped:', e.id, String(err?.message ?? err).slice(0, 120))
    continue
  }
  const file = hash.slice(0, 16) + '.bin'
  if (!existsSync(`${OUT}/${file}`)) writeFileSync(`${OUT}/${file}`, seal(buf))
  index.push({ id: e.id, subject: e.subject, title: e.title, year: e.year ?? null, session: e.session ?? null, kind: e.kind, official: e.official ?? null, source: e.source, sourceUrl: e.sourceUrl, pages, file, answers: e.answers ?? null, ...(e.note ? { note: e.note } : {}), ...(e.solutionOf ? { solutionOf: e.solutionOf } : {}) })
}
// حلول رفيق التدريبية (scripts/solve-papers.mjs): ملف مشفر مستقل لكل ورقة، بحالة صريحة:
//   verified مكتمل ومتحقق منه بحل مستقل · pending مكتمل وينتظر التحقق · complete مادة لغوية/إنسانية لا يلزمها حل ثانٍ · failed فشل ويُعاد
const SCIENCE = ['الرياضيات', 'الفيزياء', 'الكيمياء', 'الأحياء', 'العلوم الهندسية']
const solveStatus = existsSync(`${W}/exams/solve-status.json`) ? JSON.parse(readFileSync(`${W}/exams/solve-status.json`, 'utf8')) : {}
for (const p of index) {
  const sf = `${W}/exams/solutions/${p.id}.json`
  if (!existsSync(sf)) {
    if (solveStatus[p.id]?.state === 'failed') p.ai = { state: 'failed', science: SCIENCE.includes(p.subject) }
    continue
  }
  const sol = JSON.parse(readFileSync(sf, 'utf8'))
  const science = SCIENCE.includes(p.subject)
  const disputed = (sol.disputed ?? []).map((d) => ({ q: plainMath(d.q), mine: plainMath(d.mine), theirs: d.theirs ? plainMath(d.theirs) : undefined, why: plainMath(d.why) }))
  const state = !science ? 'complete' : sol.verified ? 'verified' : 'pending'
  const body = Buffer.from(JSON.stringify({ md: plainMath(sol.md), verified: !!sol.verified, disputed, agreed: sol.agreed ?? null, unreadable: sol.unreadable ?? 0, model: sol.model, verifier: sol.verifier ?? null, at: sol.at }))
  const name = createHash('sha256').update(body).digest('hex').slice(0, 16) + '.bin'
  if (!existsSync(`${OUT}/${name}`)) writeFileSync(`${OUT}/${name}`, seal(body))
  p.ai = { file: name, state, verified: !!sol.verified, disputed: disputed.length, agreed: sol.agreed ?? null, science }
}
// الأوراق المستهدفة بالحل التدريبي (امتحانات سابقة منذ 2015 بلا مفتاح منشور) ولم تُحاوَل بعد: «لم يُحل بعد»
{
  const keyedIds = new Set(catalog.filter((x) => x.solutionOf).map((x) => x.solutionOf))
  for (const p of index) if (!p.ai && p.kind === 'past' && !p.solutionOf && !keyedIds.has(p.id) && (p.year ?? 0) >= 2015 && !/الحل|مفتاح/.test(p.title)) p.ai = { state: 'none', science: SCIENCE.includes(p.subject) }
}
// مفتاح الإجابة المربوط بورقته: يظهر زراً على الورقة (رسمي فقط بدليل الترويسة)
for (const k of index.filter((x) => x.solutionOf)) {
  const p = index.find((x) => x.id === k.solutionOf)
  if (!p) { delete k.solutionOf; continue }
  p.solution = k.id
  // رسمي فقط إن نصت الترويسة نفسها على أنه نموذج إجابة/تصحيح من جهة رسمية؛ وإلا حل منشور غير مؤكد الرسمية
  p.answers = k.official && /إجاب|اجاب|تصحيح|answer|marking/i.test(k.official) ? 'official' : 'unofficial'
}
// ملفات لم تعد في الفهرس تُحذف
const keep = new Set([...index.map((x) => x.file), ...index.filter((x) => x.ai?.file).map((x) => x.ai.file)])
for (const f of readdirSync(OUT)) if (!keep.has(f)) rmSync(`${OUT}/${f}`)
for (const f of readdirSync('public/exams')) if (f !== 'index.bin') rmSync(`public/exams/${f}`)
writeFileSync('public/exams/index.bin', seal(Buffer.from(JSON.stringify(index))))
const by = index.reduce((m, x) => ((m[x.subject] = (m[x.subject] ?? 0) + 1), m), {})
console.log('papers', index.length, JSON.stringify(by))
const st = index.filter((x) => x.ai).reduce((m, x) => ((m[x.ai.state] = (m[x.ai.state] ?? 0) + 1), m), {})
console.log('ai solutions', JSON.stringify(st))
