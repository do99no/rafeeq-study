import { lazy, Suspense, useEffect, useMemo } from 'react'
import { BookOpenText, CalendarDays, ChartNoAxesColumn, Check, CircleDashed, CircleDot, FileCheck, GraduationCap, House, Layers, NotebookPen, PlayCircle, Sparkles, WandSparkles, type LucideIcon } from 'lucide-react'
import { Crumbs } from '../components/Crumbs'
import { EmptyState } from '../components/EmptyState'
import { openSession } from '../components/IntensivePlan'
import { isDue, normalCards } from '../components/outputs/CardsView'
import { Ring, SubjectIcon } from '../components/SubjectVisual'
import { lessonsCount, num } from '../lib/format'
import { hasAction } from '../lib/lessonActions'
import { lessonPath, subjectPath, type SubjectSection } from '../lib/routes'
import { focusOf, hasAsk, startStudy } from '../lib/study'
import { ScopeContext } from '../lib/subjectScope'
import { go, Link } from '../router'
import { useDocs } from '../services/books/process'
import type { Section } from '../services/books/types'
import { useIntensive } from '../services/study/intensiveData'
import { useSubjectProgress } from '../services/study/progressData'
import { packOf, usePacks } from '../services/study/lessonPack'
import { useData } from '../store/store'
import { openPage } from '../store/viewer'
import type { Notebook } from '../types'

const Review = lazy(() => import('./Review'))
const Exams = lazy(() => import('./Exams'))
const Progress = lazy(() => import('./Progress'))

const TABS: { id: SubjectSection; label: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'نظرة عامة', icon: House },
  { id: 'lesson', label: 'الدرس', icon: WandSparkles },
  { id: 'books', label: 'الكتب', icon: BookOpenText },
  { id: 'review', label: 'المراجعة', icon: Layers },
  { id: 'exams', label: 'الامتحانات والتدريب', icon: FileCheck },
  { id: 'progress', label: 'التقدم', icon: ChartNoAxesColumn },
]

/** أقسام المادة: تظهر في رأس كل صفحات المادة (ومنها مساحة الدرس) */
export function SubjectTabs({ nb, section }: { nb: Notebook; section: SubjectSection }) {
  return (
    <nav className="subject-tabs" aria-label={`أقسام ${nb.title}`}>
      {TABS.map((t) => (
        <Link key={t.id} to={t.id === 'lesson' ? lessonPath(nb.id) : subjectPath(nb.id, t.id)} className="subject-tab" aria-current={section === t.id ? 'page' : undefined}>
          <t.icon aria-hidden="true" />
          <span>{t.label}</span>
        </Link>
      ))}
    </nav>
  )
}

/** الدروس كما في الموقع: درس من المستوى الثاني، أو وحدة بلا دروس تحتها، مجمّعة في وحداتها */
function unitsOf(sections: Section[]) {
  const units: { unit?: Section; lessons: Section[] }[] = []
  sections.forEach((s, k) => {
    if (s.level === 1) {
      const hasKids = sections[k + 1]?.level === 2
      units.push({ unit: s, lessons: hasKids ? [] : [s] })
    } else {
      if (!units.length) units.push({ lessons: [] })
      units[units.length - 1].lessons.push(s)
    }
  })
  return units.filter((u) => u.lessons.length)
}

/** مساحة المادة: كل ما يخص المادة في مكان واحد */
export default function Subject({ id, section, sub }: { id: string; section: SubjectSection; sub?: string }) {
  const data = useData()
  const nb = data.notebooks.find((n) => n.id === id)
  // طلب ينتظر من صفحة أخرى (سؤال أو أداة): مكانه مساحة الدرس
  useEffect(() => {
    if (nb && (hasAsk(id) || hasAction(id))) go(lessonPath(id))
  }, [id, nb])
  if (!nb)
    return (
      <div className="page">
        <EmptyState icon={NotebookPen} title="هذه المادة غير موجودة" text="ربما حُذف دفترها، أو أنها ليست ضمن موادك.">
          <Link to="/notebooks" className="btn btn-primary">المواد</Link>
        </EmptyState>
      </div>
    )
  const scope = { subject: nb.subject ?? nb.title, notebookId: nb.id, bookIds: nb.bookIds, base: subjectPath(nb.id, section === 'overview' ? 'review' : section) }
  return (
    <div className="page subject-page" data-hue={nb.hue}>
      <header className="subject-head">
        <Crumbs items={[{ label: 'المواد', to: '/notebooks' }, { label: nb.title, to: section === 'overview' ? undefined : subjectPath(nb.id) }, ...(section === 'overview' ? [] : [{ label: TABS.find((t) => t.id === section)!.label }])]} />
        <div className="subject-title">
          <span className="sc-icon" aria-hidden="true"><SubjectIcon subject={nb.subject ?? nb.title} size={26} /></span>
          <h1>{nb.title}</h1>
        </div>
        <SubjectTabs nb={nb} section={section} />
      </header>
      <ScopeContext.Provider value={scope}>
        <Suspense fallback={<div className="page-loading" role="status">جارٍ التحميل…</div>}>
          {section === 'books' ? <BooksSection nb={nb} /> : section === 'review' ? <Review kind={sub} /> : section === 'exams' ? <Exams tab={sub} /> : section === 'progress' ? <Progress /> : <Overview nb={nb} />}
        </Suspense>
      </ScopeContext.Provider>
    </div>
  )
}

