/**
 * ملفات أوراق امتحانات الشهادة والتدريب (مشفرة بمفتاح المكتبة) من Workers KV: لا تُنشر على الموقع العام،
 * وتُعطى لصاحب جلسة فقط. الفهرس (exams/index.bin، مشفر أيضاً) على الموقع.
 */
import { requireUser } from './auth.mjs'
import { HttpError } from './http.mjs'

export async function file(request, env, name) {
  await requireUser(request, env)
  if (!/^[0-9a-f]{16}\.bin$/.test(name)) throw new HttpError(400, 'bad_request')
  if (!env.EXAMS) throw new HttpError(503, 'no_storage')
  const buf = await env.EXAMS.get(name, 'arrayBuffer')
  if (!buf) throw new HttpError(404, 'not_found')
  return new Response(buf, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, max-age=86400' } })
}
