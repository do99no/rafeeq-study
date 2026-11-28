import { useEffect, useId, useRef, type ReactNode } from 'react'
import { ArrowRight, X } from 'lucide-react'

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
  useEffect(() => {
    const el = ref.current!
    if (!el.open) el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`dialog dialog-${variant}`}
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
