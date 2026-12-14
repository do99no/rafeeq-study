import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Download, ExternalLink, FileText, LoaderCircle, Megaphone, Search, Sparkles } from 'lucide-react'
import { ContentBody, TYPE_LABEL } from '../components/content/RichText'
import { Link } from '../router'
import { api, apiBytes, ServerError } from '../services/server/account'

export interface ExtraItem {
  id: string
  type: string
  title: string
  description: string
  subject: string | null
  lesson: string | null
  link: string | null
  file: { name: string; ext: string; size: number } | null
  cover: boolean
  author: string
  updated: number
  expireAt: number | null
  body?: string
}
const MIME: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'video/mp4', txt: 'text/plain' }
const fmtDate = (ms: number) => new Date(ms).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' })
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} م.ب` : `${Math.max(1, Math.round(n / 1024))} ك.ب`)

let cache: { at: number; items: ExtraItem[] } | null = null
/** قائمة المحتوى الإضافي المتاح لي (يحددها الخادم وحده). تُحفظ دقيقتين لتقليل الطلبات */
export async function myExtra(force = false): Promise<ExtraItem[]> {
  if (!force && cache && Date.now() - cache.at < 120_000) return cache.items
  const r = await api<{ items: ExtraItem[] }>('/content')
  cache = { at: Date.now(), items: r.items }
  return r.items
}

/** يفتح ملف المحتوى بعد التحقق من الجلسة في الخادم (لا رابط عام للملف) */
export async function openContentFile(item: Pick<ExtraItem, 'id' | 'file'>, what: 'file' | 'cover' = 'file') {
  const buf = await apiBytes(`/content/${item.id}/${what}`)
  const ext = item.file?.ext ?? 'bin'
  return URL.createObjectURL(new Blob([buf], { type: MIME[ext] ?? 'application/octet-stream' }))
}

export function ExtraView({ item, onBack }: { item: ExtraItem; onBack?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [cover, setCover] = useState<string | null>(null)
  useEffect(() => {
    if (!item.cover) return
    let url: string | null = null
    void apiBytes(`/content/${item.id}/cover`).then((b) => setCover((url = URL.createObjectURL(new Blob([b]))))).catch(() => {})
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [item.id, item.cover])
  const open = async () => {
    setBusy(true)
    setErr('')
    try {
      const url = await openContentFile(item)
      const a = document.createElement('a')
      a.href = url
      if (!MIME[item.file?.ext ?? '']) a.download = item.file?.name ?? 'file'
      else a.target = '_blank'
      a.rel = 'noopener'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      setErr('تعذّر فتح الملف. تأكد من الاتصال ثم حاول مرة أخرى.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className="xc-view" data-testid="extra-view">
      {onBack && <button className="btn btn-sm" onClick={onBack}><ArrowRight aria-hidden="true" /> كل المحتوى الإضافي</button>}
      {cover && <img className="xc-cover" src={cover} alt="" />}
      <p className="xc-meta"><span className="xc-type">{TYPE_LABEL[item.type] ?? item.type}</span>{item.subject && <span>{item.subject}</span>}{item.lesson && <span>درس: {item.lesson}</span>}</p>
      <h2>{item.title}</h2>
      {item.description && <p className="muted">{item.description}</p>}
      {item.body !== undefined ? <ContentBody type={item.type} text={item.body} /> : <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ التحميل…</p>}
      <div className="row-actions">
        {item.link && <a className="btn" href={item.link} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink aria-hidden="true" /> {item.type === 'video' ? 'شاهد الفيديو' : 'افتح الرابط'}</a>}
        {item.file && <button className="btn" onClick={() => void open()} disabled={busy}>{busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Download aria-hidden="true" />} افتح الملف ({item.file.name}، {kb(item.file.size)})</button>}
      </div>
      {err && <p className="warn">{err}</p>}
      <p className="muted small">أعدّه: {item.author || 'المسؤول'} · آخر تحديث: {fmtDate(item.updated)}{item.expireAt ? ` · متاح حتى ${fmtDate(item.expireAt)}` : ''}</p>
    </article>
  )
}

/** «المحتوى الإضافي»: ما خصصه المسؤول لك (شروح، ملفات، روابط، بطاقات، اختبارات، إعلانات) */
export default function Extra({ id }: { id?: string }) {
  const [items, setItems] = useState<ExtraItem[] | null>(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [subject, setSubject] = useState('')
  const [type, setType] = useState('')
  const [open, setOpen] = useState<ExtraItem | null>(null)
  useEffect(() => {
    void myExtra(true).then(setItems).catch((e) => setErr(e instanceof ServerError && e.code === 'network' ? 'تعذّر الاتصال بالخادم. المحتوى الإضافي يحتاج إلى اتصال.' : 'تعذّر تحميل المحتوى الإضافي.'))
  }, [])
  useEffect(() => {
    if (!id) return setOpen(null)
    setOpen({ id, type: 'lesson', title: '', description: '', subject: null, lesson: null, link: null, file: null, cover: false, author: '', updated: Date.now(), expireAt: null })
    void api<{ item: ExtraItem }>(`/content/${encodeURIComponent(id)}`).then((r) => setOpen(r.item)).catch(() => { setOpen(null); setErr('هذا المحتوى غير متاح لك، أو انتهت مدة إتاحته.') })
  }, [id])
  const shown = useMemo(() => (items ?? []).filter((x) => (!subject || x.subject === subject) && (!type || x.type === type) && (!q.trim() || `${x.title} ${x.description} ${x.lesson ?? ''}`.includes(q.trim()))), [items, q, subject, type])
  if (open) return <div className="page extra-page"><ExtraView item={open} onBack={() => { location.hash = '#/extra' }} /></div>
  const subjects = [...new Set((items ?? []).map((x) => x.subject).filter(Boolean))] as string[]
  const types = [...new Set((items ?? []).map((x) => x.type))]
  return (
    <div className="page extra-page" data-testid="extra-page">
      <header className="page-head"><h1><Sparkles aria-hidden="true" /> المحتوى الإضافي</h1></header>
      <p className="muted">شروح وملفات وروابط وبطاقات واختبارات أضافها المسؤول لك. ما تراه هنا مخصص لحسابك ولموادك فقط.</p>
      {err && <p className="warn">{err}</p>}
      {!items && !err && <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ التحميل…</p>}
      {items && items.length === 0 && <p className="muted">لا يوجد محتوى إضافي لك حالياً.</p>}
      {items && items.length > 0 && (
        <>
          <div className="xc-filters">
            <label className="field search"><Search aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث في المحتوى الإضافي" aria-label="ابحث في المحتوى الإضافي" /></label>
            <select value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="المادة"><option value="">كل المواد</option>{subjects.map((s) => <option key={s}>{s}</option>)}</select>
            <select value={type} onChange={(e) => setType(e.target.value)} aria-label="النوع"><option value="">كل الأنواع</option>{types.map((t) => <option key={t} value={t}>{TYPE_LABEL[t] ?? t}</option>)}</select>
          </div>
          <ul className="xc-list">
            {shown.map((x) => (
              <li key={x.id}>
                <Link to={`/extra/${x.id}`} className="xc-item">
                  {x.type === 'announcement' ? <Megaphone aria-hidden="true" /> : <FileText aria-hidden="true" />}
                  <span><strong>{x.title}</strong><small className="muted">{TYPE_LABEL[x.type] ?? x.type}{x.subject ? ` · ${x.subject}` : ''} · {fmtDate(x.updated)}</small>{x.description && <small>{x.description}</small>}</span>
                </Link>
              </li>
            ))}
          </ul>
          {!shown.length && <p className="muted">لا نتائج مطابقة.</p>}
        </>
      )}
    </div>
  )
}
