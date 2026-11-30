/**
 * تقييم جودة التدريس (للمسؤول فقط): يرسل محادثة واحدة إلى نموذج محدد من قائمة ثابتة، ويعيد النص والزمن.
 * - Gemini وGemma: بمفتاح المشروع الأساسي المعتمد نفسه (لا مشروع آخر، ولا تدوير مفاتيح).
 * - Cloudflare Workers AI: عبر ربط AI في الخادم (حساب المشروع نفسه، الخطة المجانية: 10٬000 Neuron يومياً، بلا فوترة).
 * لا يعيد أي مفتاح ولا نص خطأ المزود الأصلي.
 */
import { requireUser } from './auth.mjs'
import { db } from './db.mjs'
import { HttpError } from './http.mjs'
import { pickKey, secretOf, syncEnvKeys } from './keys.mjs'
import { PROVIDERS } from './providers.mjs'
import { upstream } from './upstream.mjs'
import { messageText } from './fallback.mjs'

export const EVAL_TARGETS = [
  'gemini:gemini-3.8-flash', 'gemini:gemini-3.6-flash', 'gemini:gemini-3.5-flash-lite',
  'gemini:gemma-3-27b-it', 'gemini:gemma-3-12b-it',
  'workersai:@cf/openai/gpt-oss-120b', 'workersai:@cf/openai/gpt-oss-20b',
  'workersai:@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'workersai:@cf/qwen/qwen3-30b-a3b-fp8',
  'workersai:@cf/google/gemma-3-12b-it', 'workersai:@cf/mistralai/mistral-small-3.1-24b-instruct',
]

/** Gemma لا يقبل تعليمات نظام: تُدمج في أول رسالة للطالب */
export const mergeSystem = (messages) => {
  const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
  const rest = messages.filter((m) => m.role !== 'system')
  if (!sys || !rest.length) return rest
  return [{ ...rest[0], content: `${sys}\n\n---\n\n${rest[0].content}` }, ...rest.slice(1)]
}

/** نص الرد من صيغ Workers AI المختلفة */
export function aiText(r) {
  if (typeof r === 'string') return r
  if (typeof r?.response === 'string') return r.response
  if (r?.choices?.[0]?.message?.content) return r.choices[0].message.content
  const out = r?.output
  if (Array.isArray(out)) return out.flatMap((o) => (o.content ?? []).map((c) => c.text ?? '')).join('')
  return ''
}

export async function evaluate(request, env, b) {
  await requireUser(request, env, 'admin')
  const target = String(b.target ?? '')
  if (!EVAL_TARGETS.includes(target)) throw new HttpError(400, 'bad_request')
  if (!Array.isArray(b.messages) || !b.messages.length || JSON.stringify(b.messages).length > 60_000) throw new HttpError(400, 'bad_request')
  const [provider, ...rest] = target.split(':')
  const model = rest.join(':')
  const max = Math.min(Number(b.maxTokens) || 1800, 3000)
  const t = Date.now()
  try {
    if (provider === 'workersai') {
      if (!env.AI) throw new HttpError(400, 'not_configured')
      let r
      if (/gpt-oss/.test(model)) {
        const sys = b.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
        r = await env.AI.run(model, { instructions: sys, input: b.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content })), max_output_tokens: max })
      } else r = await env.AI.run(model, { messages: b.messages, max_tokens: max })
      return { target, ms: Date.now() - t, text: messageText(r) || aiText(r), usage: r?.usage ?? null }
    }
    const DB = await db(env)
    await syncEnvKeys(DB, env)
    const pick = await pickKey(DB, 'gemini', [], model)
    if (!pick.key) return { target, ms: 0, error: pick.why ?? 'no_key' }
    const secret = await secretOf(pick.key, env)
    const messages = /^gemma/.test(model) ? mergeSystem(b.messages) : b.messages
    const res = await upstream(`${PROVIDERS.gemini.base}/chat/completions`, secret, { model, messages, max_tokens: max, temperature: 0.3 }, undefined, 120_000)
    const j = await res.json()
    return { target, ms: Date.now() - t, text: j?.choices?.[0]?.message?.content ?? '', usage: j?.usage ?? null }
  } catch (e) {
    return { target, ms: Date.now() - t, error: e instanceof HttpError ? (e.body?.code ?? e.message ?? 'error') : String(e?.message ?? e).slice(0, 160), upstream: e?.body?.upstream ?? null }
  }
}
