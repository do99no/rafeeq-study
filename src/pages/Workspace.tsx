import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { onAction, takeAction, type LessonAction } from '../lib/lessonActions'
import { openPage } from '../store/viewer'
import { BookMarked, BookOpenText, Layers, Lightbulb, ListChecks, Network, Zap, History, MessageSquarePlus, MessagesSquare, NotebookPen, PanelRightClose, PanelRightOpen, Pencil, Trash2, WandSparkles } from 'lucide-react'
import { hasAsk, onAsk, queueAsk } from '../lib/study'
import { Dialog } from '../components/Dialog'
import { EmptyState } from '../components/EmptyState'
import { NotebookForm } from '../components/NotebookForm'
import { ChatPanel } from '../components/workspace/ChatPanel'
import { AddSourceDialog } from '../components/workspace/SourcesPanel'
import { LessonTree } from '../components/workspace/LessonTree'
import { LessonStudio, PagesToRead, packLabel, packOutput } from '../components/workspace/LessonStudio'
import type { ToolKind } from '../components/workspace/ToolDialog'
import { ago, num } from '../lib/format'
import { useAI } from '../services/ai/manager'
import { isSearchable, useDocs } from '../services/books/process'
import { buildVectors } from '../services/rag/search'
import { go, Link } from '../router'
import { subjectPath } from '../lib/routes'
import { Crumbs } from '../components/Crumbs'
import { SubjectTabs } from './Subject'
import { modesOf } from '../components/workspace/toolIcons'
import { ASK_EVENT, nav, useNav } from '../lib/navState'
import { actions, chatOf, useData } from '../store/store'
import type { StudyOutput } from '../types'
import { hasTool, MODE_TOOLS, packOf, usePacks, syncPacks, unitOf, unitTools, type LessonPack, type PackTool } from '../services/study/lessonPack'
import { LessonModes, type ModeView } from '../components/workspace/LessonModes'

/** أهم طرق الدراسة في سطر واحد فوق الدرس؛ وبقية الأدوات في «كل الأدوات» */
const SWITCH: [string, string, typeof BookOpenText][] = [
  ['explain', 'الشرح', BookOpenText],
  ['modes', 'بطريقة أخرى', Lightbulb],
  ['short', 'الملخص', Zap],
  ['mindmap', 'الخريطة', Network],
  ['cards', 'البطاقات', Layers],
  ['quiz-medium', 'اختبر نفسك', ListChecks],
  ['pages', 'الكتاب', BookMarked],
]

const OutputDialog = lazy(() => import('../components/outputs/OutputDialog'))
const ToolDialog = lazy(() => import('../components/workspace/ToolDialog'))

const wide = matchMedia('(min-width: 1180px)')
const useWide = () =>
  useSyncExternalStore(
    (l) => {
      wide.addEventListener('change', l)
      return () => wide.removeEventListener('change', l)
    },
    () => wide.matches,
  )

/** الشريط الجانبي الرئيسي ظاهر (900 بكسل فأكثر): فيه تُعرض أدوات الدرس */
const sideMq = matchMedia('(min-width: 900px)')
const useSidebar = () =>
  useSyncExternalStore(
    (l) => {
      sideMq.addEventListener('change', l)
      return () => sideMq.removeEventListener('change', l)
    },
    () => sideMq.matches,
  )

