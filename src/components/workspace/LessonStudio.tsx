import { useState } from 'react'
import { BookOpenText, FileText, GraduationCap, Moon, Network, Search, Sparkles, X } from 'lucide-react'
import { num } from '../../lib/format'
import { hasTool, PACK_TOOLS, packOf, toolData, unitOf, unitTools, usePacks, type LessonPack, type PackTool } from '../../services/study/lessonPack'
import { useDocs } from '../../services/books/process'
import { getState } from '../../store/store'
import { openPage } from '../../store/viewer'
import type { Focus, Notebook, StudyOutput } from '../../types'
import { ToolsPanel } from './ToolsPanel'
import type { ToolKind } from './ToolDialog'
import { ICONS, packLabel } from './toolIcons'
import { modeLabel, modesOf, type ModeView } from './LessonModes'

export { packLabel }

/**
 * المخرج الجاهز بصيغة العارض. البطاقات والاختبارات تُحفظ في بيانات الطالب عند أول فتح،
 * ليُحفظ تقدمه فيها (ما عرفه، ومحاولاته)؛ والنصوص تُعرض من الحزمة مباشرة.
 */
export function packOutput(notebook: Notebook, p: LessonPack, t: PackTool): { output: StudyOutput; keep: boolean } {
  const id = `pk-${p.bookId}-${p.sectionId}-${t}`
  const saved = getState().data.outputs.find((o) => o.id === id)
  const label = PACK_TOOLS.find((x) => x.id === t)!.label
  const output = saved ?? { id, notebookId: notebook.id, title: `${label}: ${p.title}`, createdAt: Date.now(), data: toolData(p, t) }
  return { output, keep: !saved && t !== 'match' && (output.data.kind === 'quiz' || output.data.kind === 'cards') }
}

/** عدد العناصر بجانب الأداة (بطاقات، أسئلة…) */
const countOf = (p: LessonPack, t: PackTool) => (t === 'cards' ? p.cards.length : t.startsWith('quiz') ? p.quiz.filter((q) => q.level === t.slice(5)).length : t === 'worksheet' ? p.worksheet.length : t === 'qa' ? p.qa.length : 0)

/** الأدوات الأساسية في أعلى الدرس: الشرح والملخص والخريطة */
const MAIN: PackTool[] = ['explain', 'short', 'mindmap']

interface Props {
  /** يبدأ الدرس مع رفيق في المحادثة */
  onTeach?: () => void
  notebook: Notebook
  focus?: Focus
  activeIds: string[]
  onPack: (p: LessonPack, t: PackTool) => void
  onTool: (k: ToolKind) => void
  onOpen: (o: StudyOutput) => void
  /** يعرض محتوى جاهزاً دون حفظه (أدوات الوحدة) */
  onShow?: (o: StudyOutput, prepared: string) => void
}

/** تطبيع البحث العربي: بلا تشكيل، والهمزات ألف، والتاء المربوطة هاء، والألف المقصورة ياء */
const norm = (x: string) => x.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase().trim()

interface Item { key: string; label: string; group: string; icon: typeof FileText; n?: number; on: () => void; main?: boolean }

