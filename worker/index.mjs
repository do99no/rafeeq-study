/**
 * خادم رفيق: يحمي مفاتيح الذكاء الاصطناعي ويمرر طلباته (لا يخزن أسئلة الطالب إليه)،
 * ويدير حسابات الطالبين وبياناتهما ووقت الدراسة ولوحة المسؤول عند ربط قاعدة D1.
 */
import * as activity from './activity.mjs'
import * as papers from './papers.mjs'
import * as admin from './admin.mjs'
import * as auth from './auth.mjs'
import * as data from './data.mjs'
import { HttpError, isText, same } from './http.mjs'
import { PROVIDERS, isConfigured, modelOf } from './providers.mjs'
import { upstream } from './upstream.mjs'
import { poolChat, poolEmbed, poolInfo } from './keys.mjs'
import * as aiadmin from './aiadmin.mjs'
import * as aieval from './aieval.mjs'
import { FALLBACK_MODEL, FALLBACK_NAME, fallbackAllowed, fallbackChat } from './fallback.mjs'
export { classify } from './upstream.mjs'
import * as track from './track.mjs'
import * as lessons from './lessons.mjs'
import * as placement from './placement.mjs'
import * as demo from './demo.mjs'
import * as users from './users.mjs'
import * as content from './content.mjs'
import * as qbank from './qbank.mjs'
import { allowedOf } from './placement.mjs'

// صور الصفحات تكبر الطلب: حتى 4 صور JPEG
const MAX_BODY = 6_000_000
const MAX_IMAGES = 4
const IMAGE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
function pick(id, task, env) {
  const p = Object.hasOwn(PROVIDERS, id ?? '') ? PROVIDERS[id] : null
  if (!p || !p[task]) throw new HttpError(400, 'bad_request')
  // مع قاعدة البيانات: الطلب عبر المجموعة المشتركة فقط، فلا يتجاوز أحد اعتماد المسؤول
  if (env.DB) throw new HttpError(400, 'use_pool')
  // مزود مجاني متحقق منه فقط
  if (p.free?.status !== 'verified') throw new HttpError(400, 'not_free')
  if (!isConfigured(id, env)) throw new HttpError(400, 'not_configured')
  const model = modelOf(id, task, env)
  if (p.freeOnly && !p.freeOnly.test(model)) throw new HttpError(400, 'model')
  // النموذج يجب أن يكون في قائمة النماذج المجانية، حتى لو غُيّر بمتغير بيئة
  const allowed = task === 'embed' ? (p.embedModels ?? []) : task === 'rerank' ? [p.rerank] : (p.models ?? []).map((m) => m.id)
  if (!allowed.includes(model)) throw new HttpError(400, 'model')
  const override = env[`${id.toUpperCase()}_BASE_URL`] // للاختبار المحلي
  const base = (override || p.base).replace('{account}', env[p.account] ?? '')
  return { p, model, base, key: env[p.key], rerankUrl: override ? `${override}/rerank` : p.rerankUrl }
}

