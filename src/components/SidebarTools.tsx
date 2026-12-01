import { useEffect, useState } from 'react'
import { Search, Sparkles, X } from 'lucide-react'
import { queueAction, toolItems, type LessonAction } from '../lib/lessonActions'
import { ToolGroups } from './workspace/ToolGroups'
import { num } from '../lib/format'
import { go } from '../router'
import { inLesson, lessonPath, parseNotebook, subjectPath } from '../lib/routes'
import { useDocs } from '../services/books/process'
import { packOf, syncPacks, unitOf, unitTools, usePacks } from '../services/study/lessonPack'
import { useData } from '../store/store'
import { openPage } from '../store/viewer'

/**
 * «أدوات الدرس» في القائمة الجانبية الرئيسية (مع الرئيسية والمراجعة…) في كل الصفحات، وفي قائمة الهاتف:
 * أدوات الدرس المفتوح في مساحة المادة، أو آخر درس فتحه الطالب. الضغط يفتح الدرس وينفّذ الأداة.
 */
export function SidebarTools({ path, onDone }: { path: string; onDone?: () => void }) {
  usePacks()
  const docs = useDocs()
  const { notebooks } = useData()
  const [q, setQ] = useState('')
  const here = parseNotebook(path)?.id
  const nb = here ? notebooks.find((n) => n.id === here) : [...notebooks].filter((n) => n.focus).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)[0]
  const f = nb?.focus
  const p = f ? packOf(f.bookId, f.sectionId) : undefined
  // المحتوى الجاهز لكتاب الدرس: يُجلب هنا إن لم يكن على الجهاز بعد (أول مرة على جهاز جديد)
  useEffect(() => {
    if (f && !p) void syncPacks([f.bookId]).catch(() => {})
  }, [f?.bookId, !!p])
  if (!nb) return null
  const unit = f?.sectionId ? unitOf(docs[f.bookId]?.sections ?? [], f.sectionId) : null
  const ut = unit && f ? unitTools(f.bookId, unit) : null
  const items = p ? toolItems(p, ut && unit ? { title: unit.title, ready: ut.ready } : null) : []
  const run = (a: LessonAction) => {
    onDone?.()
    if (a.t === 'pages' && p) return openPage({ bookId: p.bookId, page: p.from })
    if (a.t === 'section') return go(subjectPath(nb.id, a.section))
    queueAction(nb.id, a)
    if (!inLesson(path, nb.id)) go(lessonPath(nb.id))
  }
  return (
    <section className="side-tools" aria-label={`أدوات درس: ${f?.title ?? ""}`}>
      {!f ? (
        <p className="side-tools-hint">افتح درساً من «المواد» لتظهر هنا كل أدواته: الشرح والملخص والخريطة الذهنية وكل طرق الشرح والاختبارات.</p>
      ) : (
        <>
          {!p ? (
            <p className="side-tools-hint">{docs[f.bookId]?.sections.find((s) => s.id === f.sectionId)?.level === 1 ? 'هذه وحدة كاملة: اختر درساً منها في قائمة «الدروس» لتظهر هنا أدواته، أو اسأل رفيق عن الوحدة مباشرة.' : f.sectionId ? 'يُحمَّل محتوى الدرس الجاهز… إن لم يظهر فلم يُجهَّز بعد، وافتح الدرس واسأل رفيق عنه مباشرة.' : 'افتح الدرس واسأل رفيق عنه مباشرة.'}</p>
          ) : (
            <>
              <p className="side-tools-tag"><Sparkles aria-hidden="true" /> من إعداد رفيق ولم يراجعه معلم</p>
              <label className="studio-search">
                <Search aria-hidden="true" />
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`ابحث في ${num(items.length)} أداة…`} aria-label="ابحث في أدوات الدرس" />
                {q && <button className="icon-btn" onClick={() => setQ('')} aria-label="مسح البحث"><X /></button>}
              </label>
              <ToolGroups items={items} q={q} onRun={run} />
            </>
          )}
        </>
      )}
    </section>
  )
}
