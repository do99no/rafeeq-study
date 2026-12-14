import { lazy, Suspense, useEffect, useState } from 'react'
import { AppShell } from './components/AppShell'
import { Toast } from './components/Toast'
import { Home } from './pages/Home'
import { usePath } from './router'
import { docsReady, resumePending } from './services/books/process'
import { toast } from './store/toast'
import { num } from './lib/format'
import { getState, useStore } from './store/store'
import { openPage, useViewer } from './store/viewer'
import { initAccounts, useAccount } from './services/server/account'
import { beginStudent } from './services/server/session'
import { logEvent, setStudying, setTask } from './services/server/tracker'
import { ForceChange, Login, Setup } from './pages/Login'
import { ImportLocal } from './components/ImportLocal'
import { UpdateBanner } from './components/UpdateBanner'
import { ReadAloudBar } from './components/ReadAloudBar'
import { SelectionSpeak } from './components/SelectionSpeak'
import { needsPlacement, refreshPlacement } from './services/study/placement'
import { go } from './router'
import { AskOrb, FocusPill } from './components/AskOrb'
import { parseNotebook } from './lib/routes'
import { useFlags } from './services/study/qbank'
import { getAccount } from './services/server/account'
import { startPresence, stopPresence } from './services/server/presence'

const hasSession = () => !!getAccount().session
const Notebooks = lazy(() => import('./pages/Notebooks'))
const Workspace = lazy(() => import('./pages/Workspace'))
const Library = lazy(() => import('./pages/Library'))
const Review = lazy(() => import('./pages/Review'))
const Settings = lazy(() => import('./pages/Settings'))
const Progress = lazy(() => import('./pages/Progress'))
const Exams = lazy(() => import('./pages/Exams'))
const Plan = lazy(() => import('./pages/Plan'))
const Subject = lazy(() => import('./pages/Subject'))
const Placement = lazy(() => import('./pages/Placement'))
const PageViewer = lazy(() => import('./components/PageViewer'))
const AdminApp = lazy(() => import('./pages/Admin'))
const Extra = lazy(() => import('./pages/Extra'))
const Guide = lazy(() => import('./pages/Guide'))
const Bank = lazy(() => import('./pages/Bank'))
const BankHome = lazy(() => import('./pages/Bank').then((m) => ({ default: m.BankHome })))

const TITLES: Record<string, string> = { '/notebooks': 'المواد والدفاتر', '/library': 'الكتب', '/review': 'المراجعة', '/progress': 'التقدم', '/exams': 'الامتحانات والتدريب', '/settings': 'الإعدادات', '/placement': 'تحديد المستوى', '/plan': 'خطة الدراسة', '/extra': 'المحتوى الإضافي', '/guide': 'دليل الاستخدام', '/bank': 'بنك الأسئلة' }

function useDisplaySettings() {
  const { theme, textSize } = useStore((s) => s.data.settings)
  useEffect(() => {
    const root = document.documentElement
    root.dataset.text = textSize
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'auto' && mq.matches)
      root.dataset.theme = dark ? 'dark' : 'light'
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#1a1626' : '#f7f3ec')
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme, textSize])
}

