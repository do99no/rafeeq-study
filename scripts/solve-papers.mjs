// حلول تدريبية يعدها رفيق لأوراق امتحانات الشهادة التي لا مفتاح إجابة منشوراً لها. قابل للاستئناف.
//
// المراحل:
//  1) الحل: Gemini وحده يقرأ ملف PDF الأصلي (لا مزود آخر معتمد يقرأ الأوراق الممسوحة)، فينقل نص الأسئلة كاملاً ثم يحلها.
//     الحل «مكتمل» فقط إن انتهى الرد طبيعياً (STOP) ووُجد قسما الأسئلة والحل وعلامة النهاية؛ وإلا يُسجَّل فشلاً يُعاد.
//  2) التحقق المستقل (العلوم والرياضيات فقط): نموذج آخر يحل نص الأسئلة وحده دون أن يرى الحل المقترح،
//     ثم مقارنة الإجابتين؛ ما اختلفتا فيه يُعلَّم «يحتاج مراجعة». ترتيب المتحققين (كلها مجانية ومعتمدة سابقاً):
//       الرياضيات والفيزياء والكيمياء والعلوم الهندسية: Cloudflare gpt-oss-120b (عبر الخادم) ← ERNIE 5.5 Flash (OpenRouter) ← Gemini بنموذج غير نموذج الحل
//       الأحياء: Gemini بنموذج غير نموذج الحل فقط (لم يُعتمد غيره للأحياء)
//  الحالات: verified (مكتمل ومتحقق منه) · pending (مكتمل وينتظر التحقق) · complete (مادة لغوية/إنسانية، لا يلزمها حل ثانٍ)
//           · failed (فشل، يُعاد) · بلا ملف = لم يُحاول بعد. الفشل في books-work/exams/solve-status.json.
// لا يطبع مفاتيح. لا ينسب أي حل إلى نموذج رسمي. لا فوترة: ما يُرفض لنفاد الحصة المجانية يُترك للتشغيل التالي.
// node scripts/solve-papers.mjs [all|solve|verify] [عدد الأوراق]
import fs from 'node:fs'
import { pbkdf2Sync } from 'node:crypto'

const DIR = 'books-work/exams'
const OUT = `${DIR}/solutions`
const STATUS = `${DIR}/solve-status.json`
fs.mkdirSync(OUT, { recursive: true })
const vars = fs.readFileSync('worker/.dev.vars', 'utf8').split(/\r?\n/)
const val = (n) => vars.find((l) => l.startsWith(n + '='))?.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '')
// GEMINI_API_KEY_2: حسابه مرفوض (403)
const KEYS = vars.filter((l) => /^GEMINI_API_KEY(_\d+)?=/.test(l) && !l.startsWith('GEMINI_API_KEY_2=')).map((l) => val(l.split('=')[0])).filter(Boolean)
const MODELS = ['gemini-3.6-flash', 'gemini-3.8-flash']
const SCI = new Set(['الرياضيات', 'الفيزياء', 'الكيمياء', 'الأحياء', 'العلوم الهندسية'])
const CF_OK = new Set(['الرياضيات', 'الفيزياء', 'الكيمياء', 'العلوم الهندسية'])
const MODE = ['solve', 'verify'].includes(process.argv[2]) ? process.argv[2] : 'all'
const LIMIT = Number(process.argv[3] ?? 200)
const cat = JSON.parse(fs.readFileSync(`${DIR}/catalog.json`, 'utf8'))
const keyed = new Set(cat.filter((x) => x.solutionOf).map((x) => x.solutionOf))
const status = fs.existsSync(STATUS) ? JSON.parse(fs.readFileSync(STATUS, 'utf8')) : {}
const saveStatus = () => fs.writeFileSync(STATUS, JSON.stringify(status, null, 1))
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const solPath = (id) => `${OUT}/${id}.json`
const readSol = (id) => (fs.existsSync(solPath(id)) ? JSON.parse(fs.readFileSync(solPath(id), 'utf8')) : null)
const writeSol = (s) => fs.writeFileSync(solPath(s.id), JSON.stringify(s, null, 1))

