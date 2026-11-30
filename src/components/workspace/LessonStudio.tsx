import { FileText, Moon, Network, Sparkles } from 'lucide-react'
import { num } from '../../lib/format'
import { hasTool, PACK_TOOLS, packOf, toolData, unitOf, unitTools, usePacks, type LessonPack, type PackTool } from '../../services/study/lessonPack'
import { useDocs } from '../../services/books/process'
import { getState } from '../../store/store'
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
  notebook: Notebook
  focus?: Focus
  activeIds: string[]
  onPack: (p: LessonPack, t: PackTool) => void
  onTool: (k: ToolKind) => void
  onOpen: (o: StudyOutput) => void
  /** يعرض محتوى جاهزاً دون حفظه (أدوات الوحدة) */
  onShow?: (o: StudyOutput, prepared: string) => void
}

export function LessonStudio({ notebook, focus, activeIds, onPack, onTool, onOpen, onShow }: Props) {
  usePacks()
  const docs = useDocs()
  const unit = focus?.sectionId ? unitOf(docs[focus.bookId]?.sections ?? [], focus.sectionId) : null
  const ut = unit && focus ? unitTools(focus.bookId, unit) : null
  const show = (kind: string, title: string, data: StudyOutput['data']) => onShow?.({ id: `unit-${focus!.bookId}-${unit!.title}-${kind}`, notebookId: notebook.id, title, createdAt: Date.now(), data }, `من المحتوى الجاهز لـ${num(ut!.ready)} من ${num(ut!.total)} درساً في الوحدة، وكل جملة بمصدرها.`)
  const p = focus ? packOf(focus.bookId, focus.sectionId) : undefined
  const tools = p ? PACK_TOOLS.filter((t) => hasTool(p, t.id)) : []
  const modes = p ? modesOf(p).filter((m) => m !== 'mindmap' && m !== 'terms' && m !== 'mistakes') : []
  const tool = (t: PackTool, label = PACK_TOOLS.find((x) => x.id === t)!.label, cls = 'tool') => {
    const Icon = ICONS[t]
    const n = p ? countOf(p, t) : 0
    return (
      <button key={t} className={cls} onClick={() => onPack(p!, t)}>
        <Icon aria-hidden="true" />
        <span>{label}</span>
        {n > 0 && <small className="muted">{num(n)}</small>}
      </button>
    )
  }
  return (
    <div className="ws-panel-body">
      {!focus ? (
        <p className="hint">اختر درساً من المصادر لتظهر أدواته الجاهزة: الشرح والملخص والخريطة الذهنية وطرق الشرح الأخرى والبطاقات والاختبارات.</p>
      ) : !p ? (
        <p className="hint">لم يُجهَّز محتوى «{focus.title}» بعد. يمكنك أن تدرسه مع رفيق مباشرة، أو أن تنشئ أدواته بنفسك أدناه.</p>
      ) : (
        <>
          <p className="ready-tag">
            <Sparkles aria-hidden="true" /> {packLabel(p)}
          </p>
          <section aria-label="أساسيات الدرس">
            <div className="tools tools-main">{MAIN.filter((t) => hasTool(p, t)).map((t) => tool(t, t === 'short' ? 'الملخص' : t === 'mindmap' ? 'الخريطة الذهنية' : 'شرح الدرس', 'tool tool-main'))}</div>
          </section>
          {modes.length > 0 && (
            <section aria-label="اشرحه بطريقة أخرى" className="tools-modes">
              <h3 className="ws-sub">اشرحه بطريقة أخرى</h3>
              <div className="tools">{modes.map((m: ModeView) => tool(m, modeLabel(m, p.subject)))}</div>
            </section>
          )}
          <section aria-label="للقراءة والمراجعة">
            <h3 className="ws-sub">اقرأ وراجع</h3>
            <div className="tools">{tools.filter((t) => t.group === 'read' && !MAIN.includes(t.id)).map((t) => tool(t.id, t.id === 'terms' ? modeLabel('terms', p.subject) : t.label))}</div>
          </section>
          <section aria-label="للتدريب">
            <h3 className="ws-sub">تدرّب</h3>
            <div className="tools">{tools.filter((t) => t.group === 'practice').map((t) => tool(t.id))}</div>
          </section>
          {ut && onShow && (
            <section aria-label="الوحدة كلها">
              <h3 className="ws-sub">الوحدة كلها: {unit!.title}</h3>
              <div className="tools">
                <button className="tool" onClick={() => show('summary', `ملخص الوحدة: ${unit!.title}`, ut.summary)}><FileText aria-hidden="true" /><span>ملخص الوحدة</span><small className="muted">{num(ut.ready)} دروس</small></button>
                <button className="tool" onClick={() => show('final', `مراجعة الوحدة قبل الامتحان: ${unit!.title}`, ut.final)}><Moon aria-hidden="true" /><span>مراجعة الوحدة قبل الامتحان</span></button>
                <button className="tool" onClick={() => show('map', `خريطة الوحدة: ${unit!.title}`, ut.map)}><Network aria-hidden="true" /><span>خريطة الوحدة</span></button>
              </div>
            </section>
          )}
          {p.unseen.length > 0 && <p className="hint">لم يطّلع رفيق على الصفحات {p.unseen.map((x) => num(x)).join('، ')} عند التجهيز؛ راجعها في الكتاب.</p>}
        </>
      )}
      <details className="more-tools" open={!p}>
        <summary>أنشئ بنفسك واحفظ</summary>
        <ToolsPanel notebook={notebook} activeIds={activeIds} onTool={onTool} onOpen={onOpen} part="make" />
      </details>
      <ToolsPanel notebook={notebook} activeIds={activeIds} onTool={onTool} onOpen={onOpen} part="saved" />
    </div>
  )
}
