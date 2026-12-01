import { useState } from 'react'
import { GraduationCap, Search, Sparkles, X } from 'lucide-react'
import { num } from '../../lib/format'
import { toolItems, type LessonAction } from '../../lib/lessonActions'
import { ToolGroups } from './ToolGroups'
import { PACK_TOOLS, packOf, toolData, unitOf, unitTools, usePacks, type LessonPack, type PackTool } from '../../services/study/lessonPack'
import { useDocs } from '../../services/books/process'
import { getState } from '../../store/store'
import type { Focus, Notebook, StudyOutput } from '../../types'
import { ToolsPanel } from './ToolsPanel'
import type { ToolKind } from './ToolDialog'
import { packLabel } from './toolIcons'
import { openPage } from '../../store/viewer'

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

interface Props {
  notebook: Notebook
  focus?: Focus
  activeIds: string[]
  /** ينفّذ أداة من القائمة (مساحة المادة) */
  onRun: (a: LessonAction) => void
  onTool: (k: ToolKind) => void
  onOpen: (o: StudyOutput) => void
}

/** قائمة أدوات الدرس في مساحة المادة على الهاتف (والشاشات الضيقة): نفس قائمة الشريط الجانبي مع بحث */
export function LessonStudio({ notebook, focus, activeIds, onRun, onTool, onOpen }: Props) {
  usePacks()
  const docs = useDocs()
  const [q, setQ] = useState('')
  const unit = focus?.sectionId ? unitOf(docs[focus.bookId]?.sections ?? [], focus.sectionId) : null
  const ut = unit && focus ? unitTools(focus.bookId, unit) : null
  const p = focus ? packOf(focus.bookId, focus.sectionId) : undefined
  const items = p ? toolItems(p, ut && unit ? { title: unit.title, ready: ut.ready } : null) : []
  return (
    <div className="ws-panel-body">
      {!focus ? (
        <p className="hint">اختر درساً من «الدروس» لتظهر هنا كل أدواته الجاهزة: الشرح والملخص والخريطة الذهنية وكل طرق الشرح الأخرى والبطاقات والاختبارات.</p>
      ) : !p ? (
        <>
          <p className="hint">لم يُجهَّز محتوى «{focus.title}» بعد. اسأل رفيق عنه مباشرة، أو أنشئ أدواته بنفسك أدناه.</p>
          <button className="btn btn-gold studio-teach" onClick={() => onRun({ t: 'teach' })}><GraduationCap aria-hidden="true" /> ادرس مع رفيق خطوة بخطوة</button>
        </>
      ) : (
        <>
          <div className="studio-head">
            <strong className="studio-title">{p.title}</strong>
            <p className="ready-tag"><Sparkles aria-hidden="true" /> {packLabel(p)}</p>
          </div>
          <label className="studio-search">
            <Search aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`ابحث في ${num(items.length)} أداة: مبسط، ملخص، اختبار…`} aria-label="ابحث في أدوات الدرس" />
            {q && <button className="icon-btn" onClick={() => setQ('')} aria-label="مسح البحث"><X /></button>}
          </label>
          <ToolGroups items={items} q={q} onRun={onRun} variant="grid" />
          {!q && <PagesToRead p={p} />}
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

/** تعليمات واضحة للطالب: صفحات الدرس التي لم تدخل في الشرح الجاهز (لم تُقرأ بوضوح)، مع فتحها مباشرة في الكتاب */
export function PagesToRead({ p, compact }: { p: LessonPack; compact?: boolean }) {
  const added = compact ? [] : (p.supplement ?? []).flatMap((x) => x.pages).filter((x) => !p.unseen.includes(x))
  if (!p.unseen.length && !added.length) return null
  return (
    <div className={compact ? "hint pages-to-read ptr-compact" : "hint pages-to-read"} data-testid={compact ? "pages-to-read-head" : "pages-to-read"}>
      {p.unseen.length > 0 && (
        <p>
          <strong>اقرأ من الكتاب بنفسك:</strong> {p.unseen.length === 1 ? 'الصفحة' : 'الصفحات'} {p.unseen.map((x) => num(x)).join('، ')} من هذا الدرس لم يقرأها رفيق بوضوح (صفحات ممسوحة)، فلم تدخل في الشرح والاختبارات الجاهزة. اقرأها في الكتاب ثم اسأل المدرس الذكي عما لم تفهمه.
        </p>
      )}
      {p.unseen.length > 0 && (
        <p className="ptr-pages">
          {p.unseen.map((x) => (
            <button key={x} className="btn btn-sm" onClick={() => openPage({ bookId: p.bookId, page: x })}>افتح ص {num(x)}</button>
          ))}
        </p>
      )}
      {added.length > 0 && <p className="muted small">أُكمل شرح الصفحات {added.map((x) => num(x)).join('، ')} لاحقاً من صورها: تجدها في خطوات «تكملة من صفحات الكتاب» آخر الشرح.</p>}
    </div>
  )
}
