import { useEffect, useState } from 'react'
import { Volume2 } from 'lucide-react'
import { arabicVoices, canSpeak, speak } from '../lib/speech'
import { getState } from '../store/store'
import { toast } from '../store/toast'

/** مناطق القراءة التي يُعرض فيها زر «استمع» عند تحديد نص (لا الحقول ولا القوائم) */
const AREAS = '.msg-ai, .rich, .dialog-body, .lesson-start, .ws-panel-body, .chat-scroll, .cite-quote, .place-report, .iplan'

/** يقرأ ما يحدده الطالب من نص: زر صغير بجوار التحديد، لا يظهر إلا عند الطلب ولا يشغّل شيئاً تلقائياً */
export function SelectionSpeak() {
  const [at, setAt] = useState<{ x: number; y: number; text: string } | null>(null)
  useEffect(() => {
    if (!canSpeak) return
    let t: ReturnType<typeof setTimeout>
    const check = () => {
      clearTimeout(t)
      t = setTimeout(() => {
        const sel = document.getSelection()
        const text = sel?.toString().trim() ?? ''
        const node = sel?.anchorNode instanceof Element ? sel.anchorNode : sel?.anchorNode?.parentElement
        if (!sel || sel.isCollapsed || text.length < 2 || text.length > 6000 || !node?.closest(AREAS) || node.closest('input, textarea, [contenteditable]')) return setAt(null)
        const r = sel.getRangeAt(0).getBoundingClientRect()
        if (!r.width && !r.height) return setAt(null)
        // فوق التحديد ما أمكن، وداخل الشاشة دائماً
        const x = Math.min(window.innerWidth - 72, Math.max(8, r.left + r.width / 2 - 40))
        const y = r.top > 56 ? r.top - 48 : Math.min(window.innerHeight - 56, r.bottom + 8)
        setAt({ x, y, text })
      }, 220)
    }
    const hide = () => setAt(null)
    document.addEventListener('selectionchange', check)
    window.addEventListener('scroll', hide, { passive: true, capture: true })
    return () => (document.removeEventListener('selectionchange', check), window.removeEventListener('scroll', hide, { capture: true }), clearTimeout(t))
  }, [])
  if (!at) return null
  return (
    <button
      className="sel-speak"
      style={{ left: at.x, top: at.y }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (!arabicVoices().length && /[؀-ۿ]/.test(at.text)) toast('لا يوجد صوت عربي في هذا الجهاز. على أندرويد فعّل العربية في «خدمات Google للتحويل من نص إلى كلام»، وعلى الكمبيوتر يوفر Edge أصواتاً عربية طبيعية.')
        const s = getState().data.settings
        speak(at.text, { voice: s.voice, rate: s.rate, title: 'النص المحدد' })
        setAt(null)
      }}
    >
      <Volume2 aria-hidden="true" /> استمع
    </button>
  )
}
