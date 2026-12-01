// إكمال الدروس الطويلة التي لم يطّلع رفيق على بعض صفحاتها عند التجهيز (صفحات ممسوحة تجاوزت حد الصور في الطلب الواحد).
// لكل درس: تُرسم الصفحات غير المقروءة صوراً من ملف الكتاب الأصلي، ويقرؤها Gemini (النموذج الرئيسي، يقرأ الصور)،
// فيكتب شرح هذه الصفحات وحدها مع مصطلحاتها وقوانينها وأسئلة فهم من نصها (بلا مسائل بأرقام مخترعة)،
// وتُضاف إلى حزمة الدرس نفسها مع مقاطع جديدة مستشهد بها (صفحة كل مقطع). ما لم يُقرأ بوضوح يُقال فيه «راجع الصفحة».
// بعد النجاح: unseen = [] وتُسجَّل الصفحات في supplement. لا يُمس شيء آخر في الحزمة. قابل للاستئناف.
// node scripts/supplement-unseen.mjs [list|go] [عدد الدروس]
import fs from 'node:fs'
import { pbkdf2Sync } from 'node:crypto'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createCanvas } from '@napi-rs/canvas'

// مثل scripts/ocr-books.mjs (لا يُستورد منه: له تشغيل خاص به عند التحميل)
const pdfDir = (d) => new URL(`../node_modules/pdfjs-dist/${d}/`, import.meta.url).href.replace('file:///', '')
const open = (f) => pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(f)), cMapUrl: pdfDir('cmaps'), cMapPacked: true, standardFontDataUrl: pdfDir('standard_fonts'), wasmUrl: pdfDir('wasm'), verbosity: 0 }).promise
async function jpeg(doc, n, width) {
  const page = await doc.getPage(n)
  const v = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: width / v.width })
  const c = createCanvas(Math.floor(viewport.width), Math.floor(viewport.height))
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, c.width, c.height)
  await page.render({ canvas: c, canvasContext: ctx, viewport }).promise
  page.cleanup()
  return c.toBuffer('image/jpeg', 85)
}

const MODE = process.argv[2] === 'go' ? 'run' : 'list'
const LIMIT = Number(process.argv[3] ?? 50)
const W = 'https://rafeeq-ai.rafeeq-study.workers.dev'
const ORIGIN = 'https://do99no.github.io'
const LOG = 'books-work/supplement.log'
const say = (...a) => { const t = `${new Date().toISOString().slice(11, 19)} ${a.join(' ')}`; console.log(t); fs.appendFileSync(LOG, t + '\n') }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const vars = fs.readFileSync('worker/.dev.vars', 'utf8').split(/\r?\n/)
const val = (n) => vars.find((l) => l.startsWith(n + '='))?.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '')
const KEYS = vars.filter((l) => /^GEMINI_API_KEY(_\d+)?=/.test(l) && !l.startsWith('GEMINI_API_KEY_2=')).map((l) => val(l.split('=')[0])).filter(Boolean)
// النموذجان الرئيسيان فقط (لا نموذج أخف للمحتوى العلمي)
const MODELS = ['gemini-3.6-flash', 'gemini-3.8-flash']