const imgs = (m) => m.images ?? []
const wire = (messages) => messages.map((m) => ({ role: m.role, content: imgs(m).length ? [{ type: 'text', text: m.content }, ...imgs(m).map((url) => ({ type: 'image_url', image_url: { url } }))] : m.content }))
const SSE = { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' }

async function chat(b, env, signal, ctx) {
  if (b.provider === 'auto') return pooledChat(b, env, signal, ctx)
  const { p, model, base, key } = pick(b.provider, 'chat', env)
  const ok = Array.isArray(b.messages) && b.messages.length > 0 && b.messages.length <= 40 && b.messages.every((m) => ['system', 'user', 'assistant'].includes(m?.role) && isText(m.content, 120_000) && Array.isArray(imgs(m)) && imgs(m).every((u) => typeof u === 'string' && u.length <= 1_500_000 && IMAGE.test(u)))
  const total = ok ? b.messages.reduce((n, m) => n + imgs(m).length, 0) : 0
  if (!ok || total > MAX_IMAGES || (total && !p.vision)) throw new HttpError(400, 'bad_request')
  const res = await upstream(`${base}/chat/completions`, key, {
    model,
    stream: true,
    temperature: 0.2,
    max_tokens: Math.min(Number(b.maxTokens) || 4000, 8000),
    // الصيغة المعيارية للصور في واجهات OpenAI المتوافقة
    messages: b.messages.map((m) => ({ role: m.role, content: imgs(m).length ? [{ type: 'text', text: m.content }, ...imgs(m).map((url) => ({ type: 'image_url', image_url: { url } }))] : m.content })),
  }, signal)
  return new Response(res.body, { headers: { ...SSE, 'x-rafeeq-model': encodeURIComponent(model) } })
}

/** المجموعة المشتركة: المزود والمفتاح يختارهما الخادم وفق الاعتماد والحصة */
async function pooledChat(b, env, signal, ctx) {
  const ok = Array.isArray(b.messages) && b.messages.length > 0 && b.messages.length <= 40 && b.messages.every((m) => ['system', 'user', 'assistant'].includes(m?.role) && isText(m.content, 120_000) && Array.isArray(imgs(m)) && imgs(m).every((u) => typeof u === 'string' && u.length <= 1_500_000 && IMAGE.test(u)))
  // تجهيز الدروس (المسؤول) يقرأ صفحات الدرس كلها تقريباً
  if (!ok || b.messages.reduce((n, m) => n + imgs(m).length, 0) > (ctx.role === 'admin' ? 16 : MAX_IMAGES)) throw new HttpError(400, 'bad_request')
  const hasImages = b.messages.some((m) => imgs(m).length)
  // اختبار الاحتياطي (للمسؤول فقط): يتخطى المجموعة كأن حصتها نفدت
  const forced = ctx.role === 'admin' && b.testFallback === true
  let r
  try {
    if (forced) throw new HttpError(503, 'quota', { pool: true })
    r = await poolChat(b, env, ctx, ctx.who, signal, (model, vision, extra) => ({
    // نماذج Gemini الحديثة «تفكّر» قبل الرد ويُحتسب تفكيرها من الحد: 1500 على الأقل كي لا يُبتر الرد
    model, stream: true, temperature: 0.2, max_tokens: Math.min(Math.max(Number(b.maxTokens) || 4000, 1500), ctx.role === 'admin' ? 32000 : 16000), ...(extra ?? {}),
    // المزود الذي لا يقرأ الصور يتلقى النص وحده
    messages: vision ? wire(b.messages) : b.messages.map((m) => ({ role: m.role, content: m.content })),
  }))
  } catch (e) {
    // نفدت حصة المجموعة (Gemini) في طلب رياضيات أو علوم: الاحتياطي المعتمد
    if (!(e instanceof HttpError) || e.body?.code !== 'quota' || !fallbackAllowed(b, env, ctx, hasImages)) throw e
    const f = await fallbackChat(b, env, ctx, signal)
    return new Response(f.body, { headers: { ...SSE, 'x-rafeeq-model': encodeURIComponent(FALLBACK_MODEL), 'x-rafeeq-provider': encodeURIComponent(FALLBACK_NAME), 'x-rafeeq-images': '0' } })
  }
  return new Response(r.stream, { headers: { ...SSE, 'x-rafeeq-model': encodeURIComponent(r.model), 'x-rafeeq-provider': encodeURIComponent(PROVIDERS[r.provider].name), 'x-rafeeq-images': r.vision ? '1' : '0' } })
}

async function embed(b, env, signal, ctx) {
  if (b.provider === 'auto') {
    if (!Array.isArray(b.texts) || !b.texts.length || b.texts.length > 32 || !b.texts.every((t) => isText(t, 8000))) throw new HttpError(400, 'bad_request')
    return Response.json(await poolEmbed(b, env, ctx.who, signal))
  }
  const { p, model, base, key } = pick(b.provider, 'embed', env)
  if (!Array.isArray(b.texts) || !b.texts.length || b.texts.length > p.embedBatch || !b.texts.every((t) => isText(t, 8000))) throw new HttpError(400, 'bad_request')
  const res = await upstream(`${base}/embeddings`, key, { model, input: b.texts, ...(p.dims ? { dimensions: p.dims } : {}) }, signal)
  const data = await res.json().catch(() => null)
  const vectors = data?.data?.map((d) => d.embedding)
  if (vectors?.length !== b.texts.length || !vectors.every((v) => Array.isArray(v) && v.length === vectors[0].length)) throw new HttpError(502, 'server')
  return Response.json({ model: `${b.provider}:${model}:${vectors[0].length}`, vectors })
}

async function rerank(b, env, signal) {
  const { model, rerankUrl, key } = pick(b.provider, 'rerank', env)
  if (!isText(b.query, 4000) || !Array.isArray(b.docs) || !b.docs.length || b.docs.length > 50 || !b.docs.every((t) => isText(t, 8000))) throw new HttpError(400, 'bad_request')
  const res = await upstream(rerankUrl, key, { model, query: b.query, documents: b.docs, top_n: b.docs.length }, signal)
  const data = await res.json().catch(() => null)
  if (!Array.isArray(data?.results)) throw new HttpError(502, 'server')
  return Response.json({ order: data.results.map((r) => r.index) })
}

async function status(env) {
  // مع قاعدة البيانات: المجموعة المشتركة وحدها (لا وصول مباشر إلى مزود يتجاوز الاعتماد)
  const pool = await poolInfo(env)
  if (pool)
    return Response.json({
      pool: true,
      providers: [{ id: 'auto', name: 'المجموعة المشتركة', configured: pool.active, embedBatch: 32, models: { ...(pool.active ? { chat: 'auto' } : {}), ...(pool.vision ? { vision: 'auto' } : {}), ...(pool.embed ? { embed: pool.embed } : {}) } }],
    })
  return Response.json({
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({
      id, name: p.name, note: p.note, configured: isConfigured(id, env), embedBatch: p.embedBatch,
      models: { ...Object.fromEntries(['chat', 'embed', 'rerank'].filter((t) => p[t]).map((t) => [t, modelOf(id, t, env)])), ...(p.vision ? { vision: modelOf(id, 'chat', env) } : {}) },
    })),
  })
}

