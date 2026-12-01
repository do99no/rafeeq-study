import { api } from './account'

/**
 * نبضة الاتصال للوحة «متابعة الطلاب»: كل 45 ثانية تقريباً ما دامت الصفحة ظاهرة ومتصلة.
 * «نشط» = تفاعل (لمس أو نقر أو كتابة أو تمرير) خلال آخر دقيقتين؛ يُحفظ وقت التفاعل فقط، لا محتواه.
 */
const EVERY = 45_000
const IDLE = 120_000
let timer: ReturnType<typeof setInterval> | null = null
let lastInput = Date.now()
const touch = () => {
  lastInput = Date.now()
}
const send = () => {
  if (document.visibilityState !== 'visible' || !navigator.onLine) return
  void api('/presence/beat', { body: { active: Date.now() - lastInput < IDLE } }).catch(() => {})
}
const onVisible = () => document.visibilityState === 'visible' && send()

export function startPresence() {
  if (timer) return
  for (const t of ['pointerdown', 'keydown', 'scroll', 'touchstart']) addEventListener(t, touch, { passive: true, capture: true })
  document.addEventListener('visibilitychange', onVisible)
  addEventListener('online', send)
  send()
  timer = setInterval(send, EVERY)
}
export function stopPresence() {
  if (!timer) return
  clearInterval(timer)
  timer = null
  for (const t of ['pointerdown', 'keydown', 'scroll', 'touchstart']) removeEventListener(t, touch, { capture: true })
  document.removeEventListener('visibilitychange', onVisible)
  removeEventListener('online', send)
}
