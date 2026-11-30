import { useEffect, useState } from 'react'
import { GraduationCap, Search, Sparkles, WandSparkles, X } from 'lucide-react'
import { normAr, queueAction, toolItems, type LessonAction } from '../lib/lessonActions'
import { num } from '../lib/format'
import { go } from '../router'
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
  const here = path.match(/^\/notebooks\/(.+)$/)?.[1]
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
  const nq = normAr(q)
  const found = nq ? items.filter((x) => normAr(`${x.label} ${x.group}`).includes(nq)) : items
  const groups = [...new Set(found.map((x) => x.group))]
  const run = (a: LessonAction) => {
    onDone?.()
    if (a.t === 'pages' && p) return openPage({ bookId: p.bookId, page: p.from })
    queueAction(nb.id, a)
    if (here !== nb.id) go(`/notebooks/${nb.id}`)
  }
  return (
    <section className="side-tools" aria-labelledby="side-tools-h">
      <h2 id="side-tools-h"><WandSparkles aria-hidden="true" /> أدوات الدرس</h2>
      {!f ? (
        <p className="side-tools-hint">افتح درساً من «المواد» لتظهر هنا كل أدواته: الشرح والملخص والخريطة الذهنية وكل طرق الشرح والاختبارات.</p>
      ) : (
        <>
          <button className="side-tools-lesson" onClick={() => { onDone?.(); if (here !== nb.id) go(`/notebooks/${nb.id}`) }} title="افتح الدرس">
            <small>{here === nb.id ? 'الدرس المفتوح' : `آخر درس · ${nb.title}`}</small>
            <strong>{f.title}</strong>
          </button>
          {!p ? (
            <p className="side-tools-hint">{f.sectionId ? 'يُحمَّل محتوى الدرس الجاهز… إن لم يظهر فلم يُجهَّز بعد، وافتح الدرس واسأل رفيق عنه مباشرة.' : 'افتح الدرس واسأل رفيق عنه مباشرة.'}</p>
          ) : (
            <>
              <p className="side-tools-tag"><Sparkles aria-hidden="true" /> من إعداد رفيق ولم يراجعه معلم</p>
              <button className="btn btn-gold side-tools-teach" onClick={() => run({ t: 'teach' })}>
                <GraduationCap aria-hidden="true" /> ادرس مع رفيق خطوة بخطوة
              </button>
              <label className="studio-search">
                <Search aria-hidden="true" />
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`ابحث في ${num(items.length)} أداة…`} aria-label="ابحث في أدوات الدرس" />
                {q && <button className="icon-btn" onClick={() => setQ('')} aria-label="مسح البحث"><X /></button>}
              </label>
              <div className="side-tools-list">
                {found.length === 0 && <p className="side-tools-hint">لا أداة باسم «{q}».</p>}
                {groups.map((g) => (
                  <div key={g} className="stl-group" data-modes={g === 'اشرحه بطريقة أخرى' || undefined}>
                    {g !== 'الأساسيات' && <h3>{g}</h3>}
                    <ul>
                      {found.filter((x) => x.group === g).map((x) => (
                        <li key={x.key}>
                          <button className="stl-item" data-main={x.main || undefined} onClick={() => run(x.action)}>
                            <x.icon aria-hidden="true" />
                            <span>{x.label}</span>
                            {x.n ? <small>{num(x.n)}</small> : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}