const ROUTES = { '/chat': chat, '/embed': embed, '/rerank': rerank }

async function jsonBody(request, max = 64_000) {
  if (Number(request.headers.get('content-length')) > max) throw new HttpError(413, 'too_large')
  const text = await request.text()
  if (text.length > max) throw new HttpError(413, 'too_large')
  try {
    return JSON.parse(text) ?? {}
  } catch {
    throw new HttpError(400, 'bad_request')
  }
}

/** مسارات الحسابات والبيانات والمتابعة: كل منها يتحقق من الجلسة ودورها بنفسه */
async function accounts(request, env, url) {
  const p = url.pathname
  const m = request.method
  const J = (x) => Response.json(x, { headers: { 'cache-control': 'no-store' } })
  if (m === 'GET' && p === '/auth/status') return J(await auth.status(env))
  if (m === 'POST' && p === '/auth/setup') return J(await auth.setup(await jsonBody(request), env))
  if (m === 'POST' && p === '/auth/salt') return J(await auth.saltOf(await jsonBody(request), env))
  if (m === 'POST' && p === '/auth/login') return J(await auth.login(await jsonBody(request), env, request))
  if (m === 'POST' && p === '/auth/logout') return J(await auth.logout(request, env))
  if (m === 'GET' && p === '/auth/me') {
    const u = await auth.requireUser(request, env, undefined, { allowMustChange: true })
    // المواد المسموحة وحالة كلمة المرور المؤقتة: الواجهة تعرضها، والخادم يفرضها في كل مسار
    return J({ user: { id: u.id, role: u.role, name: u.name, subjects: allowedOf(u), ...(u.mustChange ? { mustChange: true } : {}) }, library: u.mustChange ? null : env.LIBRARY_CODE ?? null })
  }
  if (m === 'POST' && p === '/auth/password') return J(await auth.changeOwn(await jsonBody(request), env, request))
  if (m === 'GET' && p === '/data') return J(await data.getOwn(request, env))
  let k = p.match(/^\/data\/([^/]+)$/)?.[1]
  if (k && m === 'PUT') return J(await data.putOwn(request, env, decodeURIComponent(k)))
  if (k && m === 'DELETE') return J(await data.deleteOwn(request, env, decodeURIComponent(k)))
  if (m === 'POST' && p === '/track/start') return J(await track.start(request, env, await jsonBody(request)))
  if (m === 'POST' && p === '/track/beat') return J(await track.beat(request, env, await jsonBody(request)))
  if (m === 'POST' && p === '/track/end') return J(await track.end(request, env, await jsonBody(request)))
  if (m === 'POST' && p === '/track/events') return J(await track.events(request, env, await jsonBody(request, 200_000)))
  if (m === 'GET' && p === '/plan') return J(await track.ownPlan(request, env))
  const pf = p.match(/^\/papers\/([^/]+)$/)
  if (pf && m === 'GET') return await papers.file(request, env, pf[1])
  if (m === 'POST' && p === '/presence/beat') return J(await activity.beat(request, env, await jsonBody(request)))
  if (m === 'GET' && p === '/admin/activity') return J(await activity.overview(request, env))
  if (m === 'GET' && p === '/lessons') return J(await lessons.index(request, env))
  const lb = p.match(/^\/lessons\/([^/]+)$/)
  if (lb && m === 'GET') return J(await lessons.ofBook(request, env, decodeURIComponent(lb[1])))
  const ls = p.match(/^\/admin\/lessons\/([^/]+)\/([^/]+)$/)
  if (ls && m === 'PUT') return J(await lessons.put(request, env, decodeURIComponent(ls[1]), decodeURIComponent(ls[2]), await jsonBody(request, lessons.MAX_PACK + 1000)))
  if (ls && m === 'PATCH') return J(await lessons.patch(request, env, decodeURIComponent(ls[1]), decodeURIComponent(ls[2]), await jsonBody(request)))
  if (m === 'GET' && p === '/placement') return J(await placement.overview(request, env))
  const pl = p.match(/^\/placement\/([^/]+)\/(start|answers|submit)$/)
  if (pl && m === 'POST' && pl[2] === 'start') return J(await placement.start(request, env, decodeURIComponent(pl[1])))
  if (pl && m === 'PUT' && pl[2] === 'answers') return J(await placement.save(request, env, decodeURIComponent(pl[1]), await jsonBody(request)))
  if (pl && m === 'POST' && pl[2] === 'submit') return J(await placement.submit(request, env, decodeURIComponent(pl[1]), await jsonBody(request)))
  if (m === 'GET' && p === '/admin/placement') return J(await placement.adminOverview(request, env))
  const pb = p.match(/^\/admin\/placement\/bank\/([^/]+)$/)
  if (pb && m === 'PUT') return J(await placement.putBank(request, env, decodeURIComponent(pb[1]), await jsonBody(request, 500_000)))
  const pr = p.match(/^\/admin\/placement\/results\/([a-z_]+)$/)
  if (pr && m === 'GET') return J(await placement.adminResults(request, env, pr[1]))
  if (m === 'POST' && p === '/admin/placement/reset') return J(await placement.adminReset(request, env, await jsonBody(request)))
  if (m === 'GET' && p === '/admin/overview') return J(await admin.overview(request, env))
  if (m === 'GET' && p === '/admin/events') return J(await admin.timeline(request, env, url))
  if (m === 'POST' && p === '/admin/password') return J(await auth.adminSetPassword(await jsonBody(request), env, request))
  if (m === 'GET' && p === '/admin/ai') return J(await aiadmin.overview(request, env))
  if (m === 'POST' && p === '/admin/ai/eval') return J(await aieval.evaluate(request, env, await jsonBody(request, 80_000)))
  if (m === 'POST' && p === '/admin/ai/keys') return J(await aiadmin.addKey(request, env, await jsonBody(request)))
  const ak = p.match(/^\/admin\/ai\/keys\/([^/]+?)(\/test)?$/)
  if (ak && m === 'POST' && ak[2]) return J(await aiadmin.test(request, env, decodeURIComponent(ak[1])))
  if (ak && m === 'PATCH' && !ak[2]) return J(await aiadmin.patchKey(request, env, decodeURIComponent(ak[1]), await jsonBody(request)))
  if (ak && m === 'DELETE' && !ak[2]) return J(await aiadmin.deleteKey(request, env, decodeURIComponent(ak[1])))
  const ap = p.match(/^\/admin\/ai\/providers\/([a-z]+)$/)
  if (ap && m === 'PUT') return J(await aiadmin.approve(request, env, ap[1], await jsonBody(request)))
  // المحتوى الإضافي: القراءة لكل جلسة بعد التحقق من الصلاحية، والكتابة للمسؤول فقط (كل دالة تتحقق بنفسها)
  // بنك الأسئلة والأجوبة (الاستجابات تحدد ترويسات التخزين بنفسها)
  if (m === 'GET' && p === '/flags') return await qbank.flags(request, env)
  if (m === 'GET' && p === '/qbank/tree') return await qbank.tree(request, env)
  if (m === 'GET' && p === '/qbank/progress') return await qbank.progress(request, env)
  if (m === 'POST' && p === '/qbank/progress') return await qbank.record(request, env, await jsonBody(request))
  if (m === 'GET' && p === '/qbank/review') return await qbank.review(request, env)
  if (m === 'GET' && p === '/qbank/search') return await qbank.search(request, env)
  const qlx = p.match(/^\/qbank\/lesson\/([^/]+)\/([^/]+)$/)
  if (qlx && m === 'GET') return await qbank.lesson(request, env, decodeURIComponent(qlx[1]), decodeURIComponent(qlx[2]))
  if (m === 'GET' && p === '/admin/qbank') return await qbank.adminList(request, env)
  if (m === 'POST' && p === '/admin/qbank') return await qbank.create(request, env, await jsonBody(request, 30_000))
  if (m === 'GET' && p === '/admin/qbank/coverage') return await qbank.coverage(request, env)
  if (m === 'GET' && p === '/admin/flags') return await qbank.adminFlags(request, env)
  if (m === 'PUT' && p === '/admin/flags') return await qbank.putFlags(request, env, await jsonBody(request))
  const qst = p.match(/^\/admin\/qbank\/student\/([a-z0-9_-]+)$/)
  if (qst && m === 'GET') return await qbank.studentSummary(request, env, qst[1])
  const qa = p.match(/^\/admin\/qbank\/(q[a-z]?-[a-z0-9]+)(?:\/(status|restore|history))?$/)
  if (qa && !qa[2] && m === 'PUT') return await qbank.update(request, env, qa[1], await jsonBody(request, 30_000))
  if (qa && !qa[2] && m === 'DELETE') return await qbank.remove(request, env, qa[1], await jsonBody(request))
  if (qa && qa[2] === 'status' && m === 'POST') return await qbank.setStatus(request, env, qa[1], await jsonBody(request))
  if (qa && qa[2] === 'history' && m === 'GET') return await qbank.history(request, env, qa[1])
  if (qa && qa[2] === 'restore' && m === 'POST') return await qbank.restore(request, env, qa[1])
  if (m === 'GET' && p === '/content') return J(await content.mine(request, env))
  const ct = p.match(/^\/content\/([a-z0-9-]+)(?:\/(file|cover))?$/)
  if (ct && m === 'GET') return ct[2] ? await content.file(request, env, ct[1], ct[2]) : J(await content.get(request, env, ct[1]))
  if (m === 'GET' && p === '/admin/content') return J(await content.adminList(request, env))
  if (m === 'POST' && p === '/admin/content') return J(await content.create(request, env, await jsonBody(request, 260_000)))
  const ac = p.match(/^\/admin\/content\/([a-z0-9-]+)(?:\/(status|file|cover|history))?$/)
  if (ac && !ac[2] && m === 'PUT') return J(await content.update(request, env, ac[1], await jsonBody(request, 260_000)))
  if (ac && !ac[2] && m === 'DELETE') return J(await content.remove(request, env, ac[1], await jsonBody(request)))
  if (ac && ac[2] === 'status' && m === 'POST') return J(await content.setStatus(request, env, ac[1], await jsonBody(request)))
  if (ac && ac[2] === 'history' && m === 'GET') return J(await content.historyOf(request, env, ac[1]))
  if (ac && (ac[2] === 'file' || ac[2] === 'cover') && m === 'PUT') return J(await content.upload(request, env, ac[1], ac[2], url))
  if (ac && (ac[2] === 'file' || ac[2] === 'cover') && m === 'DELETE') return J(await content.dropFile(request, env, ac[1], ac[2]))
  // إدارة المستخدمين والمجموعات وسجل التدقيق: للمسؤول فقط
  if (m === 'GET' && p === '/admin/users') return J(await users.list(request, env))
  if (m === 'POST' && p === '/admin/users') return J(await users.create(request, env, await jsonBody(request)))
  const au = p.match(/^\/admin\/users\/([a-z0-9_-]+)(?:\/(status|password|revoke))?$/)
  if (au && !au[2] && m === 'GET') return J(await users.detail(request, env, au[1]))
  if (au && !au[2] && m === 'PATCH') return J(await users.patch(request, env, au[1], await jsonBody(request)))
  if (au && !au[2] && m === 'DELETE') return J(await users.remove(request, env, au[1], await jsonBody(request)))
  if (au && au[2] === 'status' && m === 'POST') return J(await users.setStatus(request, env, au[1], await jsonBody(request)))
  if (au && au[2] === 'password' && m === 'POST') return J(await users.resetPassword(request, env, au[1], await jsonBody(request)))
  if (au && au[2] === 'revoke' && m === 'POST') return J(await users.revokeSessions(request, env, au[1]))
  if (m === 'POST' && p === '/admin/groups') return J(await users.saveGroup(request, env, await jsonBody(request)))
  const ag = p.match(/^\/admin\/groups\/([a-z0-9_-]+)$/)
  if (ag && m === 'DELETE') return J(await users.deleteGroup(request, env, ag[1]))
  if (m === 'GET' && p === '/admin/audit') return J(await users.auditLog(request, env, url))
  // حساب العرض التجريبي: للمسؤول فقط (كل دالة تشترط دور admin)
  if (m === 'GET' && p === '/admin/demo') return J(await demo.adminView(request, env, auth.requireUser))
  if (m === 'PUT' && p === '/admin/demo') return J(await demo.adminPut(request, env, await jsonBody(request), auth.requireUser))
  if (m === 'POST' && p === '/admin/demo/revoke') return J(await demo.adminRevoke(request, env, auth.requireUser))
  if (m === 'POST' && p === '/admin/demo/reset-data') return J(await demo.adminResetData(request, env, auth.requireUser))
  if (m === 'POST' && p === '/admin/restore') return J(await data.restore(request, env, await jsonBody(request)))
  k = p.match(/^\/admin\/(student|data|plan|backups)\/([a-z]+)$/)?.slice(1)
  if (k && m === 'GET' && k[0] === 'student') return J(await admin.student(request, env, k[1]))
  if (k && m === 'GET' && k[0] === 'data') return J(await admin.data(request, env, k[1]))
  if (k && m === 'GET' && k[0] === 'backups') return J(await data.listBackups(request, env, k[1]))
  if (k && m === 'PUT' && k[0] === 'plan') return J(await admin.putPlan(request, env, k[1], await jsonBody(request)))
  return null
}