const api = (path, { tok, method = 'GET', body } = {}) => fetch(W + path, { method, headers: { origin: ORIGIN, ...(body ? { 'content-type': 'application/json' } : {}), ...(tok ? { authorization: 'Bearer s:' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120_000) })
const PW = fs.readFileSync('worker/.local/production-credentials.txt', 'utf8').match(/المسؤول[^:]*: (\S+)/)?.[1]
const salt = await (await api('/auth/salt', { method: 'POST', body: { id: 'admin' } })).json()
const proof = Buffer.from(pbkdf2Sync(Buffer.from(PW.normalize('NFC')), Buffer.from(salt.salt, 'base64url'), salt.iters, 32, 'sha256')).toString('base64url')
const tok = (await (await api('/auth/login', { method: 'POST', body: { id: 'admin', ...(salt.legacy ? { password: PW } : { proof }) } })).json()).token
if (!tok) throw new Error('admin login failed')

const idx = await (await api('/lessons', { tok })).json()
const books = [...new Set((idx.lessons ?? idx.packs ?? idx ?? []).map((x) => x.bookId))]
const todo = []
// صفحات لم تُحاوَل بعد (ما حوول ولم يُقرأ بوضوح يبقى في unseen ليراجعه الطالب في الكتاب، ولا يُعاد بلا نهاية)
const tried = (p) => (Array.isArray(p.supplement) ? p.supplement : p.supplement ? [p.supplement] : []).flatMap((x) => x.pages ?? [])
const left = (p) => (Array.isArray(p.unseen) ? p.unseen : []).filter((pg) => !tried(p).includes(pg))
for (const b of books) {
  const j = await (await api('/lessons/' + encodeURIComponent(b), { tok })).json()
  for (const p of j.lessons ?? []) if (left(p).length) todo.push(p)
}
for (const p of todo) say('unseen', p.subject, '|', p.title, '|', p.bookId, `p${p.from}-${p.to}`, 'to read:', left(p).join(','))
say('lessons with unseen pages:', todo.length)

const report = JSON.parse(fs.readFileSync('books-work/report.json', 'utf8'))
const dead = new Set()
async function gemini(parts) {
  for (let round = 0; round < 5; round++) {
    for (const model of MODELS)
      for (let k = 0; k < KEYS.length; k++) {
        if (dead.has(`${k}:${model}`)) continue
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': KEYS[k] },
          body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.2, maxOutputTokens: 32000, responseMimeType: 'application/json' } }),
          signal: AbortSignal.timeout(420_000),
        }).catch(() => ({ ok: false, status: 0, json: async () => ({}) }))
        const j = await r.json().catch(() => ({}))
        if (r.status === 429 || r.status === 403) { dead.add(`${k}:${model}`); continue }
        if (!r.ok) continue
        const text = (j.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('')
        if (j.candidates?.[0]?.finishReason === 'STOP' && text.length > 200) return { text, model }
      }
    if (dead.size >= KEYS.length * MODELS.length) return { quota: true }
    say('gemini busy, waiting', 90 * (round + 1), 's')
    await sleep(90_000 * (round + 1))
  }
  return { busy: true }
}

const PROMPT = (p, pages, base) => `أنت تُكمل تجهيز درس «${p.title}» (${p.subject}) من كتاب «${p.bookTitle}» لطالب الثالث الثانوي السوداني.
المرفق صور الصفحات ${pages.join('، ')} من الدرس، وهي صفحات لم يدخل محتواها في الشرح المحفوظ. رقم مقطع كل صفحة: ${pages.map((pg, i) => `ص ${pg} = [${base + i}]`).join('، ')}.
اكتب من هذه الصور وحدها (لا من خارجها) JSON بهذا الشكل:
{
 "steps": [{"title": "عنوان الفكرة", "text": "شرح واضح لما في الصفحة بترتيبها (حتى 350 كلمة، Markdown)، وكل معلومة يتبعها رقم مقطعها [n]", "check": {"q": "سؤال فهم قصير", "answer": "إجابته", "n": رقم المقطع}}],
 "terms": [{"term": "", "def": "", "n": 0}],
 "laws": [{"name": "", "formula": "بالرموز العادية بين \` \`", "meaning": "", "n": 0}],
 "qa": [{"q": "", "a": "", "n": 0}],
 "cards": [{"type": "term|law|question|fact|example", "front": "", "back": "", "n": 0}],
 "quiz": [{"level": "easy|medium|hard", "type": "mcq|tf|fill|short|reason", "q": "", "options": ["للاختيار فقط: أربعة"], "answer": "في الاختيار نص الخيار الصحيح حرفياً، وفي صح وخطأ: صح أو خطأ", "why": "", "n": 0}],
 "worksheet": [{"type": "short|reason|essay|fill", "q": "", "answer": "", "n": 0}],
 "unclear": [رقم كل صفحة لم تستطع قراءة جزء مهم منها]
}
الشروط: steps من 1 إلى 4 تغطي كل الصفحات المرفقة، qa من 2 إلى 5، cards من 3 إلى 8، quiz من 4 إلى 8، worksheet من 2 إلى 4.
- "n" رقم المقطع (${base}–${base + pages.length - 1}) الذي أُخذت منه المعلومة.
- انقل الأرقام والرموز والمعادلات والأمثلة المحلولة من الصور كما هي؛ ما لم تقرأه بوضوح فلا تكتبه، واكتب «راجع الصفحة في الكتاب». لا تخترع مسائل بأرقام جديدة.
- لا LaTeX ولا $، ولا أرقام صفحات داخل النصوص (الرقم في "n" فقط). «رفيق» اسمك فلا تخاطب الطالب به. JSON صالح فقط.`