/** كل الأوراق المستهدفة: امتحانات سابقة منذ 2015 بلا مفتاح إجابة منشور */
export const TARGETS = cat
  .filter((x) => x.kind === 'past' && !x.solutionOf && !keyed.has(x.id) && x.year >= 2015 && !/الحل|مفتاح/.test(x.title))
  .sort((a, b) => b.year - a.year)

// ───────── Gemini (يقرأ PDF) ─────────
const dead = new Set()
async function gemini(parts, { maxTokens = 32000, avoid } = {}) {
  // 503 ازدحام عابر: انتظار متدرج حتى 4 جولات؛ 429 نفاد حصة الحساب/النموذج: يُتخطى حتى التشغيل التالي
  for (let round = 0; round < 4; round++) {
    const r = await geminiOnce(parts, maxTokens, avoid)
    if (r) return r
    if (dead.size >= KEYS.length * MODELS.length) return { quota: true }
    say('gemini busy, waiting', 90 * (round + 1), 's')
    await sleep(90_000 * (round + 1))
  }
  return { busy: true }
}
async function geminiOnce(parts, maxTokens, avoid) {
  for (const model of MODELS.filter((m) => m !== avoid))
    for (let k = 0; k < KEYS.length; k++) {
      if (dead.has(`${k}:${model}`)) continue
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': KEYS[k] },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens } }),
        signal: AbortSignal.timeout(420_000),
      }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: { message: String(e) } }) }))
      const j = await r.json().catch(() => ({}))
      if (r.status === 429 || r.status === 403) { dead.add(`${k}:${model}`); continue }
      if (r.status === 503 || r.status === 0 || r.status === 500) continue
      if (!r.ok) { say('gemini http', r.status, String(j?.error?.message ?? '').slice(0, 100)); continue }
      const text = (j.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('')
      const finish = j.candidates?.[0]?.finishReason
      if (text.length > 100) return { text, model, finish }
      say('gemini empty', model, finish)
    }
  return null
}

// ───────── Cloudflare gpt-oss-120b عبر الخادم (الاحتياطي المعتمد للعلوم عدا الأحياء) ─────────
const W = 'https://rafeeq-ai.rafeeq-study.workers.dev'
const ORIGIN = 'https://do99no.github.io'
let tok = null
let cfDead = false
const api = (path, body, t) => fetch(W + path, { method: body ? 'POST' : 'GET', headers: { origin: ORIGIN, ...(body ? { 'content-type': 'application/json' } : {}), ...(t ? { authorization: 'Bearer s:' + t } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(600_000) })
async function adminToken() {
  if (tok) return tok
  const PW = fs.readFileSync('worker/.local/production-credentials.txt', 'utf8').match(/المسؤول[^:]*: (\S+)/)?.[1]
  if (!PW) return null
  const salt = await (await api('/auth/salt', { id: 'admin' })).json()
  const proof = Buffer.from(pbkdf2Sync(Buffer.from(PW.normalize('NFC')), Buffer.from(salt.salt, 'base64url'), salt.iters, 32, 'sha256')).toString('base64url')
  tok = (await (await api('/auth/login', { id: 'admin', ...(salt.legacy ? { password: PW } : { proof }) })).json()).token ?? null
  return tok
}
async function cloudflare(system, user) {
  if (cfDead) return null
  const t = await adminToken().catch(() => null)
  if (!t) { cfDead = true; return null }
  const r = await api('/chat', { provider: 'auto', domain: 'science', testFallback: true, maxTokens: 16000, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }, t).catch(() => null)
  if (!r) return null
  const raw = await r.text()
  if (r.status !== 200) {
    say('cloudflare', r.status, raw.slice(0, 80))
    if (r.status === 503 || r.status === 429) cfDead = true // الحصة المجانية اليومية
    return null
  }
  const text = raw.split('\n').filter((l) => l.startsWith('data: ') && !l.includes('[DONE]')).map((l) => { try { return JSON.parse(l.slice(6)).choices?.[0]?.delta?.content ?? '' } catch { return '' } }).join('')
  return text.length > 20 ? { text, model: 'cloudflare:gpt-oss-120b' } : null
}

// ───────── ERNIE 5.5 Flash المجاني عبر OpenRouter (معتمد للتجهيز العلمي، 50 طلباً يومياً) ─────────
const OR_KEY = val('OPENROUTER_API_KEY')
const OR_MODEL = 'baidu/ernie-5.5-flash-preview:free'
let orDead = !OR_KEY
async function ernie(system, user) {
  if (orDead) return null
  for (let i = 0; i < 4; i++) {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + OR_KEY, 'content-type': 'application/json', 'x-title': 'Rafeeq' },
      body: JSON.stringify({ model: OR_MODEL, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0.2, max_tokens: 16000, reasoning: { effort: 'medium' }, provider: { data_collection: 'deny' } }),
      signal: AbortSignal.timeout(600_000),
    }).catch(() => null)
    if (!r) continue
    const j = await r.json().catch(() => ({}))
    if (r.status === 429 && /temporarily|upstream/i.test(JSON.stringify(j))) { await sleep(20_000 * (i + 1)); continue }
    if (r.status === 429 || r.status === 402) { orDead = true; return null }
    if (!r.ok) { say('openrouter', r.status, String(j?.error?.message ?? '').slice(0, 80)); return null }
    const text = j.choices?.[0]?.message?.content ?? ''
    return text.length > 20 ? { text, model: 'openrouter:' + OR_MODEL } : null
  }
  return null
}