function StudentApp() {
  useDisplaySettings()
  const path = usePath()
  const profileId = useStore((s) => s.activeId)
  const at = parseNotebook(path)
  const notebookId = at?.id
  const inLessonSpace = at?.section === 'lesson'
  const notebookTitle = useStore((s) => s.data.notebooks.find((n) => n.id === notebookId)?.title)

  const viewer = useViewer()
  // طرق الدراسة القديمة مخفية ما لم يُظهرها المسؤول (إعداد قابل للعكس)؛ الدراسة بالأسئلة والأجوبة
  const flags = useFlags()
  const legacyPath = /^\/(notebooks|review|library|plan|progress)(\/|$)/.test(path)
  const blocked = (!flags.legacy && legacyPath) || (!flags.exams && /^\/exams(\/|$)/.test(path)) || (!flags.extra && /^\/extra(\/|$)/.test(path))
  useEffect(() => {
    if (blocked) location.replace('#/bank')
  }, [blocked])
  useEffect(() => {
    if (flags.legacy && hasSession()) void import('./services/books/curriculum').then((c) => c.setupCurriculum())
  }, [flags.legacy])

  // فهارس الدروس المحدّثة للكتب المنزّلة، دون إعادة تنزيلها
  useEffect(() => {
    void docsReady
      .then(() => import('./services/books/library'))
      .then((l) => l.syncLibrary())
      .then((n) => n && toast(`حُدّثت فهارس الدروس في ${num(n)} من كتبك.`))
      .catch(() => {})
  }, [profileId])

  // تحديد المستوى: عند الدخول، إن كانت الرحلة جاهزة ولم تكتمل، يبدأ بها الطالب (مرة في كل جلسة)
  const uidNow = useAccount().session?.user
  useEffect(() => {
    // حساب العرض لا يُحوَّل تلقائياً إلى تحديد المستوى (يفتحه بنفسه إن أراد)
    if (uidNow?.role !== 'student' || uidNow.demo) return
    void refreshPlacement().then((o) => {
      const k = 'rafeeq-placement-shown:' + uidNow.id
      if (!needsPlacement(o)) return
      try {
        if (sessionStorage.getItem(k)) return
        sessionStorage.setItem(k, '1')
      } catch {
        /* بلا تخزين: يظهر كل مرة */
      }
      if (!location.hash.startsWith('#/notebooks/')) go('/placement')
    })
  }, [uidNow?.id, uidNow?.role])

  // يكمل معالجة ما انقطع بإغلاق النافذة
  useEffect(() => {
    void resumePending(getState().data.books.map((b) => b.id), profileId)
  }, [profileId])

  // وقت الدراسة: داخل دفتر أو القارئ أو المراجعة فقط
  const student = useAccount().session?.user.role === 'student'
  const focus = useStore((s) => s.data.notebooks.find((n) => n.id === notebookId)?.focus)
  const books = useStore((s) => s.data.books)
  useEffect(() => {
    if (!student) return
    const book = books.find((b) => b.id === (viewer?.bookId ?? focus?.bookId))
    setStudying(!!notebookId || !!viewer || path.startsWith('/review') || path.startsWith('/exams') || path.startsWith('/bank/l/') || path.startsWith('/bank/r/'), book ? { subject: book.subject, bookId: book.id, book: book.title, lesson: viewer ? undefined : focus?.title } : undefined)
  }, [student, notebookId, viewer, path, focus, books])
  useEffect(() => {
    if (!student || !viewer) return
    setTask('read')
    logEvent('read_page', `ص ${viewer.page}`, { bookId: viewer.bookId, book: books.find((b) => b.id === viewer.bookId)?.title })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student, viewer?.bookId, viewer?.page])
  const title = notebookTitle ?? TITLES[path] ?? TITLES[path.split('/').slice(0, 2).join('/')]
  useEffect(() => {
    document.title = title ? `${title} | رفيق` : 'رفيق | مساعدك الدراسي'
  }, [title])
  useEffect(() => {
    // بين قوسين عمداً: scrollTo يعيد Promise في المتصفحات الحديثة
    window.scrollTo(0, 0)
  }, [path])
  useEffect(() => () => openPage(null), [path, profileId])

  const page = blocked ? null : path === '/bank' || path.startsWith('/bank/') ? (
    <Bank path={path} />
  ) : !flags.legacy && (path === '/' || path.startsWith('/?')) ? (
    <BankHome />
  ) : at ? (
    inLessonSpace ? <Workspace key={notebookId} id={at.id} /> : <Subject key={at.id} id={at.id} section={at.section} sub={at.sub} />
  ) : path === '/notebooks' ? (
    <Notebooks />
  ) : path === '/library' ? (
    <Library />
  ) : path === '/exams' || path.startsWith('/exams/') ? (
    <Exams tab={path.split('/')[2]} />
  ) : path === '/placement' ? (
    <Placement />
  ) : path === '/review' || path.startsWith('/review/') ? (
    <Review kind={path.split('/')[2]} />
  ) : path === '/plan' ? (
    <Plan />
  ) : path === '/progress' ? (
    <Progress />
  ) : path === '/extra' || path.startsWith('/extra/') ? (
    <Extra id={path.split('/')[2]} />
  ) : path === '/guide' || path.startsWith('/guide/') ? (
    <Guide section={path.split('/')[2]} />
  ) : path === '/settings' ? (
    <Settings />
  ) : (
    <Home />
  )

  return (
    <>
      <AppShell path={path} compact={inLessonSpace}>
        {/* المفتاح يعيد بناء الصفحة عند تبديل الطالب فلا تختلط حالة الطالبين */}
        <Suspense key={profileId} fallback={<div className="page-loading" role="status">جارٍ التحميل…</div>}>
          {page}
        </Suspense>
      </AppShell>
      {viewer && (
        <Suspense fallback={null}>
          <PageViewer key={`${viewer.bookId}:${viewer.page}`} target={viewer} />
        </Suspense>
      )}
      {/* مساحة المادة فيها المحادثة نفسها، والقارئ يأخذ الشاشة كلها */}
      {flags.legacy && !inLessonSpace && !viewer && path !== '/placement' && <AskOrb />}
      {!viewer && <FocusPill />}
      <Toast />
    </>
  )
}

/** البوابة: الوضع المحلي كما كان، أو الحسابات (دخول، مسؤول، طالب) */
export function App() {
  const acct = useAccount()
  const path = usePath()
  const [needImport, setNeedImport] = useState(false)
  useEffect(() => {
    void initAccounts()
  }, [])
  const user = acct.session?.user
  useEffect(() => {
    if (user?.role !== 'student') return
    void beginStudent(user).then((r) => setNeedImport(r.empty))
  }, [user?.id, user?.role])
  // نبضة الاتصال للوحة متابعة المسؤول (للطالبين فقط)
  useEffect(() => {
    if (user?.role !== 'student') return
    startPresence()
    return () => stopPresence()
  }, [user?.id, user?.role])
  if (acct.mode === 'checking' && !acct.session) return <div className="page-loading" role="status">جارٍ التحميل…</div>
  if (acct.mode === 'accounts' && !user)
    return (
      <>
        {acct.status?.setup ? <Setup onDone={() => {}} /> : <Login status={acct.status ?? { accounts: true }} onDone={() => {}} />}
        <Toast />
      </>
    )
  // حساب أنشأه المسؤول بكلمة مؤقتة: لا شيء قبل تغييرها (والخادم يفرض ذلك أيضاً)
  if (user?.mustChange)
    return (
      <>
        <ForceChange name={user.name} />
        <Toast />
      </>
    )
  if (user?.role === 'admin')
    return (
      <>
        <Suspense fallback={<div className="page-loading">جارٍ التحميل…</div>}>
          <AdminApp path={path} />
        </Suspense>
        <UpdateBanner />
        <Toast />
      </>
    )
  return (
    <>
      <StudentApp />
      <ReadAloudBar />
      <SelectionSpeak />
      <UpdateBanner />
      {needImport && <ImportLocal onClose={() => setNeedImport(false)} />}
    </>
  )
}