const STATE = 'books-work/supplement-state.json'
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {}
const str = (v) => (typeof v === 'string' ? v.trim() : '')
let done = 0
if (MODE === 'run') {
  for (const p of todo.slice(0, LIMIT)) {
    const rep = report.find((r) => r.id === p.bookId && !r.note)
    if (!rep) { say('no source file for', p.bookId); continue }
    const doc = await open(rep.file)
    // 12 صفحة على الأكثر في الطلب الواحد؛ الباقي في تشغيل تالٍ
    const pages = left(p).slice(0, 12)
    const base = Math.max(0, ...p.cites.map((c) => c.n)) + 1
    const parts = []
    for (const pg of pages) parts.push({ inline_data: { mime_type: 'image/jpeg', data: (await jpeg(doc, pg, 1500)).toString('base64') } })
    parts.push({ text: PROMPT(p, pages, base) })
    const g = await gemini(parts)
    if (g.quota) { say('stop: نفدت حصة Gemini'); break }
    if (g.busy) { state[p.sectionId] = { state: 'failed', reason: 'Gemini مزدحم', at: Date.now() }; fs.writeFileSync(STATE, JSON.stringify(state, null, 1)); say('failed busy', p.title); continue }
    let j
    try { j = JSON.parse(g.text.slice(g.text.indexOf('{'), g.text.lastIndexOf('}') + 1)) } catch { say('unreadable json', p.title); continue }
    const ok = (n) => Number.isInteger(Number(n)) && Number(n) >= base && Number(n) < base + pages.length
    const N = (n) => (ok(n) ? Number(n) : base)
    const fixCites = (t) => str(t).replace(/\[(\d+)\]/g, (m, n) => (ok(n) || p.cites.some((c) => c.n === Number(n)) ? m : '')).replace(/\(?\s*(?:ص|صفحة)\s*[\d٠-٩]+\s*\)?/g, '')
    const steps = (j.steps ?? []).filter((s) => str(s.title) && str(s.text)).map((s) => ({ title: str(s.title), text: fixCites(s.text), ...(s.check?.q ? { check: { q: str(s.check.q), answer: str(s.check.answer), n: N(s.check.n) } } : {}) }))
    if (!steps.length) { say('no steps', p.title); continue }
    const quiz = (j.quiz ?? []).filter((q) => str(q.q) && str(q.answer)).map((q) => {
      const type = ['mcq', 'tf', 'fill', 'short', 'reason'].includes(q.type) ? q.type : 'short'
      const level = ['easy', 'medium', 'hard'].includes(q.level) ? q.level : 'medium'
      if (type === 'mcq' && !(Array.isArray(q.options) && q.options.length >= 3 && q.options.includes(q.answer))) return null
      if (type === 'tf' && !['صح', 'خطأ', 'خطا'].includes(str(q.answer))) return null
      return { type, level, q: str(q.q), ...(type === 'mcq' ? { options: q.options.map(str) } : type === 'tf' ? { options: ['صح', 'خطأ'] } : {}), answer: type === 'tf' ? (str(q.answer) === 'صح' ? 'صح' : 'خطأ') : str(q.answer), why: fixCites(q.why), n: N(q.n) }
    }).filter(Boolean)
    // مقطع جديد لكل صفحة: نصها المقروء آلياً إن وُجد، وإلا إشارة إلى صورتها
    const ocrText = (pg) => {
      const f = `books-work/ocr/${p.bookId}/${pg}.json`
      if (!fs.existsSync(f)) return ''
      try { return (JSON.parse(fs.readFileSync(f, 'utf8')).lines ?? []).map((l) => l.t).join(' ').trim() } catch { return '' }
    }
    const newCites = pages.map((pg, i) => { const t = ocrText(pg); return { n: base + i, page: pg, chunk: -pg, quote: t.length > 40 ? (t.length > 360 ? t.slice(0, 360) + '…' : t) : 'صفحة ممسوحة: محتواها في صورتها في الكتاب.', ocr: true } })
    const unclear = (j.unclear ?? []).map(Number).filter((x) => pages.includes(x))
    const fresh = ((await (await api('/lessons/' + encodeURIComponent(p.bookId), { tok })).json()).lessons ?? []).find((x) => x.sectionId === p.sectionId)
    const pack = {
      ...fresh,
      cites: [...fresh.cites, ...newCites],
      steps: [...fresh.steps, ...steps.map((s) => ({ ...s, title: `${s.title} (تكملة من صفحات الكتاب)` }))],
      terms: [...fresh.terms, ...(j.terms ?? []).filter((x) => str(x.term) && str(x.def)).map((x) => ({ term: str(x.term), def: fixCites(x.def), n: N(x.n) }))],
      laws: [...fresh.laws, ...(j.laws ?? []).filter((x) => str(x.name) && str(x.formula)).map((x) => ({ name: str(x.name), formula: str(x.formula), meaning: fixCites(x.meaning), n: N(x.n) }))],
      qa: [...fresh.qa, ...(j.qa ?? []).filter((x) => str(x.q) && str(x.a)).map((x) => ({ q: str(x.q), a: fixCites(x.a), n: N(x.n) }))],
      cards: [...fresh.cards, ...(j.cards ?? []).filter((x) => str(x.front) && str(x.back)).map((x) => ({ type: ['term', 'law', 'question', 'fact', 'example'].includes(x.type) ? x.type : 'fact', front: str(x.front), back: fixCites(x.back), n: N(x.n) }))],
      quiz: [...fresh.quiz, ...quiz],
      worksheet: [...fresh.worksheet, ...(j.worksheet ?? []).filter((x) => str(x.q) && str(x.answer)).map((x) => ({ type: ['short', 'reason', 'essay', 'fill'].includes(x.type) ? x.type : 'short', q: str(x.q), answer: fixCites(x.answer), n: N(x.n) }))],
      seen: [...new Set([...(fresh.seen ?? []), ...pages])].sort((a, b) => a - b),
      unseen: (fresh.unseen ?? []).filter((pg) => !pages.includes(pg) || unclear.includes(pg)).sort((a, b) => a - b),
      supplement: [...(Array.isArray(fresh.supplement) ? fresh.supplement : fresh.supplement ? [fresh.supplement] : []), { pages, unclear, model: g.model, at: Date.now() }],
    }
    delete pack.status
    delete pack.updated
    // نسخة من الحزمة قبل التعديل (للاسترجاع)
    fs.mkdirSync('books-work/supplement-backup', { recursive: true })
    const bk = `books-work/supplement-backup/${p.bookId}__${p.sectionId}__${Date.now()}.json`
    fs.writeFileSync(bk, JSON.stringify(fresh))
    const r = await api(`/admin/lessons/${encodeURIComponent(p.bookId)}/${encodeURIComponent(p.sectionId)}`, { tok, method: 'PUT', body: { pack } })
    if (!r.ok) { say('save failed', r.status, (await r.text()).slice(0, 120), p.title); continue }
    state[p.sectionId + ':' + pages[0]] = { state: 'done', pages, unclear, steps: steps.length, quiz: quiz.length, model: g.model, at: Date.now() }
    fs.writeFileSync(STATE, JSON.stringify(state, null, 1))
    done++
    say('supplemented', p.subject, '|', p.title, '| pages', pages.join(','), '| steps', steps.length, 'quiz', quiz.length, unclear.length ? `| unclear ${unclear.join(',')}` : '', '|', g.model)
  }
}
await api('/auth/logout', { tok, method: 'POST', body: {} }).catch(() => {})
say('done', done)
process.exit(0)
