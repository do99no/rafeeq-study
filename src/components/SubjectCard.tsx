import { Layers, PlayCircle } from 'lucide-react'
import { isDue, normalCards } from './outputs/CardsView'
import { Ring, SubjectIcon } from './SubjectVisual'
import { lessonsCount, num } from '../lib/format'
import { lessonPath, subjectPath } from '../lib/routes'
import { go, Link } from '../router'
import type { SubjectProgress } from '../lib/progress'
import { useData } from '../store/store'
import type { Notebook } from '../types'

/** بطاقة مادة: التقدم الفعلي، وآخر درس، والتالي، والمتبقي، والمراجعة المستحقة. تفتح مساحة المادة */
export function SubjectCard({ nb, sp }: { nb: Notebook; sp?: SubjectProgress }) {
  const { outputs } = useData()
  const subject = nb.subject ?? nb.title
  const started = !!sp && (sp.done > 0 || sp.started > 0)
  const due = outputs.filter((o) => o.notebookId === nb.id).reduce((n, o) => n + (o.data.kind === 'cards' ? normalCards(o.data.cards, o.data.known).filter((c) => isDue(c)).length : 0), 0)
  const left = sp ? sp.total - sp.done : 0
  return (
    <article className="subject-card sc-rich" data-hue={nb.hue}>
      <span className="sc-icon" aria-hidden="true"><SubjectIcon subject={subject} /></span>
      <div className="sc-body">
        <h3>
          <Link to={subjectPath(nb.id)} className="stretched">{nb.title}</Link>
        </h3>
        <small className="muted">
          {sp ? (started ? `${sp.coverage}٪ من المنهج · الإتقان: ${sp.masteryLabel}` : `${lessonsCount(sp.total)} · لم تبدأها بعد`) : 'تُجهَّز كتبها على هذا الجهاز…'}
        </small>
        {nb.focus && <small className="sc-line">آخر درس: {nb.focus.title}</small>}
        {sp?.next && sp.next.sectionId !== nb.focus?.sectionId && <small className="sc-next">التالي: {sp.next.title}</small>}
        <span className="sc-meta">
          {sp && left > 0 && <span>بقي {lessonsCount(left)}</span>}
          {due > 0 && (
            <span className="sc-due">
              <Layers aria-hidden="true" /> {num(due)} بطاقة للمراجعة
            </span>
          )}
        </span>
      </div>
      <div className="sc-side">
        <Ring value={started ? sp!.coverage : null} label={started ? `تغطية ${nb.title} ${sp!.coverage}٪` : `لم تبدأ ${nb.title}`} />
        {nb.focus && (
          <button className="btn btn-sm sc-go" onClick={() => go(lessonPath(nb.id))} aria-label={`تابع درس ${nb.focus.title}`}>
            <PlayCircle aria-hidden="true" /> تابع
          </button>
        )}
      </div>
    </article>
  )
}

/** مادة واحدة لكل اسم (الدفتر الذي فيه آخر درس، أو الأحدث) */
export function subjectNotebooks(notebooks: Notebook[]) {
  const by = new Map<string, Notebook>()
  for (const n of [...notebooks].filter((n) => n.bookIds.length).sort((a, b) => Number(!!b.focus) - Number(!!a.focus) || b.lastOpenedAt - a.lastOpenedAt))
    if (!by.has(n.title)) by.set(n.title, n)
  return [...by.values()]
}