export function LessonStudio({ notebook, focus, activeIds, onPack, onTool, onOpen, onShow, onTeach }: Props) {
  usePacks()
  const docs = useDocs()
  const [q, setQ] = useState('')
  const unit = focus?.sectionId ? unitOf(docs[focus.bookId]?.sections ?? [], focus.sectionId) : null
  const ut = unit && focus ? unitTools(focus.bookId, unit) : null
  const show = (kind: string, title: string, data: StudyOutput['data']) => onShow?.({ id: `unit-${focus!.bookId}-${unit!.title}-${kind}`, notebookId: notebook.id, title, createdAt: Date.now(), data }, `من المحتوى الجاهز لـ${num(ut!.ready)} من ${num(ut!.total)} درساً في الوحدة، وكل جملة بمصدرها.`)
  const p = focus ? packOf(focus.bookId, focus.sectionId) : undefined
  const tools = p ? PACK_TOOLS.filter((t) => hasTool(p, t.id)) : []
  const modes = p ? modesOf(p).filter((m) => m !== 'mindmap' && m !== 'terms' && m !== 'mistakes') : []
  const it = (t: PackTool, group: string, label = PACK_TOOLS.find((x) => x.id === t)!.label, main = false): Item => ({ key: t, label, group, icon: ICONS[t], n: p ? countOf(p, t) : 0, on: () => onPack(p!, t), main })
  // كل أدوات الدرس في قائمة واحدة مرتبة بالمجموعات، يُبحث فيها بالاسم أو المجموعة
  const items: Item[] = p
    ? [
        ...MAIN.filter((t) => hasTool(p, t)).map((t) => it(t, 'الأساسيات', t === 'short' ? 'الملخص' : t === 'mindmap' ? 'الخريطة الذهنية' : 'شرح الدرس', true)),
        ...modes.map((m: ModeView) => it(m, 'اشرحه بطريقة أخرى', modeLabel(m, p.subject))),
        ...tools.filter((t) => t.group === 'read' && !MAIN.includes(t.id)).map((t) => it(t.id, 'اقرأ وراجع', t.id === 'terms' ? modeLabel('terms', p.subject) : t.id === 'mistakes' ? modeLabel('mistakes', p.subject) : t.label)),
        ...tools.filter((t) => t.group === 'practice').map((t) => it(t.id, 'تدرّب')),
        { key: 'pages', label: 'صفحات الكتاب', group: 'اقرأ وراجع', icon: BookOpenText, on: () => openPage({ bookId: p.bookId, page: p.from }) },
        ...(ut && onShow
          ? [
              { key: 'u-sum', label: 'ملخص الوحدة', group: `الوحدة كلها: ${unit!.title}`, icon: FileText, n: ut.ready, on: () => show('summary', `ملخص الوحدة: ${unit!.title}`, ut.summary) },
              { key: 'u-final', label: 'مراجعة الوحدة قبل الامتحان', group: `الوحدة كلها: ${unit!.title}`, icon: Moon, on: () => show('final', `مراجعة الوحدة قبل الامتحان: ${unit!.title}`, ut.final) },
              { key: 'u-map', label: 'خريطة الوحدة', group: `الوحدة كلها: ${unit!.title}`, icon: Network, on: () => show('map', `خريطة الوحدة: ${unit!.title}`, ut.map) },
            ]
          : []),
      ]
    : []
  const nq = norm(q)
  const found = nq ? items.filter((x) => norm(`${x.label} ${x.group}`).includes(nq)) : items
  const groups = [...new Set(found.map((x) => x.group))]
  const btn = (x: Item) => (
    <button key={x.key} className={x.main ? 'tool tool-main' : 'tool'} onClick={x.on}>
      <x.icon aria-hidden="true" />
      <span>{x.label}</span>
      {x.n ? <small className="muted">{num(x.n)}</small> : null}
    </button>
  )
  return (
    <div className="ws-panel-body">
      {!focus ? (
        <p className="hint">اختر درساً من «الدروس» لتظهر هنا كل أدواته الجاهزة: الشرح والملخص والخريطة الذهنية وكل طرق الشرح الأخرى والبطاقات والاختبارات.</p>
      ) : !p ? (
        <>
          <p className="hint">لم يُجهَّز محتوى «{focus.title}» بعد. اسأل رفيق عنه مباشرة، أو أنشئ أدواته بنفسك أدناه.</p>
          {onTeach && <button className="btn btn-gold studio-teach" onClick={onTeach}><GraduationCap aria-hidden="true" /> ادرس مع رفيق خطوة بخطوة</button>}
        </>
      ) : (
        <>
          <div className="studio-head">
            <strong className="studio-title">{p.title}</strong>
            <p className="ready-tag"><Sparkles aria-hidden="true" /> {packLabel(p)}</p>
            {onTeach && <button className="btn btn-gold studio-teach" onClick={onTeach}><GraduationCap aria-hidden="true" /> ادرس مع رفيق خطوة بخطوة</button>}
          </div>
          <label className="studio-search">
            <Search aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`ابحث في ${num(items.length)} أداة: مبسط، أمثلة، اختبار…`} aria-label="ابحث في أدوات الدرس" />
            {q && <button className="icon-btn" onClick={() => setQ('')} aria-label="مسح البحث"><X /></button>}
          </label>
          {found.length === 0 && <p className="hint">لا أداة باسم «{q}». جرّب كلمة أخرى، أو اسأل رفيق مباشرة.</p>}
          {groups.map((g) => (
            <section key={g} aria-label={g} className={g === 'اشرحه بطريقة أخرى' ? 'tools-modes' : undefined}>
              {g !== 'الأساسيات' && <h3 className="ws-sub">{g}</h3>}
              <div className={g === 'الأساسيات' ? 'tools tools-main' : 'tools'}>{found.filter((x) => x.group === g).map(btn)}</div>
            </section>
          ))}
          {!q && p.unseen.length > 0 && <p className="hint">لم يطّلع رفيق على الصفحات {p.unseen.map((x) => num(x)).join('، ')} عند التجهيز؛ راجعها في الكتاب.</p>}
        </>
      )}
      {!q && (
        <>
          <details className="more-tools" open={!p}>
            <summary>أنشئ بنفسك واحفظ</summary>
            <ToolsPanel notebook={notebook} activeIds={activeIds} onTool={onTool} onOpen={onOpen} part="make" />
          </details>
          <ToolsPanel notebook={notebook} activeIds={activeIds} onTool={onTool} onOpen={onOpen} part="saved" />
        </>
      )}
    </div>
  )
}
