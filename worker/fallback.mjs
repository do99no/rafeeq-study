/**
 * المزود الاحتياطي (باعتماد صاحب المشروع، 2026-11-30): Cloudflare Workers AI بنموذج gpt-oss-120b،
 * للرياضيات والفيزياء والكيمياء والعلوم الهندسية فقط، وحين تنفد حصة المجموعة المشتركة (Gemini) وحدها.
 * - الحساب نفسه وخطته المجانية: 10٬000 Neuron يومياً، وما زاد يُرفض ولا يُفوتر. لا تدريب على المحتوى.
 * - النموذج لا يقرأ الصور: في التجهيز (المسؤول) لا يُستعمل لطلب فيه صور صفحات؛ وفي المحادثة تُحذف الصور مع تنبيه.
 * - يُحذف تفكير النموذج الداخلي، وتُحوَّل صيغ LaTeX إلى رموز عادية، ويُعاد الرد بصيغة البث نفسها.
 */
import { all, db, run } from './db.mjs'
import { HttpError } from './http.mjs'

export const FALLBACK_MODEL = '@cf/openai/gpt-oss-120b'
export const FALLBACK_NAME = 'Cloudflare (gpt-oss-120b، احتياطي)'
const SCIENCE = new Set(['science'])

/** نص الرد فقط (لا التفكير) من صيغ Workers AI */
export function messageText(r) {
  if (typeof r?.output_text === 'string' && r.output_text) return r.output_text
  if (Array.isArray(r?.output)) return r.output.filter((o) => o.type === 'message').flatMap((o) => (o.content ?? []).filter((c) => c.type === 'output_text' || c.type === 'text').map((c) => c.text ?? '')).join('')
  if (typeof r?.response === 'string') return r.response
  return r?.choices?.[0]?.message?.content ?? ''
}

/** LaTeX إلى رموز عادية (التطبيق لا يعرض LaTeX) */
export function plainMath(t) {
  let s = t
  for (let i = 0; i < 3; i++) s = s.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
  return s
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
    .replace(/\\(?:left|right)\s*/g, '')
    .replace(/\\times/g, '×').replace(/\\cdot/g, '·').replace(/\\div/g, '÷').replace(/\\pm/g, '±').replace(/\\approx/g, '≈').replace(/\\neq/g, '≠').replace(/\\le(q)?\b/g, '≤').replace(/\\ge(q)?\b/g, '≥').replace(/\\to\b|\\rightarrow/g, '→').replace(/\\theta/g, 'θ').replace(/\\pi/g, 'π').replace(/\\Delta/g, 'Δ').replace(/\\infty/g, '∞')
    .replace(/\\text\s*\{([^{}]*)\}/g, '$1').replace(/\\mathrm\s*\{([^{}]*)\}/g, '$1')
    .replace(/\^\{([^{}]*)\}/g, '^$1').replace(/_\{([^{}]*)\}/g, '_$1')
    .replace(/\\[,;!: ]/g, ' ')
    .replace(/\\\(|\\\)/g, '`').replace(/\\\[|\\\]/g, '`').replace(/\$\$?([^$\n]+)\$\$?/g, '`$1`')
}

const secondsToUtcMidnight = () => Math.ceil((Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1) - Date.now()) / 1000)

/** هل يجوز الاحتياطي لهذا الطلب؟ */
export const fallbackAllowed = (b, env, ctx, hasImages) => !!env.AI && SCIENCE.has(String(b.domain ?? '')) && !(ctx.role === 'admin' && hasImages)

export async function fallbackChat(b, env, ctx, signal) {
  const hadImages = b.messages.some((m) => Array.isArray(m.images) && m.images.length)
  const sys = [
    ...b.messages.filter((m) => m.role === 'system').map((m) => m.content),
    hadImages ? 'لم تُرفق صور صفحات الكتاب في هذا الطلب: لا تعتمد على أرقام النص المقروء آلياً أو معادلاته، وقل «راجع الصفحة الأصلية» حين يلزم.' : '',
    'لا تكتب LaTeX ولا \\( \\) ولا \\frac: اكتب المعادلات بالرموز العادية بين علامتي ` `.',
  ].filter(Boolean).join('\n\n')
  const input = b.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }))
  const DB = await db(env)
  const day = new Date().toISOString().slice(0, 10)
  const log = (ok, tin = 0, tout = 0) => DB ? run(DB, 'INSERT INTO ai_usage (day, key_id, provider, project, model, user_id, kind, requests, ok, errors, tokens_in, tokens_out) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?) ON CONFLICT(day, key_id, model, user_id, kind) DO UPDATE SET requests = requests + 1, ok = ok + excluded.ok, errors = errors + excluded.errors, tokens_in = tokens_in + excluded.tokens_in, tokens_out = tokens_out + excluded.tokens_out', day, 'workersai-binding', 'workersai', 'cloudflare', FALLBACK_MODEL, ctx.who ?? 'unknown', 'chat', ok ? 1 : 0, ok ? 0 : 1, tin, tout).catch(() => {}) : Promise.resolve()
  let r
  try {
    r = await env.AI.run(FALLBACK_MODEL, { instructions: sys, input, max_output_tokens: Math.min(Math.max(Number(b.maxTokens) || 4000, 2000), ctx.role === 'admin' ? 16000 : 8000), reasoning: { effort: 'medium' } })
  } catch (e) {
    await log(false)
    const m = String(e?.message ?? e)
    console.log('workers-ai error:', m.slice(0, 300))
    // الحصة اليومية المجانية (Neurons): تُرفض حتى منتصف الليل UTC، بلا فوترة
    if (/4006|neuron|daily free allocation|quota|limit/i.test(m)) throw new HttpError(503, 'quota', { retryAfter: secondsToUtcMidnight(), pool: true })
    throw new HttpError(502, 'server')
  }
  const text = plainMath(messageText(r)).trim()
  await log(!!text, r?.usage?.input_tokens ?? r?.usage?.prompt_tokens ?? 0, r?.usage?.output_tokens ?? r?.usage?.completion_tokens ?? 0)
  if (!text) throw new HttpError(502, 'server')
  // بصيغة البث المعتادة (OpenAI) كي يقرأه المتصفح كأي رد
  const enc = new TextEncoder()
  const body = new ReadableStream({
    start(c) {
      for (let i = 0; i < text.length; i += 400) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + 400) } }] })}\n\n`))
      c.enqueue(enc.encode('data: [DONE]\n\n'))
      c.close()
    },
  })
  return { body, hadImages }
}

/** استهلاك الاحتياطي اليوم (للوحة المسؤول) */
export async function fallbackUsage(env) {
  const DB = await db(env)
  if (!DB) return null
  const day = new Date().toISOString().slice(0, 10)
  const rows = await all(DB, "SELECT SUM(requests) AS requests, SUM(ok) AS ok, SUM(errors) AS errors, SUM(tokens_in) AS tin, SUM(tokens_out) AS tout FROM ai_usage WHERE provider = 'workersai' AND day = ?", day)
  return rows[0] ?? null
}
