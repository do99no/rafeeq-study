import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpenCheck, Check, ChevronLeft, CircleHelp, Eye, Library, ListChecks, RotateCcw, Search, Star, Target, Timer, X, Zap } from 'lucide-react'
import { RichText } from '../components/RichText'
import { HUE_OF } from '../lib/study'
import { locale, num, questionsCount } from '../lib/format'
import { normalize } from '../lib/arabic'
import { Link, go } from '../router'
import { needsPlacement, usePlacement } from '../services/study/placement'
import { getAccount, useAccount } from '../services/server/account'
import { load, save } from '../services/storage/local'
import {
  lessonKey, loadLesson, loadProgress, loadReview, record, searchBank, totals, TYPE_LABEL, useTree,
  type BankLesson, type BankQ, type QProg, type Tree,
} from '../services/study/qbank'

/**
 * الدراسة بالأسئلة والأجوبة: المادة ← الوحدة ← الدرس ← بنك الأسئلة.
 * سؤال واحد في كل مرة، والإجابة لا تظهر قبل أن يطلبها الطالب، وكشف الإجابة وحده لا يُعد إتقاناً.
 */
const SUBJECT_ORDER = ['الرياضيات', 'الفيزياء', 'الكيمياء', 'الأحياء', 'العلوم الهندسية', 'اللغة العربية', 'اللغة الإنجليزية', 'التربية الإسلامية']
const enc = encodeURIComponent
const lessonPathOf = (l: { b: string; s: string }, mode?: string) => `/bank/l/${enc(l.b)}/${enc(l.s)}${mode ? `/${mode}` : ''}`
const uidKey = (k: string) => `${k}:${getAccount().session?.user.id ?? ''}`

export default function Bank({ path }: { path: string }) {
  const seg = path.split('?')[0].split('/').slice(2).map((x) => decodeURIComponent(x))
  const { tree, error } = useTree()
  if (!tree) return <div className="page qb-page"><p className="page-loading" role="status">{error ? 'تعذّر تحميل بنك الأسئلة. تأكد من الاتصال ثم أعد فتح الصفحة.' : 'جارٍ تحميل بنك الأسئلة…'}</p></div>
  if (seg[0] === 's' && seg[1]) return <SubjectView tree={tree} subject={seg[1]} />
  if (seg[0] === 'l' && seg[1] && seg[2]) return <LessonView key={`${seg[1]}|${seg[2]}|${seg[3] ?? ''}`} tree={tree} b={seg[1]} s={seg[2]} mode={seg[3] === 'test' ? 'test' : seg[3] === 'mistakes' ? 'mistakes' : 'study'} />
  if (seg[0] === 'r' && ['mistakes', 'quick', 'marked'].includes(seg[1])) return <ReviewView key={path} tree={tree} mode={seg[1] as 'mistakes' | 'quick' | 'marked'} subject={seg[2]} />
  if (seg[0] === 'all') return <BrowseView tree={tree} subject={seg[1]} b={seg[2]} s={seg[3]} />
  return <BankHome tree={tree} />
}

