// العدد الحقيقي لحلول رفيق التدريبية وحالة الدروس الطويلة، يُكتب في docs/WORK_PROGRESS.md بين علامتين.
// الحالات من ملفات الحلول نفسها (لا من عدد الملفات المعالَجة): متحقق منه، ينتظر التحقق، مكتمل (لغوي/إنساني)، فشل، لم يُحاوَل.
// node scripts/solutions-report.mjs
import fs from 'node:fs'

const DIR = 'books-work/exams'
const cat = JSON.parse(fs.readFileSync(`${DIR}/catalog.json`, 'utf8'))
const keyed = new Set(cat.filter((x) => x.solutionOf).map((x) => x.solutionOf))
const SCI = new Set(['الرياضيات', 'الفيزياء', 'الكيمياء', 'الأحياء', 'العلوم الهندسية'])
const targets = cat.filter((x) => x.kind === 'past' && !x.solutionOf && !keyed.has(x.id) && x.year >= 2015 && !/الحل|مفتاح/.test(x.title))
const status = fs.existsSync(`${DIR}/solve-status.json`) ? JSON.parse(fs.readFileSync(`${DIR}/solve-status.json`, 'utf8')) : {}
const rows = {}
const tot = { all: 0, verified: 0, disputedParts: 0, pending: 0, complete: 0, failed: 0, untried: 0 }
for (const p of targets) {
  const r = (rows[p.subject] ??= { all: 0, verified: 0, disputedParts: 0, pending: 0, complete: 0, failed: 0, untried: 0 })
  r.all++
  tot.all++
  const f = `${DIR}/solutions/${p.id}.json`
  const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null
  const k = s ? (!SCI.has(p.subject) ? 'complete' : s.verified ? 'verified' : 'pending') : status[p.id]?.state === 'failed' ? 'failed' : 'untried'
  r[k]++
  tot[k]++
  if (s?.verified) { r.disputedParts += s.disputed?.length ?? 0; tot.disputedParts += s.disputed?.length ?? 0 }
}
const n = (x) => String(x)
const table = [
  '| المادة | أوراق بلا مفتاح | مكتمل ومتحقق منه | مواضع خلاف معلَّمة | مكتمل وينتظر التحقق | مكتمل (لغوي/إنساني) | فشل ويُعاد | لم يُحاوَل بعد |',
  '|---|---|---|---|---|---|---|---|',
  ...Object.entries(rows).map(([sub, r]) => `| ${sub} | ${n(r.all)} | ${SCI.has(sub) ? n(r.verified) : '—'} | ${SCI.has(sub) ? n(r.disputedParts) : '—'} | ${SCI.has(sub) ? n(r.pending) : '—'} | ${SCI.has(sub) ? '—' : n(r.complete)} | ${n(r.failed)} | ${n(r.untried)} |`),
  `| **المجموع** | **${n(tot.all)}** | **${n(tot.verified)}** | **${n(tot.disputedParts)}** | **${n(tot.pending)}** | **${n(tot.complete)}** | **${n(tot.failed)}** | **${n(tot.untried)}** |`,
].join('\n')

// الدروس الطويلة (scripts/supplement-unseen.mjs)
const sup = fs.existsSync('books-work/supplement-state.json') ? JSON.parse(fs.readFileSync('books-work/supplement-state.json', 'utf8')) : {}
const supDone = Object.values(sup).filter((x) => x.state === 'done')
const supPages = supDone.reduce((a, x) => a + x.pages.length, 0)
const supUnclear = supDone.reduce((a, x) => a + (x.unclear?.length ?? 0), 0)

const at = new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' })
const block = `<!-- solutions-report:start -->
**آخر تحديث آلي:** ${at} (بتوقيت القاهرة)، من \`node scripts/solutions-report.mjs\`.

${table}

- «مكتمل ومتحقق منه»: حلّه Gemini من الورقة نفسها، ثم حلّ نموذج ثانٍ مستقل نص الأسئلة دون أن يرى الحل، وقورنت الإجابتان؛ ما اختلفتا فيه معلَّم للطالب «يحتاج مراجعة».
- «ينتظر التحقق»: يظهر للطالب بزر «حل تدريبي غير متحقق منه» وتنبيه صريح بعدم الاعتماد عليه.
- «فشل ويُعاد» و«لم يُحاوَل بعد»: لا حل يُعرض، والورقة معلَّمة «لم يُحل بعد».
- الدروس الطويلة: صفحات أُكملت من صورها ${n(supPages)} في ${n(supDone.length)} دفعة، وغير مقروءة بوضوح ${n(supUnclear)} (تظهر للطالب «اقرأ من الكتاب بنفسك» مع زر فتح الصفحة).
<!-- solutions-report:end -->`
const doc = fs.readFileSync('docs/WORK_PROGRESS.md', 'utf8')
const re = /<!-- solutions-report:start -->[\s\S]*?<!-- solutions-report:end -->/
fs.writeFileSync('docs/WORK_PROGRESS.md', re.test(doc) ? doc.replace(re, block) : `${doc.trimEnd()}\n\n## حلول امتحانات الشهادة والدروس الطويلة: العدد الحقيقي\n\n${block}\n`)
console.log(JSON.stringify(tot))
