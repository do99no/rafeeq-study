import { Fragment, useState, type ReactNode } from 'react'

/**
 * عرض آمن لنص المحتوى الإضافي (يكتبه المسؤول بتنسيق مبسط). لا يُستخدم HTML إطلاقاً:
 * كل شيء يُبنى عناصر React من نص خام، فأي <script> أو وسم يظهر نصاً عادياً (لا XSS).
 *
 * التنسيق: «# عنوان» و«## عنوان فرعي»، «- نقطة»، «1. مرقم»، «**عريض**»، «[نص](https://رابط)»، وسطر فارغ بين الفقرات.
 */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*(.+?)\*\*|\[([^\]]{1,200})\]\((https:\/\/[^\s)]{1,1000})\)/g
  let last = 0
  let m: RegExpExecArray | null
  let k = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1] !== undefined) out.push(<strong key={k++}>{m[1]}</strong>)
    else out.push(<a key={k++} href={m[3]} target="_blank" rel="noopener noreferrer nofollow">{m[2]}</a>)
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  let k = 0
  while (i < lines.length) {
    const l = lines[i]!
    if (!l.trim()) { i++; continue }
    if (/^##\s+/.test(l)) { blocks.push(<h4 key={k++}>{inline(l.replace(/^##\s+/, ''))}</h4>); i++; continue }
    if (/^#\s+/.test(l)) { blocks.push(<h3 key={k++}>{inline(l.replace(/^#\s+/, ''))}</h3>); i++; continue }
    if (/^\s*[-•]\s+/.test(l)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-•]\s+/.test(lines[i]!)) items.push(lines[i++]!.replace(/^\s*[-•]\s+/, ''))
      blocks.push(<ul key={k++}>{items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ul>)
      continue
    }
    if (/^\s*[0-9٠-٩]+[.)]\s+/.test(l)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[0-9٠-٩]+[.)]\s+/.test(lines[i]!)) items.push(lines[i++]!.replace(/^\s*[0-9٠-٩]+[.)]\s+/, ''))
      blocks.push(<ol key={k++}>{items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ol>)
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,2}\s|\s*[-•]\s|\s*[0-9٠-٩]+[.)]\s)/.test(lines[i]!)) para.push(lines[i++]!)
    blocks.push(<p key={k++}>{para.map((t, j) => <Fragment key={j}>{j > 0 && <br />}{inline(t)}</Fragment>)}</p>)
  }
  return <div className="rich-text" dir="auto">{blocks}</div>
}

/** بطاقات: كل سطر «الوجه || الظهر» */
export const parseCards = (text: string) =>
  text.split('\n').map((l) => l.split('||')).filter((p) => p.length >= 2 && p[0]!.trim() && p[1]!.trim()).map((p) => ({ q: p[0]!.trim(), a: p.slice(1).join('||').trim() }))

export function CardsBox({ text }: { text: string }) {
  const cards = parseCards(text)
  const [i, setI] = useState(0)
  const [open, setOpen] = useState(false)
  if (!cards.length) return <RichText text={text} />
  const c = cards[i]!
  return (
    <div className="xc-cards">
      <button className="xc-card" onClick={() => setOpen(!open)} aria-live="polite">
        <span className="muted">{open ? 'الإجابة' : 'السؤال'} · {i + 1} من {cards.length}</span>
        <strong>{open ? c.a : c.q}</strong>
        <small className="muted">{open ? '' : 'اضغط لإظهار الإجابة'}</small>
      </button>
      <div className="row-actions">
        <button className="btn btn-sm" disabled={i === 0} onClick={() => (setI(i - 1), setOpen(false))}>السابقة</button>
        <button className="btn btn-sm" disabled={i === cards.length - 1} onClick={() => (setI(i + 1), setOpen(false))}>التالية</button>
      </div>
    </div>
  )
}