// ===== الصفحة الرئيسية للبنك =====
export function BankHome({ tree: t }: { tree?: Tree }) {
  const { tree: live } = useTree()
  const tree = t ?? live
  const name = useAccount().session?.user.name ?? ''
  const placement = usePlacement()
  if (!tree) return <div className="page qb-page"><p className="page-loading" role="status">جارٍ تحميل بنك الأسئلة…</p></div>
  const all = totals(tree)
  const subjects = SUBJECT_ORDER.filter((s) => tree.lessons.some((l) => l.subject === s))
  const last = load<{ b: string; s: string; i: number }>(uidKey('qbank-last'))
  const lastLesson = last ? tree.lessons.find((l) => l.b === last.b && l.s === last.s) : undefined
  const hour = new Date().getHours()
  return (
    <div className="page qb-page" data-testid="qbank-home">
      <header className="page-head">
        <div>
          <p className="orb-eyebrow">{new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>{hour < 5 ? 'سهرة موفقة' : hour < 12 ? 'صباح الخير' : 'مساء الخير'}{name ? `، ${name}` : ''}</h1>
          <p className="page-sub">ادرس بالأسئلة والأجوبة: اختر مادة ثم درساً، وأجب عن سؤال واحد في كل مرة، ثم اكشف الإجابة وقيّم نفسك.</p>
        </div>
      </header>

      {needsPlacement(placement) && (
        <Link to="/placement" className="hero-action place-cta">
          <Target aria-hidden="true" />
          <span className="grow"><strong>ابدأ باختبار تحديد المستوى</strong><small>اختبار قصير لكل مادة يحدد من أين تبدأ.</small></span>
          <ArrowLeft aria-hidden="true" />
        </Link>
      )}

      {lastLesson && (
        <Link to={lessonPathOf(lastLesson)} className="qb-continue" data-testid="qbank-continue">
          <BookOpenCheck aria-hidden="true" />
          <span className="grow"><small>تابع من حيث توقفت</small><strong>{lastLesson.lesson}</strong><small>{lastLesson.subject} · {lastLesson.book}</small></span>
          <ArrowLeft aria-hidden="true" />
        </Link>
      )}

      <section className="qb-stats" aria-label="تقدمك في بنك الأسئلة">
        <div><b>{num(all.done)}</b><small>من {num(all.n)} سؤالاً درستها</small></div>
        <div><b>{num(all.right)}</b><small>أجبت عنها صحيحاً</small></div>
        <div><b>{num(all.wrong + all.review)}</b><small>تحتاج مراجعة</small></div>
        <div><b>{num(all.marked)}</b><small>مهمة (عليها علامة)</small></div>
      </section>

      <nav className="qb-actions" aria-label="طرق المراجعة">
        <Link to="/bank/r/mistakes" className="qb-action" data-testid="qbank-go-mistakes"><RotateCcw aria-hidden="true" /><span><strong>مراجعة الأخطاء</strong><small>ما أخطأت فيه أو صنفته «يحتاج مراجعة»</small></span></Link>
        <Link to="/bank/r/quick" className="qb-action" data-testid="qbank-go-quick"><Zap aria-hidden="true" /><span><strong>مراجعة سريعة</strong><small>عشرة أسئلة قصيرة مما حان موعد مراجعته</small></span></Link>
        <Link to="/bank/r/marked" className="qb-action"><Star aria-hidden="true" /><span><strong>الأسئلة المهمة</strong><small>ما وضعت عليه علامة</small></span></Link>
        <Link to="/bank/all" className="qb-action" data-testid="qbank-go-all"><Library aria-hidden="true" /><span><strong>بنك الأسئلة الكامل</strong><small>استعرض الأسئلة حسب المادة والوحدة والدرس</small></span></Link>
      </nav>

      <BankSearch />

      <h2 className="qb-h2">المواد</h2>
      <ul className="qb-subjects" data-testid="qbank-subjects">
        {subjects.map((s) => {
          const x = totals(tree, s)
          const pct = x.n ? Math.round((x.right / x.n) * 100) : 0
          return (
            <li key={s}>
              <Link to={`/bank/s/${enc(s)}`} className="qb-subject" data-hue={HUE_OF[s] ?? 'violet'}>
                <strong>{s}</strong>
                <small>{num(x.lessons)} درساً · {questionsCount(x.n)}</small>
                <span className="qb-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`أجبت صحيحاً عن ${pct}٪ من أسئلة ${s}`}><span style={{ width: `${pct}%` }} /></span>
                <small>{x.done ? `درست ${num(x.done)} · صحيح ${num(x.right)}${x.wrong + x.review ? ` · للمراجعة ${num(x.wrong + x.review)}` : ''}` : 'لم تبدأ بعد'}</small>
              </Link>
            </li>
          )
        })}
      </ul>
      <Link to="/guide" className="home-plan-link home-guide-link" data-testid="home-guide">
        <CircleHelp aria-hidden="true" />
        <span className="grow"><strong>دليل الاستخدام</strong><small>كيف تدرس بالأسئلة والأجوبة، وتختبر نفسك، وتراجع أخطاءك.</small></span>
        <ArrowLeft aria-hidden="true" />
      </Link>
    </div>
  )
}

function BankSearch() {
  const [q, setQ] = useState('')
  const [res, setRes] = useState<Awaited<ReturnType<typeof searchBank>> | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const t = q.trim()
    if (t.length < 2) return setRes(null)
    const h = setTimeout(() => {
      setBusy(true)
      searchBank(t).then(setRes, () => setRes({ lessons: [], questions: [] })).finally(() => setBusy(false))
    }, 350)
    return () => clearTimeout(h)
  }, [q])
  return (
    <section className="qb-search" aria-label="بحث في الأسئلة">
      <label className="studio-search">
        <Search aria-hidden="true" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث عن درس أو سؤال: الموجات، المصفوفات، علل…" aria-label="ابحث في بنك الأسئلة" data-testid="qbank-search" />
      </label>
      {busy && <p className="qb-muted" role="status">جارٍ البحث…</p>}
      {res && !busy && (
        <div className="qb-search-res" data-testid="qbank-search-res">
          {!res.lessons.length && !res.questions.length && <p className="qb-muted">لا نتيجة لـ«{q}».</p>}
          {res.lessons.length > 0 && <ul className="qb-list">{res.lessons.map((l) => <li key={lessonKey(l.b, l.s)}><Link to={lessonPathOf(l)} className="qb-row"><BookOpenCheck aria-hidden="true" /><span className="grow"><strong>{l.lesson}</strong><small>درس · {l.subject} · {l.book}</small></span><ChevronLeft aria-hidden="true" /></Link></li>)}</ul>}
          {res.questions.length > 0 && <ul className="qb-list">{res.questions.map((x) => <li key={x.id}><Link to={`${lessonPathOf(x)}?q=${x.id}`} className="qb-row"><CircleHelp aria-hidden="true" /><span className="grow"><span className="qb-clamp">{x.q}</span><small>سؤال · {x.subject} · {x.lesson}</small></span><ChevronLeft aria-hidden="true" /></Link></li>)}</ul>}
        </div>
      )}
    </section>
  )
}

