// طرق شرح إضافية لكل درس له حزمة (من الصفر، ومبسط، وتفصيلي، وخطوات الحل، وأمثلة، ومقارنة، وسبب ونتيجة، وتسلسل، وخريطة مفاهيم)
// تُولَّد مرة وتُحفظ في الحزمة (modes)، فيقرؤها الطالب فوراً دون ذكاء اصطناعي.
//
// node scripts/enrich-lessons.mjs science|other [حد]
//   science: الرياضيات والفيزياء والكيمياء والعلوم الهندسية عبر Cloudflare Workers AI (gpt-oss-120b، المعتمد احتياطياً)، فلا تُستهلك حصة Gemini
//   VIA=gemini مع science: عبر Gemini بنموذجه الرئيسي فقط (mainOnly)، وعند نفاد حصته يتولى Workers AI (المعتمد للمواد العلمية)
//   other:   بقية المواد عبر المجموعة المشتركة (Gemini)
// المدخل: مقاطع الكتاب المستشهد بها في الحزمة نفسها وشرحها المحفوظ، لا الكتاب كله. يُستأنف من حيث توقف (يتخطى ما له modes).
// لا يطبع أسراراً. يتوقف بأمان عند نفاد الحصة.
import { pbkdf2Sync } from 'node:crypto'
import fs, { appendFileSync, readFileSync } from 'node:fs'
import { createServer } from 'vite'

const W = 'https://rafeeq-ai.rafeeq-study.workers.dev'
const ORIGIN = 'https://do99no.github.io'
const KIND = process.argv[2] === 'other' ? 'other' : 'science'
const LIMIT = Number(process.argv[3] ?? 1000)
const SCI = ['الرياضيات', 'الفيزياء', 'الكيمياء', 'العلوم الهندسية']
const LOG = 'books-work/enrich.log'
const say = (t) => { console.log(t); appendFileSync(LOG, `${new Date().toISOString()} ${t}\n`) }

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } })
const P = await vite.ssrLoadModule('/src/services/study/prompts.ts')
await vite.close()