/** اختبار: كتل يفصلها سطر فارغ. «س: السؤال» ثم خيارات «- خيار» والصحيح «* خيار»، واختياري «التعليل: …» */
export function parseQuiz(text: string) {
  return text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((b) => {
    const ls = b.split('\n').map((x) => x.trim()).filter(Boolean)
    const q = ls.find((x) => /^س\s*[:：]/.test(x))?.replace(/^س\s*[:：]\s*/, '')
    const opts = ls.filter((x) => /^[-*]\s+/.test(x)).map((x) => ({ t: x.replace(/^[-*]\s+/, ''), ok: x.startsWith('*') }))
    const why = ls.find((x) => /^التعليل\s*[:：]/.test(x))?.replace(/^التعليل\s*[:：]\s*/, '')
    return q && opts.length >= 2 && opts.some((o) => o.ok) ? { q, opts, why } : null
  }).filter((x): x is NonNullable<typeof x> => !!x)
}

export function QuizBox({ text }: { text: string }) {
  const qs = parseQuiz(text)
  const [ans, setAns] = useState<Record<number, number>>({})
  if (!qs.length) return <RichText text={text} />
  const done = Object.keys(ans).length
  const right = qs.filter((q, i) => ans[i] !== undefined && q.opts[ans[i]!]!.ok).length
  return (
    <div className="xc-quiz">
      {qs.map((q, i) => (
        <fieldset key={i} className="xc-q">
          <legend>{i + 1}. {q.q}</legend>
          {q.opts.map((o, j) => {
            const picked = ans[i] === j
            const shown = ans[i] !== undefined
            return (
              <button key={j} className="xc-opt" data-state={shown ? (o.ok ? 'ok' : picked ? 'bad' : undefined) : undefined} disabled={shown} onClick={() => setAns({ ...ans, [i]: j })}>
                {o.t}
              </button>
            )
          })}
          {ans[i] !== undefined && <p className="muted">{q.opts[ans[i]!]!.ok ? 'إجابة صحيحة.' : 'إجابة غير صحيحة.'}{q.why ? ` ${q.why}` : ''}</p>}
        </fieldset>
      ))}
      <p><b>النتيجة:</b> {right} من {qs.length}{done < qs.length ? ` (أجبت عن ${done})` : ''}</p>
      {done > 0 && <button className="btn btn-sm" onClick={() => setAns({})}>أعد المحاولة</button>}
    </div>
  )
}

/** خريطة ذهنية: قائمة متداخلة بالمسافات «- فكرة» */
export function MindTree({ text }: { text: string }) {
  type N = { t: string; c: N[] }
  const root: N = { t: '', c: [] }
  const stack: { d: number; n: N }[] = [{ d: -1, n: root }]
  for (const l of text.replace(/\r\n?/g, '\n').split('\n')) {
    const m = l.match(/^(\s*)[-•*]\s+(.+)$/)
    if (!m) continue
    const d = m[1]!.replace(/\t/g, '  ').length
    while (stack.length > 1 && stack[stack.length - 1]!.d >= d) stack.pop()
    const n = { t: m[2]!, c: [] }
    stack[stack.length - 1]!.n.c.push(n)
    stack.push({ d, n })
  }
  if (!root.c.length) return <RichText text={text} />
  const draw = (ns: N[]): ReactNode => <ul>{ns.map((n, i) => <li key={i}><span className="xc-node">{inline(n.t)}</span>{n.c.length > 0 && draw(n.c)}</li>)}</ul>
  return <div className="xc-mind">{draw(root.c)}</div>
}

/** يعرض نص المحتوى بحسب نوعه */
export function ContentBody({ type, text }: { type: string; text: string }) {
  if (!text.trim()) return null
  if (type === 'cards') return <CardsBox text={text} />
  if (type === 'quiz') return <QuizBox text={text} />
  if (type === 'mindmap') return <MindTree text={text} />
  return <RichText text={text} />
}

export const TYPE_LABEL: Record<string, string> = {
  lesson: 'شرح أو درس إضافي', pdf: 'ملف PDF', book: 'كتاب أو ملزمة', video: 'فيديو', link: 'رابط خارجي', summary: 'ملخص', mindmap: 'خريطة ذهنية',
  cards: 'بطاقات تعليمية', quiz: 'اختبار', worksheet: 'ورقة عمل', review: 'مراجعة', announcement: 'إعلان أو تنبيه', enrichment: 'محتوى إثرائي',
}