// ===== المادة: الكتب والوحدات والدروس =====
function groupUnits(lessons: BankLesson[]) {
  const books = new Map<string, Map<string, BankLesson[]>>()
  for (const l of [...lessons].sort((a, b) => a.book.localeCompare(b.book, 'ar') || a.uo - b.uo || a.lo - b.lo)) {
    const u = books.get(l.book) ?? new Map<string, BankLesson[]>()
    u.set(l.unit || 'دروس الكتاب', [...(u.get(l.unit || 'دروس الكتاب') ?? []), l])
    books.set(l.book, u)
  }
  return books
}
function SubjectView({ tree, subject }: { tree: Tree; subject: string }) {
  const lessons = tree.lessons.filter((l) => l.subject === subject)
  if (!lessons.length) return <NotFound text="هذه المادة غير متاحة لك، أو لا أسئلة فيها بعد." />
  const x = totals(tree, subject)
  return (
    <div className="page qb-page" data-testid="qbank-subject">
      <nav className="crumbs" aria-label="المسار"><Link to="/bank">بنك الأسئلة</Link><span aria-hidden="true">/</span><span>{subject}</span></nav>
      <header className="page-head">
        <div>
          <h1>{subject}</h1>
          <p className="page-sub">{num(x.lessons)} درساً · {questionsCount(x.n)} · درست {num(x.done)} وأجبت صحيحاً عن {num(x.right)}</p>
        </div>
      </header>
      <nav className="qb-actions qb-actions-sm" aria-label={`مراجعة ${subject}`}>
        <Link to={`/bank/r/mistakes/${enc(subject)}`} className="qb-action"><RotateCcw aria-hidden="true" /><span><strong>أخطائي في {subject}</strong></span></Link>
        <Link to={`/bank/r/quick/${enc(subject)}`} className="qb-action"><Zap aria-hidden="true" /><span><strong>مراجعة سريعة</strong></span></Link>
      </nav>
      {[...groupUnits(lessons)].map(([book, units]) => (
        <section key={book} className="qb-book">
          <h2 className="qb-h2"><Library aria-hidden="true" /> {book}</h2>
          {[...units].map(([unit, ls], ui) => (
            <details key={unit} className="qb-unit" open={ui === 0 || units.size <= 2 || ls.some((l) => tree.progress[lessonKey(l.b, l.s)])}>
              <summary><strong>{unit}</strong><small>{num(ls.length)} درساً</small></summary>
              <ul className="qb-list">
                {ls.map((l) => {
                  const p = tree.progress[lessonKey(l.b, l.s)]
                  const done = p ? p.right + p.wrong + p.review : 0
                  const pct = l.n ? Math.round(((p?.right ?? 0) / l.n) * 100) : 0
                  return (
                    <li key={l.s}>
                      <Link to={lessonPathOf(l)} className="qb-row" data-testid="qbank-lesson-link">
                        <span className="grow">
                          <strong>{l.lesson}</strong>
                          <small>{questionsCount(l.n ?? 0)}{done ? ` · درست ${num(done)}` : ''}{p?.wrong || p?.review ? ` · للمراجعة ${num((p?.wrong ?? 0) + (p?.review ?? 0))}` : ''}</small>
                          <span className="qb-bar qb-bar-sm" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
                        </span>
                        <ChevronLeft aria-hidden="true" />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </details>
          ))}
        </section>
      ))}
    </div>
  )
}

function NotFound({ text }: { text: string }) {
  return (
    <div className="page qb-page">
      <p className="qb-empty" data-testid="qbank-unavailable">{text}</p>
      <Link to="/bank" className="btn">إلى بنك الأسئلة</Link>
    </div>
  )
}

// ===== الدرس =====
type Mode = 'study' | 'test' | 'mistakes'
const shuffle = <T,>(a: T[]) => {
  const x = [...a]
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[x[i], x[j]] = [x[j], x[i]]
  }
  return x
}
function LessonView({ tree, b, s, mode }: { tree: Tree; b: string; s: string; mode: Mode }) {
  const meta = tree.lessons.find((l) => l.b === b && l.s === s)
  const [data, setData] = useState<{ lesson: BankLesson; questions: BankQ[] } | null | 'none'>(null)
  const [prog, setProgRaw] = useState<Record<string, QProg> | null>(null)
  const setProg = (f: (p: Record<string, QProg>) => Record<string, QProg>) => setProgRaw((x) => f(x ?? {}))
  const [filter, setFilter] = useState<'all' | 'new' | 'review' | 'marked'>('all')
  const [size, setSize] = useState(10)
  const [testSet, setTestSet] = useState<BankQ[] | null>(null)
  useEffect(() => {
    loadLesson(b, s).then(setData, () => setData('none'))
    loadProgress(b, s).then(setProgRaw, () => setProgRaw({}))
  }, [b, s])
  const focusId = new URLSearchParams(location.hash.split('?')[1] ?? '').get('q')
  const list = useMemo(() => {
    if (!data || data === 'none' || !prog) return null
    const qs = data.questions.map((q) => ({ ...q, b, s }))
    if (mode === 'mistakes') return qs.filter((q) => ['wrong', 'review'].includes(prog[q.id]?.state ?? ''))
    if (mode === 'test') return null
    if (filter === 'new') return qs.filter((q) => !prog[q.id] || prog[q.id].state === 'new')
    if (filter === 'review') return qs.filter((q) => ['wrong', 'review'].includes(prog[q.id]?.state ?? ''))
    if (filter === 'marked') return qs.filter((q) => prog[q.id]?.marked)
    return qs
    // التقدم يتغير أثناء الدراسة: القائمة تُبنى مرة لكل تصفية فلا يقفز السؤال الحالي
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, !!prog, filter, mode, b, s])
  if (data === 'none' || (!meta && data !== null)) return <NotFound text="هذا الدرس غير متاح لك، أو لا أسئلة فيه." />
  const lesson = meta ?? data?.lesson
  const p = tree.progress[lessonKey(b, s)]
  const wrongN = (p?.wrong ?? 0) + (p?.review ?? 0)
  const start = (() => {
    if (!list || !prog) return 0
    if (focusId) return Math.max(0, list.findIndex((q) => q.id === focusId))
    const last = load<{ b: string; s: string; i: number }>(uidKey('qbank-last'))
    if (mode === 'study' && filter === 'all' && last?.b === b && last.s === s && last.i < list.length) return last.i
    const i = list.findIndex((q) => !prog[q.id] || prog[q.id].state === 'new')
    return i < 0 ? 0 : i
  })()
  return (
    <div className="page qb-page" data-testid="qbank-lesson">
      <nav className="crumbs" aria-label="المسار">
        <Link to="/bank">بنك الأسئلة</Link><span aria-hidden="true">/</span>
        {lesson && <><Link to={`/bank/s/${enc(lesson.subject)}`}>{lesson.subject}</Link><span aria-hidden="true">/</span><span>{lesson.unit}</span></>}
      </nav>
      <header className="page-head qb-lesson-head">
        <div>
          <h1>{lesson?.lesson ?? '…'}</h1>
          {lesson && <p className="page-sub">{lesson.book}{lesson.from ? ` · الصفحات ${num(lesson.from)}–${num(lesson.to ?? lesson.from)}` : ''} · {questionsCount(lesson.n ?? 0)}</p>}
        </div>
      </header>
      <div className="seg qb-modes" role="tablist" aria-label="طريقة الدراسة">
        <Link to={lessonPathOf({ b, s })} role="tab" aria-selected={mode === 'study'} className="seg-btn" data-testid="qbank-mode-study"><BookOpenCheck aria-hidden="true" /> دراسة الدرس</Link>
        <Link to={lessonPathOf({ b, s }, 'test')} role="tab" aria-selected={mode === 'test'} className="seg-btn" data-testid="qbank-mode-test"><Timer aria-hidden="true" /> اختبر نفسك</Link>
        <Link to={lessonPathOf({ b, s }, 'mistakes')} role="tab" aria-selected={mode === 'mistakes'} className="seg-btn" data-testid="qbank-mode-mistakes"><RotateCcw aria-hidden="true" /> أخطائي{wrongN ? ` (${num(wrongN)})` : ''}</Link>
      </div>
      {!data || !prog ? (
        <p className="page-loading" role="status">جارٍ تحميل الأسئلة…</p>
      ) : mode === 'test' ? (
        testSet ? (
          <Runner key={testSet.map((q) => q.id).join()} questions={testSet} prog={prog} setProg={setProg} mode="test" lessonOf={() => lesson} onRestart={() => setTestSet(null)} />
        ) : (
          <section className="qb-card qb-setup" data-testid="qbank-test-setup">
            <h2>اختبر نفسك في هذا الدرس</h2>
            <p>تظهر الأسئلة بترتيب عشوائي وإجاباتها مخفية. أجب أولاً (اختر أو اكتب)، ثم اكشف الإجابة النموذجية وقيّم إجابتك بصدق. تُحسب النتيجة في النهاية.</p>
            <label className="field-label">عدد الأسئلة
              <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
                {[5, 10, 20].filter((n) => n < data.questions.length).map((n) => <option key={n} value={n}>{num(n)}</option>)}
                <option value={data.questions.length}>كل الأسئلة ({num(data.questions.length)})</option>
              </select>
            </label>
            <button className="btn btn-primary" data-testid="qbank-test-start" onClick={() => setTestSet(shuffle(data.questions.map((q) => ({ ...q, b, s }))).slice(0, size))}>ابدأ الاختبار</button>
          </section>
        )
      ) : (
        <>
          {mode === 'study' && (
            <label className="qb-filter">
              <span>اعرض:</span>
              <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} data-testid="qbank-filter">
                <option value="all">كل أسئلة الدرس</option>
                <option value="new">ما لم أدرسه بعد</option>
                <option value="review">ما أحتاج مراجعته</option>
                <option value="marked">ما وضعت عليه علامة</option>
              </select>
            </label>
          )}
          {list && list.length ? (
            <Runner key={`${mode}-${filter}`} questions={list} prog={prog} setProg={setProg} mode={mode === 'mistakes' ? 'review' : 'study'} start={start} lessonOf={() => lesson} remember={mode === 'study' && filter === 'all' ? { b, s } : undefined} />
          ) : (
            <p className="qb-empty" data-testid="qbank-empty">{mode === 'mistakes' ? 'لا أخطاء مسجلة في هذا الدرس. أحسنت!' : 'لا أسئلة في هذا التصنيف الآن.'}</p>
          )}
        </>
      )}
    </div>
  )
}

// ===== المراجعة =====
function ReviewView({ tree, mode, subject }: { tree: Tree; mode: 'mistakes' | 'quick' | 'marked'; subject?: string }) {
  const [data, setData] = useState<{ questions: BankQ[]; lessons: Record<string, BankLesson> } | null | 'none'>(null)
  const [prog, setProg] = useState<Record<string, QProg>>({})
  const [round, setRound] = useState(0)
  useEffect(() => {
    setData(null)
    loadReview(mode, subject, mode === 'quick' ? 10 : 40).then(setData, () => setData('none'))
    loadProgress().then(setProg, () => {})
  }, [mode, subject, round])
  const title = mode === 'mistakes' ? 'مراجعة الأخطاء' : mode === 'quick' ? 'مراجعة سريعة' : 'الأسئلة المهمة'
  const subjects = SUBJECT_ORDER.filter((s) => tree.lessons.some((l) => l.subject === s))
  return (
    <div className="page qb-page" data-testid={`qbank-review-${mode}`}>
      <nav className="crumbs" aria-label="المسار"><Link to="/bank">بنك الأسئلة</Link><span aria-hidden="true">/</span><span>{title}</span></nav>
      <header className="page-head">
        <div>
          <h1>{title}{subject ? ` · ${subject}` : ''}</h1>
          <p className="page-sub">{mode === 'mistakes' ? 'الأسئلة التي أخطأت فيها أو صنفتها «أحتاج إلى مراجعة». أجب عنها صحيحاً لتخرج من هذه القائمة.' : mode === 'quick' ? 'عشرة أسئلة: ما حان موعد مراجعته أولاً، ثم أسئلة من دروس بدأتها.' : 'الأسئلة التي وضعت عليها علامة «مهم».'}</p>
        </div>
      </header>
      <label className="qb-filter">
        <span>المادة:</span>
        <select value={subject ?? ''} onChange={(e) => go(`/bank/r/${mode}${e.target.value ? `/${enc(e.target.value)}` : ''}`)}>
          <option value="">كل المواد</option>
          {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      {data === 'none' ? (
        <p className="qb-empty">تعذّر التحميل. تأكد من الاتصال.</p>
      ) : !data ? (
        <p className="page-loading" role="status">جارٍ التحميل…</p>
      ) : !data.questions.length ? (
        <p className="qb-empty" data-testid="qbank-empty">{mode === 'mistakes' ? 'لا أخطاء مسجلة الآن. ادرس درساً وقيّم إجاباتك، وما تخطئ فيه يظهر هنا.' : mode === 'marked' ? 'لم تضع علامة على أي سؤال بعد. اضغط النجمة على أي سؤال مهم.' : 'لا أسئلة للمراجعة الآن.'}</p>
      ) : (
        <Runner key={round} questions={data.questions} prog={prog} setProg={setProg} mode={mode === 'quick' ? 'study' : 'review'} lessonOf={(q) => data.lessons[lessonKey(q.b!, q.s!)]} onRestart={() => setRound((r) => r + 1)} showLesson />
      )}
    </div>
  )
}

// ===== بطاقة السؤال وتسلسل الأسئلة =====
type Result = 'right' | 'wrong' | 'review'
function Runner({ questions, prog, setProg, mode, start = 0, lessonOf, remember, onRestart, showLesson }: {
  questions: BankQ[]
  prog: Record<string, QProg>
  setProg: (f: (p: Record<string, QProg>) => Record<string, QProg>) => void
  mode: 'study' | 'test' | 'review'
  start?: number
  lessonOf: (q: BankQ) => BankLesson | undefined
  remember?: { b: string; s: string }
  onRestart?: () => void
  showLesson?: boolean
}) {
  const [i, setI] = useState(Math.min(start, questions.length - 1))
  const [shown, setShown] = useState<Record<string, boolean>>({})
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [graded, setGraded] = useState<Record<string, Result>>({})
  const [finished, setFinished] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  const q = questions[i]
  useEffect(() => {
    if (remember) save(uidKey('qbank-last'), { ...remember, i })
  }, [i, remember])
  useEffect(() => {
    top.current?.scrollIntoView({ block: 'nearest' })
  }, [i])
  if (finished || !q) return <Summary graded={graded} total={questions.length} mode={mode} onRestart={onRestart} onAgain={() => (setFinished(false), setI(0))} />
  const p = prog[q.id]
  const revealed = !!shown[q.id]
  const choice = picked[q.id]
  const lesson = lessonOf(q)
  const grade = async (result: Result) => {
    setGraded((g) => ({ ...g, [q.id]: result }))
    const r = await record({ id: q.id, b: q.b!, s: q.s! }, p, { result })
    setProg((x) => ({ ...x, [q.id]: r }))
  }
  const mark = async () => {
    const r = await record({ id: q.id, b: q.b!, s: q.s! }, p, { marked: !p?.marked })
    setProg((x) => ({ ...x, [q.id]: r }))
  }
  const pick = (o: string) => {
    if (revealed) return
    setPicked((x) => ({ ...x, [q.id]: o }))
    setShown((x) => ({ ...x, [q.id]: true }))
    void grade(o === q.answer ? 'right' : 'wrong')
  }
  const next = () => (i + 1 < questions.length ? setI(i + 1) : setFinished(true))
  const closed = !!q.options?.length
  // اختبار النفس: لا تُكشف الإجابة قبل محاولة (اختيار، أو كتابة، أو «لا أعرف»)
  const tried = !!typed[q.id]?.trim()
  return (
    <div className="qb-runner" ref={top}>
      <div className="qb-progress" aria-hidden="true"><span style={{ width: `${((i + 1) / questions.length) * 100}%` }} /></div>
      <article className="qb-card" data-testid="qbank-card" data-qid={q.id} aria-labelledby={`qq-${q.id}`}>
        <header className="qb-card-head">
          <span className="qb-type">{TYPE_LABEL[q.type] ?? 'سؤال'}</span>
          {q.level && <span className="qb-level" data-level={q.level}>{q.level === 'easy' ? 'سهل' : q.level === 'medium' ? 'متوسط' : 'صعب'}</span>}
          {q.mine && <span className="qb-level">خاص بك</span>}
          <span className="qb-count">سؤال {num(i + 1)} من {num(questions.length)}</span>
          <button className="qb-star" aria-pressed={!!p?.marked} onClick={() => void mark()} title={p?.marked ? 'إزالة علامة «مهم»' : 'ضع علامة «مهم» لتراجعه لاحقاً'} data-testid="qbank-mark">
            <Star aria-hidden="true" /><span className="sr-only">سؤال مهم</span>
          </button>
        </header>
        {showLesson && lesson && <p className="qb-from">{lesson.subject} · {lesson.lesson}</p>}
        <div className="qb-q" id={`qq-${q.id}`}><RichText text={q.q} /></div>
        {p && p.state !== 'new' && !revealed && <p className="qb-prev">آخر تقييم: {p.state === 'right' ? 'أجبت صحيحاً' : p.state === 'wrong' ? 'أخطأت' : 'يحتاج مراجعة'}</p>}

        {closed ? (
          <ul className="qb-options" role="list">
            {q.options!.map((o) => {
              const state = revealed ? (o === q.answer ? 'right' : o === choice ? 'wrong' : undefined) : undefined
              return (
                <li key={o}>
                  <button className="qb-option" data-state={state} disabled={revealed} onClick={() => pick(o)} data-testid="qbank-option">
                    <RichText text={o} />
                    {state === 'right' && <Check aria-label="الإجابة الصحيحة" />}
                    {state === 'wrong' && <X aria-label="اختيارك" />}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          !revealed && (
            <label className="qb-write">
              <span className="sr-only">إجابتك</span>
              <textarea rows={mode === 'test' ? 4 : 3} value={typed[q.id] ?? ''} onChange={(e) => setTyped((x) => ({ ...x, [q.id]: e.target.value }))} placeholder={mode === 'test' ? 'اكتب إجابتك هنا أولاً، ثم اكشف الإجابة النموذجية وقارن.' : 'فكّر في الإجابة أو اكتبها هنا (اختياري)، ثم اكشف الإجابة.'} data-testid="qbank-write" />
            </label>
          )
        )}

        {!revealed ? (
          <div className="qb-buttons">
            {closed ? (
              mode !== 'test' && <button className="btn" onClick={() => setShown((x) => ({ ...x, [q.id]: true }))} data-testid="qbank-reveal"><Eye aria-hidden="true" /> إظهار الإجابة</button>
            ) : (
              <>
                <button className="btn btn-primary" disabled={mode === 'test' && !tried} onClick={() => setShown((x) => ({ ...x, [q.id]: true }))} data-testid="qbank-reveal"><Eye aria-hidden="true" /> {mode === 'test' ? 'تحقق من إجابتي' : 'إظهار الإجابة'}</button>
                {mode === 'test' && <button className="btn" onClick={() => (setShown((x) => ({ ...x, [q.id]: true })), void grade('wrong'))} data-testid="qbank-dontknow">لا أعرف</button>}
              </>
            )}
          </div>
        ) : (
          <section className="qb-answer" aria-label="الإجابة النموذجية" data-testid="qbank-answer">
            {typed[q.id]?.trim() && <div className="qb-mine"><h3>إجابتك</h3><p>{typed[q.id]}</p></div>}
            <h3>الإجابة النموذجية</h3>
            <div className="qb-answer-text"><RichText text={q.answer} /></div>
            {q.why && <div className="qb-why"><strong>التوضيح: </strong><RichText text={q.why} /></div>}
            {q.unsure && <p className="qb-unsure" data-testid="qbank-unsure">لم يُحسم التحقق من هذا السؤال في التدقيق العلمي بعد. راجع الصفحة في الكتاب قبل أن تعتمد الإجابة.</p>}
            <p className="qb-src">
              المصدر: {lesson ? `${lesson.book}، ${lesson.lesson}` : 'الكتاب المدرسي'}{q.page ? `، صفحة ${num(q.page)} في الكتاب (PDF)` : lesson?.from ? `، الصفحات ${num(lesson.from)}–${num(lesson.to ?? lesson.from)}` : ''}
              {q.origin === 'admin' ? ' · أضافه المسؤول' : ' · من إعداد رفيق ولم يراجعه معلم. الكتاب هو المرجع عند أي اختلاف.'}
            </p>
          </section>
        )}

        {revealed && (
          <div className="qb-grade" role="group" aria-label="قيّم إجابتك">
            {closed && choice ? (
              <p className={`qb-verdict ${choice === q.answer ? 'is-right' : 'is-wrong'}`} role="status">{choice === q.answer ? 'إجابة صحيحة' : 'إجابة خاطئة، وسُجّل السؤال للمراجعة'}</p>
            ) : graded[q.id] ? (
              <p className="qb-verdict" role="status">سُجّل: {graded[q.id] === 'right' ? 'أعرف الإجابة' : graded[q.id] === 'wrong' ? 'أخطأت' : 'أحتاج إلى مراجعة'}</p>
            ) : mode === 'test' ? (
              <>
                <button className="btn qb-g-right" onClick={() => void grade('right')} data-testid="qbank-right"><Check aria-hidden="true" /> إجابتي صحيحة</button>
                <button className="btn qb-g-review" onClick={() => void grade('review')} data-testid="qbank-review">صحيحة جزئياً</button>
                <button className="btn qb-g-wrong" onClick={() => void grade('wrong')} data-testid="qbank-wrong"><X aria-hidden="true" /> إجابتي خاطئة</button>
              </>
            ) : (
              <>
                <button className="btn qb-g-right" onClick={() => void grade('right')} data-testid="qbank-right"><Check aria-hidden="true" /> أعرف الإجابة</button>
                <button className="btn qb-g-review" onClick={() => void grade('review')} data-testid="qbank-review"><RotateCcw aria-hidden="true" /> أحتاج إلى مراجعة</button>
              </>
            )}
          </div>
        )}

        <footer className="qb-nav">
          <button className="btn btn-sm" disabled={i === 0} onClick={() => setI(i - 1)} data-testid="qbank-prev"><ArrowRight aria-hidden="true" /> السابق</button>
          <button className={`btn ${revealed ? 'btn-primary' : 'btn-sm'}`} onClick={next} data-testid="qbank-next">{i + 1 < questions.length ? 'السؤال التالي' : 'إنهاء'} <ArrowLeft aria-hidden="true" /></button>
        </footer>
      </article>
    </div>
  )
}

function Summary({ graded, total, mode, onRestart, onAgain }: { graded: Record<string, Result>; total: number; mode: string; onRestart?: () => void; onAgain: () => void }) {
  const v = Object.values(graded)
  const right = v.filter((x) => x === 'right').length
  const wrong = v.filter((x) => x === 'wrong').length
  const review = v.filter((x) => x === 'review').length
  return (
    <section className="qb-card qb-summary" data-testid="qbank-summary" aria-live="polite">
      <h2>{mode === 'test' ? 'نتيجة الاختبار' : 'انتهت الأسئلة'}</h2>
      {mode === 'test' && <p className="qb-score"><b>{num(right)}</b> من {num(total)}</p>}
      <ul className="qb-sum-list">
        <li><Check aria-hidden="true" /> صحيحة: {num(right)}</li>
        <li><X aria-hidden="true" /> خاطئة: {num(wrong)}</li>
        <li><RotateCcw aria-hidden="true" /> تحتاج مراجعة: {num(review)}</li>
        <li><ListChecks aria-hidden="true" /> بلا تقييم: {num(total - v.length)}</li>
      </ul>
      <p className="qb-muted">الأسئلة الخاطئة والتي تحتاج مراجعة تجدها في «مراجعة الأخطاء».</p>
      <div className="qb-buttons">
        {onRestart ? <button className="btn btn-primary" onClick={onRestart}>{mode === 'test' ? 'اختبار جديد' : 'مجموعة جديدة'}</button> : <button className="btn btn-primary" onClick={onAgain}>من البداية</button>}
        {wrong + review > 0 && <Link to="/bank/r/mistakes" className="btn">مراجعة الأخطاء</Link>}
        <Link to="/bank" className="btn">بنك الأسئلة</Link>
      </div>
    </section>
  )
}

// ===== بنك الأسئلة الكامل (استعراض) =====
const PAGE = 15
function BrowseView({ tree, subject, b, s }: { tree: Tree; subject?: string; b?: string; s?: string }) {
  const subjects = SUBJECT_ORDER.filter((x) => tree.lessons.some((l) => l.subject === x))
  const subj = subject && subjects.includes(subject) ? subject : subjects[0]
  const lessons = tree.lessons.filter((l) => l.subject === subj)
  const lesson = b && s ? lessons.find((l) => l.b === b && l.s === s) : undefined
  const [data, setData] = useState<BankQ[] | null>(null)
  const [page, setPage] = useState(0)
  const [q, setQ] = useState('')
  useEffect(() => {
    setData(null)
    setPage(0)
    if (lesson) loadLesson(lesson.b, lesson.s).then((r) => setData(r.questions), () => setData([]))
  }, [lesson?.b, lesson?.s]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = data ? (q.trim() ? data.filter((x) => normalize(x.q).includes(normalize(q.trim()))) : data) : null
  return (
    <div className="page qb-page" data-testid="qbank-browse">
      <nav className="crumbs" aria-label="المسار"><Link to="/bank">بنك الأسئلة</Link><span aria-hidden="true">/</span><span>بنك الأسئلة الكامل</span></nav>
      <header className="page-head"><div><h1>بنك الأسئلة الكامل</h1><p className="page-sub">اختر المادة ثم الدرس لاستعراض أسئلته. الإجابة مخفية حتى تفتحها.</p></div></header>
      <div className="qb-browse-pick">
        <label className="field-label">المادة
          <select value={subj} onChange={(e) => go(`/bank/all/${enc(e.target.value)}`)} data-testid="qbank-browse-subject">
            {subjects.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
        <label className="field-label">الدرس
          <select value={lesson ? lessonKey(lesson.b, lesson.s) : ''} onChange={(e) => { const [bb, ss] = e.target.value.split('|'); go(bb ? `/bank/all/${enc(subj)}/${enc(bb)}/${enc(ss)}` : `/bank/all/${enc(subj)}`) }} data-testid="qbank-browse-lesson">
            <option value="">اختر درساً</option>
            {[...groupUnits(lessons)].map(([book, units]) => [...units].map(([unit, ls]) => (
              <optgroup key={`${book}${unit}`} label={`${book} · ${unit}`}>
                {ls.map((l) => <option key={l.s} value={lessonKey(l.b, l.s)}>{l.lesson} ({num(l.n ?? 0)})</option>)}
              </optgroup>
            )))}
          </select>
        </label>
      </div>
      {!lesson ? (
        <p className="qb-muted">{num(lessons.length)} درساً في {subj}، و{questionsCount(totals(tree, subj).n)}.</p>
      ) : !shown ? (
        <p className="page-loading" role="status">جارٍ التحميل…</p>
      ) : (
        <>
          <div className="qb-browse-bar">
            <label className="studio-search"><Search aria-hidden="true" /><input type="search" value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} placeholder="ابحث في أسئلة هذا الدرس" aria-label="ابحث في أسئلة الدرس" /></label>
            <Link to={lessonPathOf(lesson)} className="btn btn-primary">ادرس هذا الدرس</Link>
          </div>
          <ol className="qb-browse" start={page * PAGE + 1}>
            {shown.slice(page * PAGE, page * PAGE + PAGE).map((x) => (
              <li key={x.id} data-testid="qbank-browse-item">
                <details>
                  <summary><span className="qb-type">{TYPE_LABEL[x.type]}</span> <RichText text={x.q} /></summary>
                  {x.options?.length ? <ul className="qb-opt-list">{x.options.map((o) => <li key={o} data-right={o === x.answer || undefined}>{o}</li>)}</ul> : null}
                  <div className="qb-answer"><h3>الإجابة</h3><RichText text={x.answer} />{x.why && <div className="qb-why"><strong>التوضيح: </strong><RichText text={x.why} /></div>}{x.page && <p className="qb-src">صفحة {num(x.page)} في الكتاب (PDF)</p>}</div>
                </details>
              </li>
            ))}
          </ol>
          {shown.length > PAGE && (
            <nav className="qb-nav" aria-label="صفحات الأسئلة">
              <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}><ArrowRight aria-hidden="true" /> السابق</button>
              <span>{num(page + 1)} / {num(Math.ceil(shown.length / PAGE))}</span>
              <button className="btn btn-sm" disabled={(page + 1) * PAGE >= shown.length} onClick={() => setPage(page + 1)}>التالي <ArrowLeft aria-hidden="true" /></button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
