import { useEffect, useRef, useState } from 'react'
import { ASK_EVENT } from '../lib/navState'
import { Pause, Play, Send, Sparkles, X } from 'lucide-react'
import { focus, mmss, useFocus } from '../lib/focusTimer'
import { startStudy } from '../lib/study'
import { useData } from '../store/store'
import { SubjectIcon } from './SubjectVisual'

/** مؤقت الجلسة الجارية: شارة صغيرة عائمة في كل الصفحات */
export function FocusPill() {
  const f = useFocus()
  if (!f.phase) return null
  return (
    <div className="focus-pill" data-phase={f.phase} role="timer" aria-label={`${f.phase === 'break' ? 'استراحة' : 'جلسة تركيز'}: ${mmss(f.left)}`}>
      <span className="fp-ring" style={{ ['--p' as string]: `${(1 - f.frac) * 360}deg` }} aria-hidden="true" />
      <span className="fp-t">
        <b>{mmss(f.left)}</b>
        <small>{f.phase === 'break' ? 'استراحة' : 'تركيز'}</small>
      </span>
      <button className="fp-btn" onClick={f.running ? focus.pause : focus.resume} aria-label={f.running ? 'إيقاف مؤقت' : 'متابعة'}>
        {f.running ? <Pause /> : <Play />}
      </button>
      <button className="fp-btn" onClick={focus.stop} aria-label="إنهاء الجلسة">
        <X />
      </button>
    </div>
  )
}

const SUGGEST = ['اشرح لي آخر درس درسته ببساطة', 'اختبرني في آخر درس درسته', 'ما أهم ما يأتي في الامتحان من هذه المادة؟']

/** كرة رفيق العائمة: سؤال سريع من أي صفحة، يفتح مساحة المادة ويرسل السؤال إلى المدرّس */
export function AskOrb() {
  const { notebooks, studied } = useData()
  const subjects = [...notebooks].filter((n) => n.bookIds.length).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
  const [open, setOpen] = useState(false)
  const [nb, setNb] = useState<string>('')
  const [q, setQ] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  // «اسأل رفيق» من القائمة الجانبية أو قائمة الهاتف
  useEffect(() => {
    const f = () => setOpen(true)
    addEventListener(ASK_EVENT, f)
    return () => removeEventListener(ASK_EVENT, f)
  }, [])
  const pick = subjects.find((n) => n.id === nb) ?? subjects[0]
  useEffect(() => {
    if (!open) return
    input.current?.focus()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open])
  if (!subjects.length) return null
  const send = (text: string) => {
    if (!text.trim() || !pick) return
    // آخر درس درسه الطالب في هذه المادة، ليجيب المدرّس في سياقه
    const last = Object.values(studied).filter((s) => s.notebookId === pick.id || pick.bookIds.includes(s.bookId)).sort((a, b) => b.at - a.at)[0]
    const about = /آخر درس/.test(text) && last
    setOpen(false)
    setQ('')
    startStudy(about ? last.bookId : pick.bookIds[0], about ? { bookId: last.bookId, from: last.from, to: last.to, title: last.title } : undefined, { text: about ? text.replace('آخر درس درسته', `درس «${last.title}»`) : text.trim(), task: 'answer' })
  }
  return (
    <>
      <button className="ask-orb" data-open={open} onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="ask-panel" aria-label={open ? 'إغلاق' : 'اسأل رفيق'} title="اسأل رفيق">
        <span>{open ? <X /> : <Sparkles />}</span>
      </button>
      {open && (
        <div className="ask-panel" id="ask-panel" role="dialog" aria-label="اسأل رفيق">
          <header>
            <span className="ask-badge" aria-hidden="true"><Sparkles /></span>
            <div>
              <strong>اسأل رفيق</strong>
              <small>يجيبك من كتبك ويذكر الصفحة</small>
            </div>
          </header>
          <div className="ask-subjects" role="radiogroup" aria-label="المادة">
            {subjects.map((n) => (
              <button key={n.id} role="radio" aria-checked={n.id === pick?.id} onClick={() => setNb(n.id)}>
                <SubjectIcon subject={n.subject} size={16} />
                {n.title}
              </button>
            ))}
          </div>
          <div className="ask-suggest">
            {SUGGEST.map((s) => (
              <button key={s} onClick={() => send(s)}>{s}</button>
            ))}
          </div>
          <form
            className="ask-in"
            onSubmit={(e) => {
              e.preventDefault()
              send(q)
            }}
          >
            <textarea
              ref={input}
              rows={2}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send(q)
                }
              }}
              placeholder={`سؤالك في ${pick?.title ?? 'المادة'}…`}
              aria-label="سؤالك"
            />
            <button className="btn btn-gold" disabled={!q.trim()} aria-label="أرسل">
              <Send />
            </button>
          </form>
        </div>
      )}
    </>
  )
}
