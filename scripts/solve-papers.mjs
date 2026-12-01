// حلول تدريبية يعدها رفيق لأوراق امتحانات الشهادة التي لا مفتاح إجابة منشوراً لها.
// - Gemini يقرأ ملف PDF الأصلي نفسه (لا نص OCR)، ويستخرج الأسئلة بترتيبها وترقيمها ثم يحلها خطوة خطوة.
// - العلوم والرياضيات: حل مستقل ثانٍ يقارن، وما اختلف فيه الحلان يُعلَّم «⚠ يحتاج مراجعة» ولا يُعرض كصحيح.
// - لا يُنسب أي حل إلى نموذج رسمي. المفاتيح من worker/.dev.vars (لا تُطبع)، ونماذج مجانية فقط.
// المخرج: books-work/exams/solutions/<id>.json. قابل للاستئناف (يتخطى ما حُل).
// node scripts/solve-papers.mjs [عدد]
import fs from 'node:fs'
const DIR = 'books-work/exams'
const OUT = `${DIR}/solutions`
fs.mkdirSync(OUT, { recursive: true })
const vars = fs.readFileSync('worker/.dev.vars', 'utf8').split(/\r?\n/)
const KEYS = vars.filter((l) => /^GEMINI_API_KEY(_\d+)?=/.test(l) && !l.startsWith('GEMINI_API_KEY_2=')).map((l) => l.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '')).filter(Boolean)
const MODELS = ['gemini-3.6-flash', 'gemini-3.8-flash']
const SCI = new Set(['الرياضيات', 'الفيزياء', 'الكيمياء', 'الأحياء', 'العلوم الهندسية'])
const cat = JSON.parse(fs.readFileSync(`${DIR}/catalog.json`, 'utf8'))
const keyed = new Set(cat.filter((x) => x.solutionOf).map((x) => x.solutionOf))
const LIMIT = Number(process.argv[2] ?? 200)
const todo = cat
  .filter((x) => x.kind === 'past' && !x.solutionOf && !keyed.has(x.id) && x.year >= 2015 && !/الحل|مفتاح/.test(x.title))
  .sort((a, b) => b.year - a.year)
  .filter((x) => !fs.existsSync(`${OUT}/${x.id}.json`))
  .slice(0, LIMIT)
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const dead = new Set()
async function gemini(parts, maxTokens = 32000) {
  for (const model of MODELS)
    for (let k = 0; k < KEYS.length; k++) {
      if (dead.has(`${k}:${model}`)) continue
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': KEYS[k] },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens } }),
        signal: AbortSignal.timeout(600_000),
      }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: { message: String(e) } }) }))
      const j = await r.json().catch(() => ({}))
      if (r.status === 429) { dead.add(`${k}:${model}`); continue }
      if (r.status === 503 || r.status === 0) { say('busy/timeout', model, 'key', k, String(j?.error?.message ?? '').slice(0, 80)); continue }
      if (!r.ok) { say('http', r.status, String(j?.error?.message ?? '').slice(0, 100)); continue }
      const text = (j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('')
      if (text.length > 200) return { text, model }
      say('empty', model, j.candidates?.[0]?.finishReason, JSON.stringify(j.usageMetadata ?? {}).slice(0, 120))
    }
  return null
}
const SOLVE = (p) => `هذه ورقة «${p.title}» (${p.subject}) من امتحانات الشهادة الثانوية السودانية، ملف PDF ممسوح.
المطلوب: حل تدريبي كامل للطالب، بالعربية (والإنجليزية لأسئلة اللغة الإنجليزية).
- انقل كل سؤال بترتيبه وترقيمه كما في الورقة (السؤال الأول، (أ)، (ب)…)، ثم حله مباشرة تحته.
- المسائل: خطوات الحل كاملة بالقوانين والتعويض والوحدات، والناتج النهائي واضحاً في سطر «الإجابة:».
- الاختيار من متعدد: الحرف الصحيح مع سبب قصير. المقالي: إجابة نموذجية مختصرة بالنقاط التي يُتوقع أن يُصحح عليها.
- إن لم تستطع قراءة سؤال أو جزء منه بوضوح فاكتب «⚠ غير مقروء في الورقة» ولا تخترع نصه. لا تذكر أرقام صفحات من كتب.
- لا تكتب أي تمهيد. صيغة Markdown: عنوان «## السؤال …» لكل سؤال رئيسي.`
const VERIFY = (p, sol) => `هذه ورقة «${p.title}» (${p.subject}). وهذا حل مقترح لها:
<<<
${sol}
>>>
حل كل مسألة وسؤال حسابي أو علمي بنفسك حلاً مستقلاً من الورقة (لا تعتمد على الحل المقترح)، ثم قارن.
أعد JSON فقط بهذا الشكل: {"agree":["رقم السؤال/الجزء"...],"disagree":[{"q":"رقم السؤال/الجزء","mine":"إجابتك المختصرة","why":"سبب الاختلاف"}]}`

let done = 0
for (const p of todo) {
  const pdf = fs.readFileSync(p.file).toString('base64')
  if (pdf.length > 19_000_000) { say('too big', p.id); continue }
  const doc = { inline_data: { mime_type: 'application/pdf', data: pdf } }
  const s = await gemini([doc, { text: SOLVE(p) }])
  if (!s) { say('quota/none — stopping', p.id); break }
  let verified = false
  let disputed = []
  if (SCI.has(p.subject)) {
    const v = await gemini([doc, { text: VERIFY(p, s.text) }], 16000)
    if (v) {
      try {
        const j = JSON.parse(v.text.slice(v.text.indexOf('{'), v.text.lastIndexOf('}') + 1))
        disputed = Array.isArray(j.disagree) ? j.disagree.slice(0, 40) : []
        verified = true
      } catch { /* تحقق غير مقروء: يبقى غير متحقق */ }
    }
  }
  fs.writeFileSync(`${OUT}/${p.id}.json`, JSON.stringify({ id: p.id, subject: p.subject, title: p.title, md: s.text, model: s.model, verified, disputed, at: Date.now() }, null, 1))
  done++
  say('ok', p.id, p.subject, p.year, s.model, SCI.has(p.subject) ? (verified ? `verified, disputed ${disputed.length}` : 'NOT verified') : 'language/humanities')
}
say('solved', done, 'of', todo.length)
