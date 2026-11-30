import { useState } from 'react'
import { GraduationCap, Search, Sparkles, X } from 'lucide-react'
import { num } from '../../lib/format'
import { normAr, toolItems, type LessonAction, type ToolItem } from '../../lib/lessonActions'
import { PACK_TOOLS, packOf, toolData, unitOf, unitTools, usePacks, type LessonPack, type PackTool } from '../../services/study/lessonPack'
import { useDocs } from '../../services/books/process'
import { getState } from '../../store/store'
import type { Focus, Notebook, StudyOutput } from '../../types'
import { ToolsPanel } from './ToolsPanel'
import type { ToolKind } from './ToolDialog'
import { packLabel } from './toolIcons'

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
  const nq = normAr(q)
  const found = nq ? items.filter((x) => normAr(`${x.label} ${x.group}`).includes(nq)) : items
  const groups = [...new Set(found.map((x) => x.group))]
  const btn = (x: ToolItem) => (
    <button key={x.key} className={x.main ? 'tool tool-main' : 'tool'} onClick={() => onRun(x.action)}>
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
          <button className="btn btn-gold studio-teach" onClick={() => onRun({ t: 'teach' })}><GraduationCap aria-hidden="true" /> ادرس مع رفيق خطوة بخطوة</button>
        </>
      ) : (
        <>
          <div className="studio-head">
            <strong className="studio-title">{p.title}</strong>
            <p className="ready-tag"><Sparkles aria-hidden="true" /> {packLabel(p)}</p>
            <button className="btn btn-gold studio-teach" onClick={() => onRun({ t: 'teach' })}><GraduationCap aria-hidden="true" /> ادرس مع رفيق خطوة بخطوة</button>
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