function Overview({ nb }: { nb: Notebook }) {
  usePacks()
  const data = useData()
  const docs = useDocs()
  const { progress, ready } = useSubjectProgress()
  const { todaySessions, doneKeys, checked } = useIntensive()
  const subject = nb.subject ?? nb.title
  const sp = progress.find((x) => x.subject === subject)
  const state = useMemo(() => new Map((sp?.lessons ?? []).map((l) => [`${l.bookId}:${l.sectionId}`, l.state])), [sp])
  const due = data.outputs.filter((o) => o.notebookId === nb.id).reduce((n, o) => n + (o.data.kind === 'cards' ? normalCards(o.data.cards, o.data.known).filter((c) => isDue(c)).length : 0), 0)
  const today = todaySessions.filter((s) => s.subject === subject)
  const isDone = (k: string) => doneKeys.has(k) || checked.includes(k)
  const total = sp?.total ?? 0
  const left = sp ? sp.total - sp.done : 0
  const focus = nb.focus
  const next = sp?.next
  const books = nb.bookIds.filter((b) => docs[b]?.sections?.length)
  return (
    <div className="subject-overview">
      <section className="so-hero" aria-label="تقدمك في المادة">
        <Ring value={sp ? sp.coverage : null} size={92} stroke={8} label={sp ? `تغطية ${subject} ${sp.coverage}٪` : `لم تبدأ ${subject}`} />
        <div className="so-hero-body">
          <p className="so-stat">
            {sp ? (
              <>
                درست <b>{num(sp.done)}</b> من {lessonsCount(total)}
                {left > 0 && <> · بقي {lessonsCount(left)}</>}
              </>
            ) : (
              'يُحسب تقدمك بعد تجهيز كتب المادة على جهازك.'
            )}
          </p>
          {sp && <p className="muted">الإتقان: {sp.masteryLabel}{sp.openMistakes ? ` · ${num(sp.openMistakes)} نقاط ضعف مفتوحة` : ''}</p>}
          <div className="so-actions">
            {focus && (
              <button className="btn btn-gold" onClick={() => go(lessonPath(nb.id))}>
                <PlayCircle aria-hidden="true" /> تابع: {focus.title}
              </button>
            )}
            {next && next.sectionId !== focus?.sectionId && (
              <button className={focus ? 'btn' : 'btn btn-gold'} onClick={() => startStudy(next.bookId, { bookId: next.bookId, from: next.from, to: next.to, title: next.title, sectionId: next.sectionId })}>
                <GraduationCap aria-hidden="true" /> الدرس التالي: {next.title}
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="so-side">
        <section className="so-block" aria-labelledby="so-today">
          <h2 id="so-today"><CalendarDays aria-hidden="true" /> خطة المادة اليوم</h2>
          {today.length ? (
            <ul className="so-list">
              {today.map((s) => (
                <li key={s.key}>
                  <button className="so-row" onClick={() => openSession(s)} data-done={isDone(s.key) || undefined}>
                    {isDone(s.key) ? <Check aria-hidden="true" /> : <CircleDot aria-hidden="true" />}
                    <span className="grow">{s.title}</span>
                    <small>{num(s.minutes)} د</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">لا جلسات لهذه المادة اليوم في خطتك.</p>
          )}
          <Link to="/plan" className="text-link">الخطة كاملة</Link>
        </section>
        <section className="so-block" aria-labelledby="so-due">
          <h2 id="so-due"><Layers aria-hidden="true" /> للمراجعة</h2>
          <p>{due ? <><b>{num(due)}</b> بطاقة مستحقة اليوم</> : 'لا بطاقات مستحقة اليوم.'}</p>
          {!!sp?.openMistakes && <p><b>{num(sp.openMistakes)}</b> موضوعاً يحتاج إلى علاج</p>}
          <div className="so-links">
            <Link to={subjectPath(nb.id, 'review', 'cards')} className="btn btn-sm">راجع البطاقات</Link>
            <Link to={subjectPath(nb.id, 'progress')} className="btn btn-sm">نقاط الضعف</Link>
          </div>
        </section>
      </div>

      <section className="so-syllabus" aria-labelledby="so-syl">
        <h2 id="so-syl">الوحدات والدروس</h2>
        <p className="muted">
          <Check aria-hidden="true" className="st-done" /> درسته · <CircleDot aria-hidden="true" className="st-started" /> بدأته · <CircleDashed aria-hidden="true" /> لم تبدأه · <Sparkles aria-hidden="true" className="st-ready" /> له محتوى جاهز
        </p>
        {books.length === 0 && <p className="thinking">تُجهَّز كتب المادة على هذا الجهاز…</p>}
        {books.map((bookId) => (
          <div key={bookId} className="so-book">
            {books.length > 1 && <h3 className="so-book-h">{data.books.find((b) => b.id === bookId)?.title}</h3>}
            {unitsOf(docs[bookId]!.sections).map((u, i) => {
              const here = u.lessons.some((l) => l.id === focus?.sectionId || l.id === next?.sectionId)
              const doneN = u.lessons.filter((l) => state.get(`${bookId}:${l.id}`) === 'done').length
              return (
                <details key={u.unit?.id ?? i} className="so-unit" open={here}>
                  <summary>
                    <span className="grow">{u.unit?.title ?? 'دروس'}</span>
                    <small>{num(doneN)} / {num(u.lessons.length)}</small>
                  </summary>
                  <ul className="so-lessons">
                    {u.lessons.map((l) => {
                      const st = state.get(`${bookId}:${l.id}`) ?? 'none'
                      const isReady = ready.has(`${bookId}:${l.id}`) || !!packOf(bookId, l.id)
                      const cur = l.id === focus?.sectionId && bookId === focus?.bookId
                      return (
                        <li key={l.id}>
                          <button className="so-lesson" data-state={st} aria-current={cur || undefined} onClick={() => startStudy(bookId, focusOf(bookId, l))}>
                            {st === 'done' ? <Check aria-hidden="true" className="st-done" /> : st === 'started' ? <CircleDot aria-hidden="true" className="st-started" /> : <CircleDashed aria-hidden="true" />}
                            <span className="grow">{l.title}</span>
                            {isReady && <Sparkles aria-hidden="true" className="st-ready" />}
                            <small>ص {num(l.page)}</small>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </details>
              )
            })}
          </div>
        ))}
      </section>
    </div>
  )
}

function BooksSection({ nb }: { nb: Notebook }) {
  const data = useData()
  const docs = useDocs()
  const books = nb.bookIds.map((id) => data.books.find((b) => b.id === id)).filter((b) => !!b)
  if (!books.length) return <p className="muted">لا كتب في هذه المادة بعد.</p>
  return (
    <div className="subject-books">
      {books.map((b) => {
        const d = docs[b.id]
        return (
          <section key={b.id} className="sb-book" aria-label={b.title}>
            <header className="sb-head">
              <span className="book-icon" aria-hidden="true"><BookOpenText /></span>
              <div className="grow">
                <h2>{b.title}</h2>
                <p className="muted">{d?.pageCount ? `${num(d.pageCount)} صفحة` : ''}{d?.sections?.length ? ` · ${lessonsCount(d.sections.filter((s) => s.level === 2).length || d.sections.length)}` : ''}</p>
              </div>
              <button className="btn btn-primary" onClick={() => openPage({ bookId: b.id, page: d?.sections?.[0]?.page ?? 1 })} disabled={!d}>
                <BookOpenText aria-hidden="true" /> اقرأ الكتاب
              </button>
            </header>
            {d?.sections?.length ? (
              <div className="sb-toc">
                {unitsOf(d.sections).map((u, i) => (
                  <details key={u.unit?.id ?? i} className="so-unit">
                    <summary>
                      <span className="grow">{u.unit?.title ?? 'الفهرس'}</span>
                      {u.unit && <small>ص {num(u.unit.page)}</small>}
                    </summary>
                    <ul className="sb-lessons">
                      {u.lessons.map((l) => (
                        <li key={l.id}>
                          <span className="grow">{l.title}</span>
                          <button className="btn btn-sm" onClick={() => openPage({ bookId: b.id, page: l.page })} title={`افتح الكتاب على الصفحة ${l.page}`}>ص {num(l.page)}–{num(l.endPage)}</button>
                          <button className="btn btn-sm btn-primary" onClick={() => startStudy(b.id, focusOf(b.id, l))}>ادرسه</button>
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </div>
            ) : (
              <p className="thinking">يُجهَّز فهرس الكتاب على هذا الجهاز…</p>
            )}
          </section>
        )
      })}
    </div>
  )
}
