// بعد البناء: يقسم ملفات المكتبة الأكبر من 24 MiB إلى أجزاء (حد Cloudflare Pages للملف الواحد 25 MiB)،
// ويكتب dist/library/parts.json ليجمعها المتصفح (src/services/books/library.ts).
// --drop يحذف الملفات الأصلية الكبيرة (لنشر Cloudflare Pages)؛ دونه تبقى بجانب الأجزاء (GitHub Pages).
import fs from 'node:fs'
import path from 'node:path'
const DIR = path.resolve(process.argv.find((a) => a.startsWith('--dir='))?.slice(6) ?? 'dist/library')
// على Cloudflare Pages (البناء من Git) يضبط المتغير CF_PAGES=1 تلقائياً، فتُحذف الأصول الكبيرة هناك وحدها
const DROP = process.argv.includes('--drop') || process.env.CF_PAGES === '1'
const MAX = 24 * 1024 * 1024
const PART = 20 * 1024 * 1024
if (!fs.existsSync(DIR)) process.exit(0)
const parts = {}
for (const f of fs.readdirSync(DIR)) {
  const p = path.join(DIR, f)
  if (!fs.statSync(p).isFile() || /\.part\d+$/.test(f) || f === 'parts.json') continue
  const size = fs.statSync(p).size
  if (size <= MAX) continue
  const buf = fs.readFileSync(p)
  const n = Math.ceil(size / PART)
  for (let i = 0; i < n; i++) fs.writeFileSync(`${p}.part${i}`, buf.subarray(i * PART, Math.min(size, (i + 1) * PART)))
  parts[f] = n
  if (DROP) fs.rmSync(p)
}
// يُقرأ الملف السابق إن وُجد (التشغيل الثاني بـ --drop بعد أن قُسمت الملفات)
const prev = fs.existsSync(path.join(DIR, 'parts.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'parts.json'), 'utf8')) : {}
if (DROP) for (const f of Object.keys(prev)) if (fs.existsSync(path.join(DIR, f))) fs.rmSync(path.join(DIR, f))
fs.writeFileSync(path.join(DIR, 'parts.json'), JSON.stringify({ ...prev, ...parts }))
console.log('split-large:', JSON.stringify({ ...prev, ...parts }), DROP ? '(originals dropped)' : '')