// ───────── التعليمات ─────────
const SOLVE = (p) => `هذه ورقة «${p.title}» (${p.subject}) من امتحانات الشهادة الثانوية السودانية، ملف PDF ممسوح.
أخرج ثلاثة أقسام بهذه العلامات حرفياً، كل علامة في سطر وحدها:
===الأسئلة===
نص كل أسئلة الورقة كاملاً بترتيبها وترقيمها كما في الورقة (السؤال الأول، (أ)، (ب)، 1، 2…)، بلا أي إجابة. اذكر المعطيات والأرقام والخيارات كما هي.
===الحل===
حل تدريبي كامل للطالب بالعربية (والإنجليزية لأسئلة اللغة الإنجليزية): انقل كل سؤال مختصراً بترقيمه ثم حله مباشرة تحته.
- المسائل: خطوات الحل كاملة بالقوانين والتعويض والوحدات، والناتج النهائي في سطر «الإجابة:».
- الاختيار من متعدد: الحرف الصحيح مع سبب قصير. الصواب والخطأ: الحكم مع تصحيح الخطأ. المقالي: إجابة نموذجية مختصرة بالنقاط التي يُصحح عليها.
- عنوان «## السؤال …» لكل سؤال رئيسي.
===النهاية===
قواعد: إن لم تستطع قراءة سؤال أو جزء منه بوضوح فاكتب «⚠ غير مقروء في الورقة» ولا تخترع نصه. لا تذكر أرقام صفحات من كتب. لا تمهيد.
لا تكتب LaTeX إطلاقاً (لا $ ولا \\frac ولا \\text): اكتب الرموز عادية مثل H₂O و Cu²⁺ و x² و √ و × و → و ⇌ و ° و Ω.`
const INDEPENDENT = (p) => `أنت تحل ورقة امتحان الشهادة الثانوية السودانية في مادة ${p.subject}. حل كل جزء من الأسئلة حلاً دقيقاً مستقلاً.
أعد JSON فقط: مصفوفة [{"q":"ترقيم الجزء كما في الورقة، مثل: الأول (أ) 3","a":"الإجابة النهائية المختصرة (الناتج بالوحدة، أو الحرف، أو صح/خطأ، أو الكلمة)"}] لكل جزء له إجابة محددة.
للأسئلة المقالية الطويلة اكتب أهم نقطتين فقط. لا LaTeX. إن كان الجزء «غير مقروء» فتخطّه.`
const COMPARE = `قارن بين إجابات حلّين مستقلين لورقة امتحان واحدة، جزءاً جزءاً. اعتبر الإجابتين متفقتين إن تساوى المعنى أو الناتج (مع فروق التقريب الصغيرة والوحدات المكافئة).
أعد JSON فقط: {"agree":["ترقيم الجزء"...],"disagree":[{"q":"ترقيم الجزء","mine":"إجابة الحل الثاني","theirs":"إجابة الحل المقترح","why":"سبب الاختلاف باختصار"}]}`

