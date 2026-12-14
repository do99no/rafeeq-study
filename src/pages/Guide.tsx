import { useEffect, useMemo, useState } from 'react'
import { BookOpenText, CircleHelp, ListTree, Search, X } from 'lucide-react'
import { RichText } from '../components/content/RichText'
import { normalize as normalizeArabic } from '../lib/arabic'
import { Link } from '../router'
import { GUIDE, GUIDE_PARTS, type GuideChapter } from './guideContent'

const shot = (name: string) => `${import.meta.env.BASE_URL}guide/${name}.webp`

function Shots({ img }: { img: NonNullable<GuideChapter['img']> }) {
  const [gone, setGone] = useState<string[]>([])
  const shown = img.filter((i) => !gone.includes(i.src))
  if (!shown.length) return null
  return (
    <div className="guide-shots">
      {shown.map((i) => (
        <figure key={i.src}>
          <img src={shot(i.src)} alt={i.alt} loading="lazy" decoding="async" onError={() => setGone((g) => [...g, i.src])} />
          <figcaption>{i.alt}</figcaption>
        </figure>
      ))}
    </div>
  )
}

/** «دليل الطالب لاستخدام رفيق»: نص ثابت قابل للبحث، بلا ذكاء اصطناعي ولا طلبات للخادم */
export default function Guide({ section }: { section?: string }) {
  const [q, setQ] = useState('')
  const needle = normalizeArabic(q.trim())
  const found = useMemo(() => (needle ? GUIDE.filter((c) => normalizeArabic(`${c.title}\n${c.text}`).includes(needle)) : GUIDE), [needle])
  useEffect(() => {
    if (!section) return
    // بعد رسم الصفحة: ينزل إلى الفصل المطلوب (روابط داخلية تعمل بعد التحديث أيضاً)
    const t = setTimeout(() => document.getElementById(`g-${section}`)?.scrollIntoView({ block: 'start' }), 80)
    return () => clearTimeout(t)
  }, [section])
  const parts = Object.entries(GUIDE_PARTS) as [GuideChapter['part'], string][]
  return (
    <div className="page guide-page" data-testid="guide">
      <header className="page-head">
        <h1><CircleHelp aria-hidden="true" /> دليل الطالب لاستخدام رفيق</h1>
      </header>
      <p className="guide-sub">كيف تدرس وتفهم وتراجع وتستعد للامتحان</p>
      <p className="guide-note" role="note">
        <b>تذكير:</b> المدرس الذكي قد يخطئ. كتابك المدرسي هو المرجع، فإن وجدت اختلافاً بين كلام رفيق والكتاب فارجع إلى الكتاب واسأل معلمك.
      </p>

      <div className="guide-paths" aria-label="مسارات سريعة">
        <Link to="/guide/way-lesson" className="guide-path"><BookOpenText aria-hidden="true" /> كيف أدرس درساً جديداً؟</Link>
        <Link to="/guide/way-review" className="guide-path"><BookOpenText aria-hidden="true" /> كيف أراجع درساً درسته؟</Link>
        <Link to="/guide/way-exam" className="guide-path"><BookOpenText aria-hidden="true" /> كيف أستعد لامتحان؟</Link>
        <Link to="/guide/way-tutor" className="guide-path"><BookOpenText aria-hidden="true" /> كيف أستخدم المدرس الذكي؟</Link>
      </div>

      <label className="field search guide-search">
        <Search aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث في الدليل: مثلاً البطاقات، كلمة المرور، الامتحانات…" aria-label="ابحث في الدليل" data-testid="guide-search" />
        {q && <button className="icon-btn" onClick={() => setQ('')} aria-label="مسح البحث"><X aria-hidden="true" /></button>}
      </label>
      {needle && <p className="muted" role="status">{found.length ? `${found.length} من فصول الدليل فيها «${q.trim()}»` : 'لا نتائج. جرّب كلمة أخرى.'}</p>}

      <div className="guide-layout">
        <nav className="guide-toc" aria-label="فهرس الدليل">
          <h2><ListTree aria-hidden="true" /> الفهرس</h2>
          {parts.map(([p, label]) => {
            const items = found.filter((c) => c.part === p)
            return items.length ? (
              <div key={p}>
                <h3>{label}</h3>
                <ol>
                  {items.map((c) => <li key={c.id}><Link to={`/guide/${c.id}`} aria-current={section === c.id ? 'location' : undefined}>{c.title}</Link></li>)}
                </ol>
              </div>
            ) : null
          })}
        </nav>
        <div className="guide-body">
          {found.map((c) => (
            <section key={c.id} id={`g-${c.id}`} className="guide-ch" aria-labelledby={`gh-${c.id}`}>
              <h2 id={`gh-${c.id}`}>{c.title}</h2>
              {c.img && <Shots img={c.img} />}
              <RichText text={c.text} />
              <p className="guide-top"><Link to="/guide">↑ إلى أعلى الدليل</Link></p>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