const b64u = (b) => Buffer.from(b).toString('base64url')
const req = async (path, { tok, method = 'GET', body } = {}) => {
  // انقطاع الشبكة: ثلاث محاولات بمهلة متزايدة قبل الاستسلام
  for (let i = 0; ; i++) {
    try {
      return await fetchOnce(path, { tok, method, body })
    } catch (e) {
      if (i >= 3) throw e
      await new Promise((res) => setTimeout(res, 5000 * (i + 1)))
    }
  }
}
const fetchOnce = async (path, { tok, method = 'GET', body } = {}) => {
  const r = await fetch(W + path, { method, headers: { origin: ORIGIN, ...(body ? { 'content-type': 'application/json' } : {}), ...(tok ? { authorization: 'Bearer s:' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return r
}
const PW = readFileSync('worker/.local/production-credentials.txt', 'utf8').match(/المسؤول[^:]*: (\S+)/)[1]
const salt = await (await req('/auth/salt', { method: 'POST', body: { id: 'admin' } })).json()
const tok = (await (await req('/auth/login', { method: 'POST', body: { id: 'admin', ...(salt.legacy ? { password: PW } : { proof: b64u(pbkdf2Sync(Buffer.from(PW.normalize('NFC')), Buffer.from(salt.salt, 'base64url'), salt.iters, 32, 'sha256')) }) } })).json()).token
if (!tok) throw new Error('admin login failed')

const SYSTEM = (subject) => `${P.TUTOR}
${P.subjectGuide([subject])}
أنت تُعدّ لطالب الثالث الثانوي السوداني «طرق شرح إضافية» لدرس له شرح محفوظ. كل طريقة لها غرض مختلف: لا تكرر الشرح المحفوظ ولا تكرر طريقة في أخرى.
المرجع هو المقاطع المرقمة من الكتاب. كل معلومة منها يتبعها رقم مقطعها [n]. لا تكتب أرقام صفحات. ما تضيفه من عندك (تشبيه، مثال، مسألة تدريب) في سطور تبدأ بـ > وبلا أرقام مقاطع.
«رفيق» اسمك أنت (المدرّس)، فلا تخاطب الطالب بـ«يا رفيق» ولا تبدأ بتحية. اكتب بالعربية وحدها؛ لا كلمات إنجليزية داخل الجمل إلا مصطلحاً ورد في الكتاب أو صيغة علمية، ومعه مسافة.
نصوص فروع خريطة المفاهيم بلا أرقام مقاطع (الرقم في الحقل "n" فقط).
أخرج JSON صالحاً فقط، دون أي نص قبله أو بعده، ودون \`\`\`.`

const ASK = (subject, title) => `أعدّ لدرس «${title}» هذا الكائن JSON (القيمة "" لأي طريقة لا تناسب الدرس، ولا تكتب شيئاً لملء الفراغ):
{
 "zero": "شرح من الصفر لطالب لا يعرف شيئاً عن الموضوع: ما الفكرة، ولماذا ندرسها، والمصطلحات الأساسية بمعنى بسيط، ثم الفكرة خطوة خطوة (180–350 كلمة، Markdown)",
 "simple": "شرح مبسط جداً بلغة يومية وتشبيه واحد مناسب (100–220 كلمة)",
 "detailed": "شرح تفصيلي متعمق: كل مفهوم وعلاقاته وحالاته الخاصة وما يخلط فيه الطلاب (300–600 كلمة، بعناوين ###)",
 "solve": "${SCI.includes(subject) ? 'خطوات حل مسائل هذا الدرس بطريقة عامة: كيف تقرأ المسألة، وتحدد المعطيات والمطلوب والقانون، وتعوض بالوحدات، وتتحقق من الناتج، ثم مسألة واحدة من الكتاب أو مثله محلولة بهذه الخطوات' : 'خطوات الإجابة عن أسئلة هذا الدرس في الامتحان (كيف تُبنى الإجابة)'}",
 "examples": "مثالان أو ثلاثة إضافية في سطور > ${SCI.includes(subject) ? 'كل مثال مسألة محلولة كاملة بالمعطيات والقانون والتعويض والناتج بوحدته، ثم «التحقق:» بطريقة ثانية أو بالتعويض العكسي' : 'كل مثال مع شرح موجز'}",
 "compare": "جدول مقارنة Markdown إن كان في الدرس مفاهيم متقابلة، وإلا \\"\\"",
 "cause": "قائمة «السبب ← النتيجة» إن كان في الدرس علاقات سببية، وإلا \\"\\"",
 "sequence": "قائمة مرقمة لمراحل أو خطوات أو تسلسل منطقي إن وُجد، وإلا \\"\\"",
 "concept": { "label": "عنوان الدرس", "children": [ { "label": "العلاقة: المفهوم (مثل «يتكون من: …» أو «يؤدي إلى: …»)", "n": 1, "children": [] } ] }
}
خريطة المفاهيم: من 4 إلى 9 فروع، وكل فرع يبدأ بالعلاقة ثم المفهوم، و"n" رقم المقطع إن كان من الكتاب.`

const lessonInput = (p) => {
  const passages = (p.cites ?? []).map((c) => `[${c.n}] (ص ${c.page}${c.weak ? '، سقطت منها معادلات في القراءة الآلية' : ''}):\n${String(c.quote ?? '').slice(0, 1800)}`).join('\n\n')
  const explained = (p.steps ?? []).map((s, i) => `${i + 1}. ${s.title}\n${s.text}`).join('\n\n').slice(0, 9000)
  const terms = [...(p.terms ?? []).map((x) => `- ${x.term}: ${x.def}`), ...(p.laws ?? []).map((x) => `- ${x.name}: ${x.formula ?? ''} ${x.meaning ?? ''}`)].join('\n').slice(0, 3000)
  return `المقاطع:\n\n${passages}\n\n---\nالشرح المحفوظ للدرس (لا تكرره):\n${explained}\n\nالمصطلحات والقوانين:\n${terms}`
}

/**
 * JSON متسامح: النموذج يكتب أحياناً هروباً غير صالح (مثل \` أو \( ) أو يكتب خريطة المفاهيم نصاً مهروباً.
 * يُحذف الهروب غير الصالح؛ وإن بقي الخلل في الخريطة وحدها تؤخذ بقية الطرق وتُقرأ الخريطة منفردة.
 */
/** أسطر جديدة وعلامات جدولة خام داخل النصوص: تُهرَّب (خارج النصوص تبقى فواصل عادية) */
function escapeControls(s) {
  let out = ''
  let inStr = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '"' && s[i - 1] !== '\\') inStr = !inStr
    if (inStr && ch === '\n') out += '\\n'
    else if (inStr && ch === '\t') out += '\\t'
    else if (inStr && ch === '\r') continue
    else out += ch
  }
  return out
}
function parseJson(t) {
  const s = escapeControls(t.replace(/^[\s\S]*?(\{)/, '$1').replace(/\}[^}]*$/, '}').replace(/\\u(?![0-9a-fA-F]{4})/g, 'u').replace(/\\(["\\/bfnrtu])|\\/g, (m, c) => (c ? m : '')))
  try {
    return JSON.parse(s)
  } catch {
    const at = s.lastIndexOf('"concept"')
    if (at < 0) throw new Error('parse')
    const head = JSON.parse(s.slice(0, at).replace(/,\s*$/, '') + '}')
    let concept
    try {
      const raw = s.slice(at).replace(/^"concept"\s*:\s*/, '').replace(/\\n/g, '\n').replace(/\\"/g, '"')
      concept = JSON.parse(raw.slice(0, raw.lastIndexOf('}', raw.length - 2) + 1))
    } catch {}
    return { ...head, ...(concept ? { concept } : {}) }
  }
}
/** تنظيف: أرقام مقاطع غير موجودة تُحذف، وأي «ص 12» من عند النموذج يُحذف */
function clean(text, ns) {
  return String(text ?? '')
    // «رفيق» اسم المدرّس: لا يُخاطَب به الطالب (يحدث رغم التعليمات أحياناً)
    .replace(/(?:أهلاً|أهلا|مرحباً|مرحبا)\s+(?:بك\s+)?يا\s+رفيق[.!،:]?\s*/g, '')
    .replace(/[،,]?\s*يا\s+رفيق(?=[\s.!،؟?:])/g, '')
    .replace(/\\(?:Rightarrow|implies)/g, '⇒').replace(/\\(?:Leftrightarrow|iff)/g, '⇔').replace(/\\([a-zA-Z]+)/g, '$1').replace(/\[(\d+)\]/g, (m, n) => (ns.has(Number(n)) ? m : '')).replace(/\(?\s*(?:ص|صفحة)\s*[\d٠-٩]+\s*\)?/g, '').trim()
}
const cleanNode = (x, ns, depth = 0) => (x && typeof x.label === 'string' && depth < 4 ? { label: x.label.slice(0, 160), ...(ns.has(Number(x.n)) ? { n: Number(x.n) } : {}), ...(Array.isArray(x.children) && x.children.length ? { children: x.children.slice(0, 9).map((c) => cleanNode(c, ns, depth + 1)).filter(Boolean) } : {}) } : null)

// VIA=openrouter:<model>: النموذج المجاني مباشرة من هذا الجهاز (المفتاح من worker/.dev.vars، لا يُطبع ولا يُرفع)
const OR_MODEL = /^openrouter:(.+:free)$/.exec(process.env.VIA ?? '')?.[1]
const OR_KEY = OR_MODEL ? readFileSync('worker/.dev.vars', 'utf8').split(/\r?\n/).find((l) => l.startsWith('OPENROUTER_API_KEY='))?.slice(19).replace(/^["']|["']$/g, '') : undefined
if (OR_MODEL && !OR_KEY) throw new Error('OPENROUTER_API_KEY missing')
async function openrouter(messages, attempt = 0) {
  const o = await openrouterOnce(messages)
  // ازدحام مؤقت عند المشغّل المجاني (ليس حدّنا اليومي): انتظار متدرج ثم إعادة المحاولة
  if (o.busy && attempt < 6) {
    await new Promise((res) => setTimeout(res, 20000 * (attempt + 1)))
    return openrouter(messages, attempt + 1)
  }
  return o
}
async function openrouterOnce(messages) {
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + OR_KEY, 'content-type': 'application/json', 'x-title': 'Rafeeq' },
    // نماذج مجانية فقط، ولا يُوجَّه الطلب إلى مشغّل يحتفظ بالمدخلات أو يدرّب عليها
    body: JSON.stringify({ model: OR_MODEL, messages, temperature: 0.2, max_tokens: 16000, reasoning: { effort: 'medium' }, provider: { data_collection: 'deny' } }),
  })
  const j = await r.json().catch(() => ({}))
  if (r.status === 429 && /temporarily rate-limited|upstream/i.test(JSON.stringify(j))) return { error: 'quota', busy: true, status: 429 }
  if (r.status === 429 || r.status === 402) return { error: 'quota', status: r.status }
  if (!r.ok) return { error: `http ${r.status} ${String(j?.error?.message ?? '').slice(0, 80)}`, status: r.status }
  return { text: j.choices?.[0]?.message?.content ?? '', model: 'openrouter:' + (j.model ?? OR_MODEL) }
}

async function generate(p) {
  const science = SCI.includes(p.subject)
  if (OR_MODEL) {
    const o = await openrouter([{ role: 'system', content: SYSTEM(p.subject) }, { role: 'user', content: `${lessonInput(p)}\n\n---\n${ASK(p.subject, p.title)}` }])
    if (o.error) return o
    return finish(p, o.text, o.model)
  }
  const body = { provider: 'auto', maxTokens: 9000, ...(science ? { domain: 'science', ...(process.env.VIA === 'gemini' ? { mainOnly: true } : { testFallback: true }) } : {}), messages: [{ role: 'system', content: SYSTEM(p.subject) }, { role: 'user', content: `${lessonInput(p)}\n\n---\n${ASK(p.subject, p.title)}` }] }
  const r = await req('/chat', { tok, method: 'POST', body })
  const raw = await r.text()
  if (r.status !== 200) return { error: (() => { try { return JSON.parse(raw).code } catch { return `http ${r.status}` } })(), status: r.status }
  const text = raw.split('\n').filter((l) => l.startsWith('data: ') && !l.includes('[DONE]')).map((l) => { try { return JSON.parse(l.slice(6)).choices?.[0]?.delta?.content ?? '' } catch { return '' } }).join('')
  const model = decodeURIComponent(r.headers.get('x-rafeeq-model') ?? '')
  return finish(p, text, model)
}

function finish(p, text, model) {
  try {
    const j = parseJson(text)
    const ns = new Set((p.cites ?? []).map((c) => c.n))
    const modes = {}
    for (const k of ['zero', 'simple', 'detailed', 'solve', 'examples', 'compare', 'cause', 'sequence']) {
      const v = clean(j[k], ns)
      if (v.length > 40) modes[k] = v
    }
    const concept = cleanNode(j.concept, ns)
    if (concept?.children?.length >= 3) modes.concept = concept
    if (!modes.zero || !modes.simple || !modes.detailed) return { error: 'incomplete' }
    // تحقق قبل النشر: كلمة لاتينية ملتصقة بحروف عربية (عطب توليد مثل «التماocken») يُرفض الناتج كله ويُعاد لاحقاً
    if (p.subject !== 'اللغة الإنجليزية') {
      const bad = Object.entries(modes).find(([k, v]) => typeof v === 'string' && /[ء-ي][A-Za-z]{3,}|[A-Za-z]{3,}[ء-ي]/.test(v.replace(/`[^`]*`/g, '')) && k !== 'model')
      if (bad) return { error: `garbled (${bad[0]})` }
    }
    return { modes: { ...modes, model, at: Date.now() } }
  } catch {
    try { fs.mkdirSync('books-work/enrich-fail', { recursive: true }); fs.writeFileSync(`books-work/enrich-fail/${p.bookId}-${p.sectionId}.txt`, text) } catch {}
    return { error: 'parse' }
  }
}

const idx = await (await req('/lessons', { tok })).json()
const books = [...new Set(idx.lessons.map((l) => l.bookId))]
let done = 0
const ordered = []
for (const b of books) {
  const j = await (await req('/lessons/' + b, { tok })).json()
  for (const p of j.lessons ?? []) {
    const isSci = SCI.includes(p.subject)
    if ((KIND === 'science') !== isSci) continue
    if (p.status !== 'ai' || p.modes?.zero) continue
    ordered.push({ book: b, p })
  }
}
// الدروس التي شرحها المحفوظ قصير أولاً (طرقها الإضافية تكمل عمقها)
const words = (p) => p.steps.map((s) => s.text).join(' ').split(/\s+/).length
ordered.sort((a, b) => words(a.p) - words(b.p))
say(`${KIND}: ${ordered.length} lessons without modes`)
// SHARD=i/n: مسارات متوازية لا تتداخل (ترتيب ثابت حسب معرّف القسم)، وREVERSE=1 يبدأ من آخر القائمة
if (process.env.SHARD) {
  const [i, n] = process.env.SHARD.split('/').map(Number)
  const h = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
  ordered.splice(0, ordered.length, ...ordered.filter((x) => h(x.book + '/' + x.p.sectionId) % n === i))
}
if (process.env.REVERSE) ordered.reverse()
// ONLY: دروس محددة بعناوينها (مفصولة بـ |). DRY=<مجلد>: يُحفظ الناتج هناك للمراجعة ولا يُنشر
const ONLY = process.env.ONLY ? process.env.ONLY.split('|') : null
const DRY = process.env.DRY
for (const { book, p } of ordered) {
  if (done >= LIMIT) break
  if (ONLY && !ONLY.some((t) => p.title.includes(t))) continue
  const g = await generate(p).catch((e) => ({ error: 'network: ' + String(e?.code ?? e?.message ?? e).slice(0, 40) }))
  if (g.error === 'quota') { say(`quota reached, stopping safely after ${done}`); break }
  if (g.error) { say(`skip «${p.title}» (${p.subject}): ${g.error}`); continue }
  if (DRY) {
    fs.mkdirSync(DRY, { recursive: true })
    fs.writeFileSync(`${DRY}/${p.sectionId}-${p.title.slice(0, 40).replace(/[\\/:*?"<>|]/g, '_')}.json`, JSON.stringify({ subject: p.subject, title: p.title, model: g.modes.model, modes: g.modes }, null, 1))
    done++
    say(`dry «${p.title}» via ${g.modes.model}`)
    continue
  }
  // أحدث نسخة من الحزمة قبل الحفظ مباشرة: لا يُمحى تعديل جرى أثناء التوليد (تصحيح بند، أو تجهيز جديد)
  const fresh = ((await (await req('/lessons/' + book, { tok })).json()).lessons ?? []).find((x) => x.sectionId === p.sectionId)
  if (!fresh || fresh.status !== 'ai' || fresh.modes?.zero) { say(`skip «${p.title}»: changed meanwhile`); continue }
  const pack = { ...fresh, modes: g.modes }
  delete pack.status
  delete pack.updated
  const r = await req(`/admin/lessons/${encodeURIComponent(book)}/${encodeURIComponent(p.sectionId)}`, { tok, method: 'PUT', body: { pack } })
  if (!r.ok) { say(`save failed «${p.title}»: ${r.status}`); continue }
  done++
  say(`ok «${p.title}» (${p.subject}) ${Object.keys(g.modes).filter((k) => k !== 'model' && k !== 'at').join(',')} via ${g.modes.model}`)
  await new Promise((res) => setTimeout(res, 1500))
}
say(`${KIND}: enriched ${done}`)