const section = (t, a, b) => {
  const i = t.indexOf(a)
  if (i < 0) return ''
  const j = b ? t.indexOf(b, i + a.length) : -1
  return t.slice(i + a.length, j < 0 ? undefined : j).trim()
}
const json = (t, open, close) => JSON.parse(t.slice(t.indexOf(open), t.lastIndexOf(close) + 1))

// ───────── الحل ─────────
async function solve(p) {
  const pdf = fs.readFileSync(p.file).toString('base64')
  if (pdf.length > 19_000_000) return { fail: 'الملف أكبر من حد الإرسال' }
  const s = await gemini([{ inline_data: { mime_type: 'application/pdf', data: pdf } }, { text: SOLVE(p) }])
  if (s.quota) return { stop: 'نفدت حصة Gemini المجانية على كل الحسابات' }
  if (s.busy) return { fail: 'Gemini مزدحم (503) طوال المحاولات' }
  const questions = section(s.text, '===الأسئلة===', '===الحل===')
  const md = section(s.text, '===الحل===', '===النهاية===')
  const ended = s.text.includes('===النهاية===') && s.finish === 'STOP'
  if (!questions || md.length < 300 || !ended) return { fail: `حل ناقص (${s.finish ?? 'بلا سبب'}${questions ? '' : '، بلا نص الأسئلة'})` }
  return { sol: { id: p.id, subject: p.subject, title: p.title, year: p.year, questions, md, model: s.model, unreadable: (md.match(/غير مقروء/g) ?? []).length, verified: false, disputed: [], at: Date.now(), v: 2 } }
}

// ───────── التحقق المستقل ─────────
async function independent(p, sol) {
  const user = `نص أسئلة الورقة (منقول من الورقة الممسوحة):\n<<<\n${sol.questions}\n>>>`
  const tries = [
    ...(CF_OK.has(p.subject) ? [() => cloudflare(INDEPENDENT(p), user), () => ernie(INDEPENDENT(p), user)] : []),
    async () => {
      const g = await gemini([{ text: `${INDEPENDENT(p)}\n\n${user}` }], { maxTokens: 16000, avoid: sol.model })
      return g?.text ? g : null
    },
  ]
  for (const t of tries) {
    const r = await t()
    if (!r) continue
    try {
      const answers = json(r.text, '[', ']')
      if (Array.isArray(answers) && answers.length) return { answers, model: r.model }
    } catch { say('independent unreadable', r.model) }
  }
  return null
}
async function compare(p, sol, ind) {
  const user = `الحل المقترح:\n<<<\n${sol.md}\n>>>\n\nإجابات الحل الثاني المستقل:\n<<<\n${JSON.stringify(ind.answers)}\n>>>`
  const tries = [
    ...(CF_OK.has(p.subject) ? [() => cloudflare(COMPARE, user), () => ernie(COMPARE, user)] : []),
    async () => {
      const g = await gemini([{ text: `${COMPARE}\n\n${user}` }], { maxTokens: 12000 })
      return g?.text ? g : null
    },
  ]
  for (const t of tries) {
    const r = await t()
    if (!r) continue
    try {
      const c = json(r.text, '{', '}')
      if (Array.isArray(c.agree) && Array.isArray(c.disagree)) return c
    } catch { say('compare unreadable', r.model) }
  }
  return null
}
async function verify(p, sol) {
  const ind = await independent(p, sol)
  if (!ind) return false
  const c = await compare(p, sol, ind)
  if (!c) return false
  writeSol({ ...sol, verified: true, verifier: ind.model, agreed: c.agree.length, disputed: c.disagree.slice(0, 60), verifiedAt: Date.now() })
  say('verified', p.id, p.subject, 'by', ind.model, `agree ${c.agree.length}, disputed ${c.disagree.length}`)
  return true
}

