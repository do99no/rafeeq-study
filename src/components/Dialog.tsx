import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Maximize2, Minimize2, X } from 'lucide-react'

const WIDE_KEY = 'rafeeq-dialog-expanded'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  /** modal: نافذة وسطية، start/end: درج جانبي */
  variant?: 'modal' | 'wide' | 'reader' | 'start' | 'end'
  /** زر رجوع واضح بنص (مثل «رجوع إلى الدرس») بدل علامة الإغلاق وحدها */
  back?: string
  /** سمات للعرض (حجم النص، وضع التركيز) */
  data?: Record<string, string>
  /** أدوات صغيرة بجانب العنوان */
  tools?: ReactNode
}

/** يعتمد عنصر dialog الأصلي: حصر التركيز وزر Escape دون مكتبة. */
export function Dialog({ title, onClose, children, variant = 'modal', back, data, tools }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedBackdrop = useRef(false)
  const id = useId()
  // النوافذ الواسعة (الأدوات): وضع تركيز بالشاشة كلها افتراضياً، والعرض العادي باختيار الطالب ويُتذكر
  const [expanded, setExpanded] = useState(() => { try { return variant === 'wide' && localStorage.getItem(WIDE_KEY) !== '0' } catch { return false } })
  const toggleExpand = () => setExpanded((v) => { try { localStorage.setItem(WIDE_KEY, v ? '0' : '1') } catch { /* بلا تخزين */ } return !v })
  useEffect(() => {
    const el = ref.current!
    if (!el.open) el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`dialog dialog-${variant}`}
      data-expanded={expanded || undefined}
      {...Object.fromEntries(Object.entries(data ?? {}).map(([k, v]) => [`data-${k}`, v]))}
      aria-labelledby={id}
      onCancel={(e) => {
        if (e.target !== ref.current) return // إلغاء منتقي الملفات يصل إلى هنا أيضاً
        e.preventDefault()
        onClose()
      }}
      onMouseDown={(e) => (pressedBackdrop.current = e.target === ref.current)}
      onClick={(e) => e.target === ref.current && pressedBackdrop.current && onClose()}
    >
      <div className="dialog-box">
        <header className="dialog-head">
          {back && (
            <button className="btn btn-sm dialog-back" onClick={onClose} aria-label={back} title={back}>
              <ArrowRight aria-hidden="true" /> <span className="dialog-back-text">{back}</span>
            </button>
          )}
          <h2 id={id}>{title}</h2>
          {tools}
          {variant === 'wide' && (
            <button className="icon-btn dialog-expand" onClick={toggleExpand} aria-pressed={expanded} aria-label={expanded ? 'العرض العادي' : 'توسيع إلى الشاشة كلها'} title={expanded ? 'العرض العادي' : 'توسيع إلى الشاشة كلها'}>
              {expanded ? <Minimize2 /> : <Maximize2 />}
            </button>
          )}
          <button className="icon-btn" onClick={onClose} aria-label="إغلاق">
            <X />
          </button>
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  )
}

export function ConfirmDialog(p: { title: string; text: string; action: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog title={p.title} onClose={p.onClose}>
      <p className="muted">{p.text}</p>
      <div className="dialog-actions">
        <button
          className="btn btn-danger"
          onClick={() => {
            p.onConfirm()
            p.onClose()
          }}
        >
          {p.action}
        </button>
        <button className="btn" onClick={p.onClose}>
          تراجع
        </button>
      </div>
    </Dialog>
  )
}