export default function Workspace({ id }: { id: string }) {
  const data = useData()
  usePacks()
  const notebook = data.notebooks.find((n) => n.id === id)
  const docs = useDocs()
  const ai = useAI()
  const isWide = useWide()
  const navRail = useNav().collapsed
  // أدوات الدرس في القائمة الجانبية الرئيسية إن كانت ظاهرة وموسّعة، وإلا هنا في مساحة المادة
  const inSidebar = useSidebar() && !navRail
  const [off, setOff] = useState<string[]>([])
  /** الهاتف: «الدرس» (أدواته ودروسه) أو «اسأل رفيق». طلب منتظر من صفحة أخرى يفتح المحادثة */
  const [tab, setTab] = useState<'lesson' | 'chat'>(() => (hasAsk(id) ? 'chat' : 'lesson'))
  /** القائمة الجانبية: أدوات الدرس المفتوح (كل طرق الشرح والتدريب، مع بحث) أو شجرة الدروس */
  const [sideTab, setSideTab] = useState<'tools' | 'lessons'>(() => (notebook?.focus ? 'tools' : 'lessons'))
  const [dialog, setDialog] = useState<'add' | 'edit' | 'history' | null>(null)
  const [outputId, setOutputId] = useState<string | null>(null)
  /** محتوى جاهز يُعرض دون حفظه في بيانات الطالب */
  const [shown, setShown] = useState<{ output: StudyOutput; prepared: string } | null>(null)
  const [tool, setTool] = useState<ToolKind | null>(null)
  /** مساحة «اشرحه بطريقة أخرى» والخرائط */
  const [modes, setModes] = useState<{ p: LessonPack; t?: ModeView } | null>(null)
  /** إخفاء عمود المصادر مؤقتاً لتوسيع مساحة الدراسة (يُتذكر) */
  const [sideOff, setSideOff] = useState(() => { try { return localStorage.getItem('rafeeq-ws-side') === 'off' } catch { return false } })
  const toggleSide = () => setSideOff((v) => { try { localStorage.setItem('rafeeq-ws-side', v ? 'on' : 'off') } catch { /* بلا تخزين */ } return !v })

  const exists = !!notebook
  /** أحدث نسخة من منفّذ الأدوات (للطلبات القادمة من الشريط الجانبي) */
  const runRef = useRef<(a: LessonAction, tries?: number) => void>(() => {})
  useEffect(() => {
    const run = () => {
      const a = takeAction(id)
      if (a) runRef.current(a)
    }
    // بعد أول رسم، ليكون المنفّذ جاهزاً
    const t = setTimeout(run, 0)
    const off = onAction(run)
    return () => (clearTimeout(t), off())
  }, [id])
  useEffect(() => onAsk(() => { if (hasAsk(id)) setTab('chat') }), [id])
  // «اسأل رفيق» من القائمة: المحادثة هنا
  useEffect(() => {
    const f = () => { setTab('chat'); setTimeout(() => document.querySelector<HTMLTextAreaElement>('.chat textarea, .ws textarea')?.focus(), 50) }
    addEventListener(ASK_EVENT, f)
    return () => removeEventListener(ASK_EVENT, f)
  }, [])
  useEffect(() => {
    if (exists) actions.touchNotebook(id)
    // محتوى الدروس الجاهز الأحدث من الخادم
    if (exists) void syncPacks()
  }, [id, exists])

  const books = (notebook?.bookIds ?? []).flatMap((b) => data.books.find((x) => x.id === b) ?? [])
  const searchable = books.filter((b) => isSearchable(docs[b.id])).map((b) => b.id)
  const searchKey = searchable.map((s) => `${s}:${docs[s].chunkCount}`).join()
  // الفهرسة الدلالية تجري في الخلفية وتكمل من حيث توقفت
  useEffect(() => {
    if (ai.service.state !== 'ok' || !searchKey) return
    const c = new AbortController()
    void (async () => {
      for (const s of searchKey.split(',')) await buildVectors(s.split(':')[0], c.signal).catch(() => {})
    })()
    return () => c.abort()
  }, [searchKey, ai.service.state])

  if (!notebook)
    return (
      <div className="page">
        <EmptyState icon={NotebookPen} title="هذا الدفتر غير موجود" text="ربما حُذف، أو أنه في دفاتر الطالب الآخر.">
          <Link to="/notebooks" className="btn btn-primary">
            العودة إلى الدفاتر
          </Link>
        </EmptyState>
      </div>
    )

  const activeIds = searchable.filter((b) => !off.includes(b))
  const output = data.outputs.find((o) => o.id === outputId)

  const addSource = () => setDialog('add')
  const openPack = (p: LessonPack, t: PackTool) => {
    // الخرائط وطرق الشرح والقوانين والأخطاء الشائعة: في مساحة واحدة ينتقل الطالب فيها بين الطرق
    if ((MODE_TOOLS as PackTool[]).includes(t) || t === 'mindmap') return setModes({ p, t: t as ModeView })
    const { output, keep } = packOutput(notebook, p, t)
    if (keep || data.outputs.some((o) => o.id === output.id)) {
      if (keep) actions.addOutput(output)
      setOutputId(output.id)
    } else setShown({ output, prepared: packLabel(p) })
  }
  const sources = (
    <LessonTree
      notebook={notebook}
      books={books}
      off={off}
      onOff={setOff}
      onAdd={addSource}
      onPick={(f) => {
        actions.openLesson(notebook.id, f)
        setSideTab('tools')
      }}
    />
  )
  const runAction = (a: LessonAction, tries = 0): void => {
    const f = notebook.focus
    if (a.t === 'teach') {
      queueAsk(notebook.id, { text: 'ادرس معي هذا الدرس خطوة بخطوة', task: 'teach' })
      setTab('chat')
      return
    }
    if (a.t === 'chat') {
      setTab('chat')
      setTimeout(() => document.querySelector<HTMLTextAreaElement>('.ws textarea')?.focus(), 80)
      return
    }
    if (a.t === 'section') return go(subjectPath(notebook.id, a.section))
    const p = f ? packOf(f.bookId, f.sectionId) : undefined
    if (!f || !p) {
      if (tries < 20) setTimeout(() => runRef.current(a, tries + 1), 500)
      return
    }
    if (a.t === 'pack') return openPack(p, a.tool)
    if (a.t === 'pages') return openPage({ bookId: p.bookId, page: p.from })
    const unit = f.sectionId ? unitOf(docs[f.bookId]?.sections ?? [], f.sectionId) : null
    const ut = unit ? unitTools(f.bookId, unit) : null
    if (!unit || !ut) return
    const [data, title] = a.which === 'summary' ? [ut.summary, 'ملخص الوحدة'] : a.which === 'final' ? [ut.final, 'مراجعة الوحدة قبل الامتحان'] : [ut.map, 'خريطة الوحدة']
    setShown({ output: { id: `unit-${f.bookId}-${unit.title}-${a.which}`, notebookId: notebook.id, title: `${title}: ${unit.title}`, createdAt: Date.now(), data }, prepared: `من المحتوى الجاهز لـ${num(ut.ready)} من ${num(ut.total)} درساً في الوحدة، وكل جملة بمصدرها.` })
  }
  runRef.current = runAction
  const focusPack = notebook.focus ? packOf(notebook.focus.bookId, notebook.focus.sectionId) : undefined
  const tools = (
    <LessonStudio
      notebook={notebook}
      focus={notebook.focus}
      activeIds={activeIds}
      onTool={setTool}
      onOpen={(o) => setOutputId(o.id)}
      onRun={(a) => runAction(a)}
    />
  )

  return (
    <div className="ws" data-hue={notebook.hue} data-side={isWide && sideOff ? 'off' : undefined}>
      <header className="ws-head">
        <div className="ws-title">
          <span className="spine" aria-hidden="true" />
          <div>
            <Crumbs items={[{ label: 'المواد', to: '/notebooks' }, { label: notebook.title, to: subjectPath(notebook.id) }, { label: notebook.focus?.title ?? 'الدرس' }]} />
            <h1>{notebook.title}</h1>
          </div>
        </div>
        <div className="ws-head-actions">
          {isWide && (
            <button className="btn btn-sm ws-side-toggle" onClick={toggleSide} aria-pressed={!sideOff} title={sideOff ? 'إظهار قائمة الدروس' : 'إخفاء قائمة الدروس لتوسيع المحادثة'}>
              {sideOff ? <PanelRightOpen aria-hidden="true" /> : <PanelRightClose aria-hidden="true" />} {sideOff ? 'إظهار الدروس' : 'إخفاء الدروس'}
            </button>
          )}
          <button className="icon-btn" onClick={() => setDialog('edit')} aria-label="تعديل الدفتر" title="تعديل الدفتر">
            <Pencil />
          </button>
          <button className="icon-btn" disabled={!data.messages[chatOf(notebook)]?.length} onClick={() => actions.newChat(id)} aria-label="محادثة جديدة" title="محادثة جديدة">
            <MessageSquarePlus />
          </button>
          <button className="icon-btn" disabled={!notebook.chats?.length} onClick={() => setDialog('history')} aria-label="المحادثات السابقة" title="المحادثات السابقة">
            <History />
          </button>
        </div>
        {inSidebar && <SubjectTabs nb={notebook} section="lesson" />}
        {inSidebar && focusPack && (
          <div className="lesson-switch" role="toolbar" aria-label="انتقل داخل الدرس">
            <button className="ls-btn" onClick={() => runAction({ t: 'chat' })}><MessagesSquare aria-hidden="true" /> المدرس</button>
            {SWITCH.filter(([t]) => t === 'pages' || (t === 'modes' ? modesOf(focusPack).length > 0 : hasTool(focusPack, t as PackTool))).map(([t, label, Icon]) => (
              <button key={t} className="ls-btn" onClick={() => runAction(t === 'pages' ? { t: 'pages' } : t === 'modes' ? { t: 'pack', tool: modesOf(focusPack)[0] ?? 'simple' } : { t: 'pack', tool: t as PackTool })}>
                <Icon aria-hidden="true" /> {label}
              </button>
            ))}
            <button className="ls-btn ls-all" onClick={() => { nav.setOpen('lesson-ws', true); setTimeout(() => document.querySelector<HTMLInputElement>('.sidebar .side-tools .studio-search input')?.focus(), 60) }}>
              <WandSparkles aria-hidden="true" /> كل الأدوات
            </button>
          </div>
        )}
        {focusPack && focusPack.unseen.length > 0 && <PagesToRead p={focusPack} compact />}
      </header>

      {!isWide && (
        <div className="ws-tabs segmented" role="tablist" aria-label="أقسام الدفتر">
          {!inSidebar && (
            <button role="tab" aria-selected={tab === 'lesson' && sideTab === 'tools'} onClick={() => (setTab('lesson'), setSideTab('tools'))}>
              <WandSparkles aria-hidden="true" /> أدوات الدرس
            </button>
          )}
          <button role="tab" aria-selected={tab === 'lesson' && (inSidebar || sideTab === 'lessons')} onClick={() => (setTab('lesson'), setSideTab('lessons'))}>
            <BookMarked aria-hidden="true" /> الدروس
          </button>
          <button role="tab" aria-selected={tab === 'chat'} onClick={() => setTab('chat')}>
            <MessagesSquare aria-hidden="true" /> اسأل رفيق
          </button>
        </div>
      )}
      {((isWide && !sideOff) || (!isWide && tab === 'lesson')) && (
        <aside className="ws-side ws-menu" aria-label="الدرس وأدواته">
          {!inSidebar && isWide && <div className="side-tabs segmented" role="tablist" aria-label="القائمة">
            <button role="tab" aria-selected={sideTab === 'tools'} onClick={() => setSideTab('tools')}>
              <WandSparkles aria-hidden="true" /> أدوات الدرس
            </button>
            <button role="tab" aria-selected={sideTab === 'lessons'} onClick={() => setSideTab('lessons')}>
              <BookMarked aria-hidden="true" /> الدروس <span className="count">{num(books.length)}</span>
            </button>
          </div>}
          {inSidebar && <h2 className="ws-menu-h">الدروس <span className="count">{num(books.length)}</span></h2>}
          {sideTab === 'tools' && !inSidebar ? tools : sources}
        </aside>
      )}
      {(isWide || tab === 'chat') && <ChatPanel key={chatOf(notebook)} notebook={notebook} books={books} activeIds={activeIds} onAddSource={addSource} onOpenOutput={(o) => setOutputId(o.id)} onTools={() => { if (inSidebar) { nav.setOpen('lesson-ws', true); return void setTimeout(() => document.querySelector<HTMLInputElement>('.sidebar .side-tools .studio-search input')?.focus(), 60) } setSideTab('tools'); if (isWide) { if (sideOff) toggleSide() } else setTab('lesson') }} onPack={openPack} onModes={(p) => setModes({ p })} />}

      {dialog === 'add' && <AddSourceDialog notebook={notebook} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <NotebookForm notebook={notebook} onClose={() => setDialog(null)} />}
      {dialog === 'history' && (
        <Dialog title="المحادثات السابقة" onClose={() => setDialog(null)}>
          <ul className="saved">
            {(notebook.chats ?? []).map((c) => (
              <li key={c.id} className="source-row">
                <button
                  className="saved-open"
                  onClick={() => {
                    actions.openChat(id, c.id)
                    setDialog(null)
                  }}
                >
                  <History aria-hidden="true" />
                  <span className="grow">
                    <span className="book-title">{c.title}</span>
                    <small className="muted">
                      {num(data.messages[c.id]?.length ?? 0)} رسالة، {ago(c.at)}
                    </small>
                  </span>
                </button>
                <button className="icon-btn" onClick={() => actions.deleteChat(id, c.id)} aria-label={`حذف «${c.title}»`}>
                  <Trash2 />
                </button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
      {tool && (
        <Suspense fallback={null}>
          <ToolDialog
            kind={tool}
            notebook={notebook}
            books={books.filter((b) => activeIds.includes(b.id))}
            onClose={() => setTool(null)}
            onDone={(o) => {
              setTool(null)
              setOutputId(o.id)
            }}
          />
        </Suspense>
      )}
      {output && (
        <Suspense fallback={null}>
          <OutputDialog key={output.id} output={output} onClose={() => setOutputId(null)} prepared={output.id.startsWith('pk-') ? 'من المحتوى الجاهز للدرس. تقدمك فيه محفوظ لك.' : undefined} />
        </Suspense>
      )}
      {modes && (
        <Suspense fallback={null}>
          <LessonModes key={modes.p.sectionId} notebook={notebook} pack={modes.p} start={modes.t} onClose={() => setModes(null)} />
        </Suspense>
      )}
      {shown && (
        <Suspense fallback={null}>
          <OutputDialog key={shown.output.id} output={shown.output} prepared={shown.prepared} onClose={() => setShown(null)} />
        </Suspense>
      )}
    </div>
  )
}
