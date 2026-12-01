// يشفّر أوراق امتحانات الشهادة والتدريب إلى public/exams بمفتاح المكتبة نفسه (لا تُنشر الملفات مقروءة).
// المدخل: books-work/exams/catalog.json (خارج Git): [{ id, file, subject, title, year, session, kind, official, source, sourceUrl, answers, note }]
//   file: مسار PDF محلي في books-work/exams/files. official: نص الدليل على الرسمية أو null.
// المخرج: public/exams/index.bin (الفهرس مشفراً) و public/exams/<بصمة>.bin لكل ورقة.
// node scripts/pack-exams.mjs
import { createCipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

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
const OUT = 'public/exams'
mkdirSync(OUT, { recursive: true })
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
  index.push({ id: e.id, subject: e.subject, title: e.title, year: e.year ?? null, session: e.session ?? null, kind: e.kind, official: e.official ?? null, source: e.source, sourceUrl: e.sourceUrl, pages, file, answers: e.answers ?? null, ...(e.note ? { note: e.note } : {}) })
}
// ملفات لم تعد في الفهرس تُحذف
const keep = new Set(['index.bin', ...index.map((x) => x.file)])
for (const f of readdirSync(OUT)) if (!keep.has(f)) rmSync(`${OUT}/${f}`)
writeFileSync(`${OUT}/index.bin`, seal(Buffer.from(JSON.stringify(index))))
const by = index.reduce((m, x) => ((m[x.subject] = (m[x.subject] ?? 0) + 1), m), {})
console.log('papers', index.length, JSON.stringify(by))
