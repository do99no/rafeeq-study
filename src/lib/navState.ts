import { useSyncExternalStore } from 'react'

/**
 * حالة القائمة الجانبية المحفوظة على الجهاز: مطوية (شريط أيقونات بتسميات قصيرة) أم موسّعة،
 * وأي العناصر الفرعية مفتوحة. تبقى كما تركها الطالب عند التنقل بين الصفحات.
 */
const KEY = 'rafeeq-nav'
interface NavState { collapsed: boolean; open: Record<string, boolean> }
const load = (): NavState => {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return { collapsed: !!x.collapsed, open: x.open && typeof x.open === 'object' ? x.open : {} }
  } catch {
    return { collapsed: false, open: {} }
  }
}
let state = load()
const subs = new Set<() => void>()
const set = (s: NavState) => {
  state = s
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* بلا تخزين: تبقى للجلسة */ }
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f))
export const useNav = () => useSyncExternalStore(subscribe, () => state)
export const nav = {
  toggleCollapsed: () => set({ ...state, collapsed: !state.collapsed }),
  setOpen: (id: string, v: boolean) => set({ ...state, open: { ...state.open, [id]: v } }),
}

/** طلب «اسأل رفيق» من القائمة: تفتحه الكرة العائمة، أو المحادثة داخل مساحة المادة */
export const ASK_EVENT = 'rafeeq:ask'
export const askRafeeq = () => dispatchEvent(new Event(ASK_EVENT))
/** البحث السريع (Ctrl+K) */
export const SEARCH_EVENT = 'rafeeq:search'
export const openSearch = () => dispatchEvent(new Event(SEARCH_EVENT))
