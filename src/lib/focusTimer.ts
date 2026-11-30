import { useEffect, useState, useSyncExternalStore } from 'react'
import { BREAK_MIN, SESSION_MIN } from './intensive'

/**
 * مؤقت جلسة التركيز (مدار): جلسة بطول جلسات الخطة ثم استراحة، يبقى ظاهراً في كل الصفحات
 * ويُستأنف بعد إعادة تحميل الصفحة. على هذا الجهاز فقط (لا يُرسل إلى الخادم).
 */
export interface FocusState {
  phase: 'focus' | 'break' | null
  /** موعد الانتهاء (ms) أثناء العمل، أو null عند الإيقاف المؤقت */
  end: number | null
  /** المتبقي عند الإيقاف المؤقت (ms) */
  left: number
  total: number
  title?: string
}
const KEY = 'rafeeq-focus'
const IDLE: FocusState = { phase: null, end: null, left: SESSION_MIN * 60_000, total: SESSION_MIN * 60_000 }
let state: FocusState = load()
const subs = new Set<() => void>()

function load(): FocusState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as FocusState | null
    if (s && s.phase && (s.end === null || s.end > Date.now() - 60 * 60_000)) return s
  } catch {
    /* التخزين غير متاح */
  }
  return IDLE
}
function set(s: FocusState) {
  state = s
  try {
    if (s.phase) localStorage.setItem(KEY, JSON.stringify(s))
    else localStorage.removeItem(KEY)
  } catch {
    /* التخزين غير متاح */
  }
  subs.forEach((f) => f())
}

export const focus = {
  start(title?: string, minutes = SESSION_MIN) {
    const total = minutes * 60_000
    set({ phase: 'focus', end: Date.now() + total, left: total, total, title })
  },
  pause() {
    if (state.end) set({ ...state, end: null, left: Math.max(0, state.end - Date.now()) })
  },
  resume() {
    if (state.phase && !state.end) set({ ...state, end: Date.now() + state.left })
  },
  stop() {
    set(IDLE)
  },
  /** يُستدعى مع كل نبضة: ينقل الجلسة المنتهية إلى الاستراحة، والاستراحة المنتهية إلى السكون */
  tick() {
    if (!state.end || state.end > Date.now()) return
    if (state.phase === 'focus') set({ phase: 'break', end: Date.now() + BREAK_MIN * 60_000, left: BREAK_MIN * 60_000, total: BREAK_MIN * 60_000, title: state.title })
    else set(IDLE)
  },
}

const subscribe = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}

/** حالة المؤقت مع المتبقي بالمللي ثانية (يتحدث كل ثانية أثناء العمل فقط) */
export function useFocus() {
  const s = useSyncExternalStore(subscribe, () => state)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!s.end) return
    const t = setInterval(() => {
      focus.tick()
      setNow(Date.now())
    }, 1000)
    return () => clearInterval(t)
  }, [s.end])
  const left = s.end ? Math.max(0, s.end - now) : s.left
  return { ...s, left, running: !!s.end, frac: s.total ? left / s.total : 1 }
}

export const mmss = (ms: number) => {
  const t = Math.ceil(ms / 1000)
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}