async function handle(request, env, ctx) {
  const url = new URL(request.url)
  if (/^\/(auth|data|track|plan|admin|lessons|placement|presence|papers|content|qbank|flags)(\/|$)/.test(url.pathname)) {
    const res = await accounts(request, env, url)
    if (res) return res
    throw new HttpError(404, 'not_found')
  }
  // الذكاء الاصطناعي: جلسة طالب أو مسؤول، أو رمز الوصول المشترك (للتشغيل دون حسابات)
  // من أرسل الطلب: للإحصاء فقط (المفاتيح مشتركة)
  ctx.who = 'access'
  if (auth.hasSessionHeader(request)) {
    const u = await auth.requireUser(request, env)
    ctx.who = u.id
    ctx.role = u.role
  }
  else {
    // بلا رمز وصول يصبح الوسيط مفتوحاً لأي شخص، لذلك يرفض العمل
    if (!env.ACCESS_CODE) throw new HttpError(503, 'worker_setup')
    const code = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '')
    if (!(await same(decodeURIComponent(code), env.ACCESS_CODE))) throw new HttpError(401, 'access')
  }
  const path = url.pathname
  if (request.method === 'GET' && path === '/status') return await status(env)
  const route = request.method === 'POST' && ROUTES[path]
  if (!route) throw new HttpError(404, 'not_found')
  const body = await jsonBody(request, MAX_BODY)
  // حساب العرض: حد يومي يحدده المسؤول، ويُقيَّد الطلب قبل وصوله إلى أي مزود
  if (ctx.role === 'demo') await demo.charge(env, path, body)
  return route(body, env, request.signal, ctx)
}

export default {
  async fetch(request, env, ctx = { waitUntil() {} }) {
    const origin = request.headers.get('origin') ?? ''
    const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).includes(origin)
    const cors = allowed
      ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE', 'access-control-expose-headers': 'x-rafeeq-model,x-rafeeq-provider,x-rafeeq-images', 'access-control-max-age': '86400', vary: 'origin' }
      : { vary: 'origin' }
    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors })
    let res
    try {
      res = await handle(request, env, { waitUntil: (p) => ctx.waitUntil(p), who: 'access' })
    } catch (e) {
      // لا تُسجَّل أجسام الطلبات (قد تحتوي كلمات مرور)
      res = e instanceof HttpError ? Response.json(e.body, { status: e.status }) : Response.json({ code: 'server' }, { status: 500 })
    }
    const out = new Response(res.body, res)
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v)
    return out
  },
  /** نسخ احتياطي يومي لبيانات الطالبين (Cron في wrangler.toml) */
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(data.dailyBackup(env))
  },
}