// ───────── التشغيل ─────────

let solved = 0
let verified = 0
async function verifyPending() {
  for (const p of TARGETS) {
    let sol = readSol(p.id)
    if (!sol || sol.verified || !SCI.has(p.subject)) continue
    if (cfDead && orDead && dead.size >= KEYS.length * MODELS.length) break
    // حل قديم بلا قسم أسئلة: نص الأسئلة يُستخرج من الحل نفسه (مهمة نقل نصي لا حل)، ثم يحلها المتحقق دون أن يرى الإجابات
    if (!sol.questions && CF_OK.has(p.subject)) {
      const ask = 'انقل من هذا الحل نص أسئلة الورقة وحدها بترتيبها وترقيمها كما وردت (مع المعطيات والخيارات)، واحذف كل إجابة وحل وتعليل وناتج. لا تضف شيئاً. أعد النص فقط.'
      const x = (await cloudflare(ask, sol.md)) ?? (await ernie(ask, sol.md))
      if (!x || x.text.length < 200) { say('verify pending', p.id, '(تعذر استخراج نص الأسئلة)'); continue }
      sol = { ...sol, questions: x.text.trim(), questionsFrom: 'solution-text' }
      writeSol(sol)
    }
    if (!sol.questions) continue
    // محاولة فاشلة حديثة (المتحقق الوحيد مزدحم): لا تُعاد قبل ساعة كي لا تؤخر حل الأوراق الجديدة
    if (sol.verifyTriedAt && Date.now() - sol.verifyTriedAt < 3_600_000) continue
    if (await verify(p, sol)) verified++
    else { writeSol({ ...sol, verifyTriedAt: Date.now() }); say('verify pending', p.id, '(لا متحقق متاح الآن)') }
  }
}
if (MODE !== 'solve') await verifyPending()
if (MODE !== 'verify') {
  // ما لم يُحل أولاً، ثم الحلول القديمة بلا نص أسئلة (تُعاد كي يمكن التحقق منها مستقلاً)
  // الأوراق التي فشلت سابقاً (ازدحام أو منع RECITATION) تُؤخَّر إلى آخر الدور كي لا تعطل الأوراق الجديدة، وتُعاد محاولتها لاحقاً
  const fresh = TARGETS.filter((p) => !readSol(p.id))
  const todo = [...fresh.filter((p) => status[p.id]?.state !== 'failed'), ...fresh.filter((p) => status[p.id]?.state === 'failed'), ...TARGETS.filter((p) => readSol(p.id) && !readSol(p.id).questions)].slice(0, LIMIT)
  let fails = 0
  for (const p of todo) {
    const r = await solve(p)
    if (r.stop) { say('stop:', r.stop); break }
    if (r.fail) {
      status[p.id] = { state: 'failed', reason: r.fail, tries: (status[p.id]?.tries ?? 0) + 1, at: Date.now() }
      saveStatus()
      say('failed', p.id, p.subject, p.year, r.fail)
      if (++fails >= 4) { say('stop: أربع إخفاقات متتالية، يُستأنف لاحقاً'); break }
      continue
    }
    fails = 0
    delete status[p.id]
    saveStatus()
    writeSol(r.sol)
    solved++
    say('solved', p.id, p.subject, p.year, r.sol.model)
    if (SCI.has(p.subject) && (await verify(p, r.sol))) verified++
  }
}
if (tok) await api('/auth/logout', {}, tok).catch(() => {})

// الملخص الحقيقي
const sum = { verified: 0, pending: 0, complete: 0, failed: 0, untried: 0 }
for (const p of TARGETS) {
  const s = readSol(p.id)
  if (s && (!SCI.has(p.subject) ? s.questions : true)) sum[!SCI.has(p.subject) ? 'complete' : s.verified ? 'verified' : 'pending']++
  else if (status[p.id]?.state === 'failed') sum.failed++
  else sum.untried++
}
say(`this run: solved ${solved}, verified ${verified} · totals of ${TARGETS.length}:`, JSON.stringify(sum))

