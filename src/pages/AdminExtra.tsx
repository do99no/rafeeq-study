import { useEffect, useMemo, useState } from 'react'
import { Archive, Eye, EyeOff, FilePlus2, History, LoaderCircle, Paperclip, Plus, RefreshCw, Search, Send, Trash2, X } from 'lucide-react'
import { ContentBody, TYPE_LABEL } from '../components/content/RichText'
import { api, apiUpload, ServerError } from '../services/server/account'
import { toast } from '../store/toast'
import { ExtraView, openContentFile, type ExtraItem } from './Extra'

interface Target { kind: 'all' | 'user' | 'group' | 'role'; target: string }
interface Item extends ExtraItem {
  status: 'draft' | 'published' | 'hidden' | 'archived'
  publishAt: number | null; createdBy: string; created: number; updatedBy: string; publishedBy: string | null; publishedAt: number | null; bodyLen: number; targets: Target[]
}
interface List { types: string[]; subjects: string[]; items: Item[] }
interface People { users: { id: string; name: string; role: string; status: string | null }[]; groups: { id: string; name: string; members: string[] }[] }
interface Hist { id: number; at: number; admin: string; action: string; title: string; status: string; bodyLen: number }

const TZ = 'Africa/Cairo'
const fmt = (ms?: number | null) => (ms ? new Date(ms).toLocaleString('ar-EG', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—')
const STATUS: Record<string, string> = { draft: 'مسودة', published: 'منشور', hidden: 'مخفي', archived: 'مؤرشف' }
const ROLE_T: Record<string, string> = { student: 'كل الطلاب', demo: 'حساب العرض التجريبي' }
const ERR: Record<string, string> = {
  bad_title: 'اكتب عنواناً (حتى 200 حرف).', bad_link: 'الرابط يجب أن يبدأ بـ https://', bad_date: 'تاريخ غير صالح: تاريخ الانتهاء يجب أن يأتي بعد تاريخ النشر.',
  bad_target: 'أحد المستهدفين غير موجود.', bad_file_type: 'نوع الملف غير مسموح.', too_large: 'الملف أو النص أكبر من المسموح.', confirm: 'اكتب المعرّف كما هو للتأكيد.', no_storage: 'مخزن الملفات غير متاح الآن.',
}
const errText = (e: unknown) => (e instanceof ServerError ? ERR[e.code] ?? 'تعذّر تنفيذ العملية.' : 'تعذّر تنفيذ العملية.')
/** ms ⇄ قيمة حقل datetime-local بتوقيت الجهاز */
const toLocal = (ms: number | null) => (ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
const fromLocal = (s: string) => (s ? new Date(s).getTime() : null)
const audienceText = (ts: Target[], p: People | null) =>
  !ts.length ? 'لا أحد (لم يُحدَّد الجمهور)' : ts.map((t) => (t.kind === 'all' ? 'الجميع' : t.kind === 'role' ? ROLE_T[t.target] ?? t.target : t.kind === 'group' ? `مجموعة: ${p?.groups.find((g) => g.id === t.target)?.name ?? t.target}` : p?.users.find((u) => u.id === t.target)?.name ?? t.target)).join('، ')
const live = (c: Item, now = Date.now()) => c.status === 'published' && (!c.publishAt || c.publishAt <= now) && (!c.expireAt || c.expireAt > now)

const FORMAT_HELP: Record<string, string> = {
  cards: 'كل بطاقة في سطر: الوجه || الظهر',
  quiz: 'س: نص السؤال\n- خيار\n* الخيار الصحيح\n- خيار\nالتعليل: (اختياري)\n(سطر فارغ بين الأسئلة)',
  mindmap: 'قائمة متداخلة بمسافتين لكل مستوى:\n- الفكرة الرئيسة\n  - فرع\n    - تفصيل',
}
const GENERAL_HELP = '# عنوان كبير، ## عنوان فرعي، - نقطة، 1. ترقيم، **غامق**، [نص الرابط](https://...)'

/** «المحتوى الإضافي» في لوحة المسؤول: إنشاء ونشر وتخصيص محتوى مستقل عن المنهج الأصلي */
export function AdminExtra() {
  const [d, setD] = useState<List | null>(null)
  const [people, setPeople] = useState<People | null>(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [fStatus, setFStatus] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const load = () =>
    Promise.all([api<List>('/admin/content'), api<People>('/admin/users')])
      .then(([x, p]) => (setD(x), setPeople(p), setErr('')))
      .catch(() => setErr('تعذّر تحميل المحتوى.'))
  useEffect(() => void load(), [])
  const shown = useMemo(
    () => (d?.items ?? []).filter((c) => (!fStatus || c.status === fStatus) && (!q.trim() || `${c.title} ${c.description} ${c.subject ?? ''} ${TYPE_LABEL[c.type] ?? ''}`.includes(q.trim()))),
    [d, q, fStatus],
  )
  if (!d) return <div className="page">{err ? <p className="warn">{err}</p> : <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ التحميل…</p>}</div>
  const item = d.items.find((c) => c.id === sel)
  return (
    <div className="page xc-admin" data-testid="admin-extra">
      <header className="page-head">
        <h1><FilePlus2 aria-hidden="true" /> المحتوى الإضافي</h1>
        <button className="btn btn-sm" onClick={() => void load()}><RefreshCw aria-hidden="true" /> تحديث</button>
      </header>
      <p className="muted">
        محتوى مستقل عن الدروس والكتب الأصلية: لا يغيّر المنهج ولا يحذف منه شيئاً. يبدأ كل محتوى مسودةً لا يراها أحد، ثم تنشره لجمهور تحدده. الخادم يتحقق من الجمهور ومن صلاحية المادة عند كل طلب، فمن لا يحق له لا يراه في القائمة ولا بالرابط المباشر ولا يستطيع تنزيل ملفه.
      </p>
      {err && <p className="warn" role="alert">{err}</p>}
      <div className="row-actions">
        <label className="field search"><Search aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث في العناوين" aria-label="بحث في المحتوى" /></label>
        <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} aria-label="تصفية بالحالة">
          <option value="">كل الحالات</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="btn btn-primary" data-testid="xc-new" onClick={() => { setCreating(!creating); setSel(null) }}><Plus aria-hidden="true" /> محتوى جديد</button>
      </div>
      {creating && <Editor key="new" list={d} people={people} onSaved={(id) => { setCreating(false); setSel(id); void load() }} onCancel={() => setCreating(false)} />}
      {!shown.length && <p className="muted">لا يوجد محتوى بعد{q || fStatus ? ' يطابق البحث' : ''}.</p>}
      <ul className="xc-list" data-testid="xc-admin-list">
        {shown.map((c) => (
          <li key={c.id} className="xc-row" data-id={c.id} aria-selected={sel === c.id}>
            <button className="xc-row-btn" onClick={() => { setSel(sel === c.id ? null : c.id); setCreating(false) }}>
              <span className={`xc-badge st-${c.status}`}>{STATUS[c.status]}{c.status === 'published' && !live(c) ? (c.publishAt && c.publishAt > Date.now() ? ' (مجدول)' : ' (منتهٍ)') : ''}</span>
              <strong>{c.title}</strong>
              <small className="muted">{TYPE_LABEL[c.type] ?? c.type}{c.subject ? ` · ${c.subject}` : ''} · {audienceText(c.targets, people)} · عُدّل {fmt(c.updated)}</small>
            </button>
          </li>
        ))}
      </ul>
      {item && <Manage key={item.id + item.updated} c={item} list={d} people={people} onChange={load} onGone={() => { setSel(null); void load() }} />}
    </div>
  )
}

function Manage({ c, list, people, onChange, onGone }: { c: Item; list: List; people: People | null; onChange: () => void; onGone: () => void }) {
  const [mode, setMode] = useState<'edit' | 'preview' | 'history'>('edit')
  const [busy, setBusy] = useState(false)
  const [full, setFull] = useState<Item | null>(null)
  useEffect(() => {
    if (mode === 'preview') void api<{ item: { body: string } }>(`/content/${c.id}`).then((r) => setFull({ ...c, body: r.item.body ?? '' })).catch(() => setFull({ ...c, body: '' }))
  }, [mode, c])
  const status = async (s: Item['status']) => {
    setBusy(true)
    try {
      await api(`/admin/content/${c.id}/status`, { body: { status: s } })
      toast(s === 'published' ? 'نُشر المحتوى.' : `صار المحتوى: ${STATUS[s]}.`)
      onChange()
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card xc-manage" data-testid="xc-manage" aria-label={`إدارة: ${c.title}`}>
      <header className="xc-manage-head">
        <h2>{c.title}</h2>
        <small className="muted" dir="ltr">{c.id}</small>
      </header>
      <p className="muted small">
        الحالة: <b>{STATUS[c.status]}</b> · أنشأه {c.createdBy} في {fmt(c.created)} · آخر تعديل {c.updatedBy} في {fmt(c.updated)}
        {c.publishedAt ? ` · نُشر ${fmt(c.publishedAt)} بواسطة ${c.publishedBy}` : ''}
      </p>
      <div className="row-actions" data-testid="xc-status">
        {c.status !== 'published' && <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => void status('published')}><Send aria-hidden="true" /> نشر</button>}
        {c.status === 'published' && <button className="btn btn-sm" disabled={busy} onClick={() => void status('hidden')}><EyeOff aria-hidden="true" /> إخفاء</button>}
        {c.status !== 'draft' && c.status !== 'published' && <button className="btn btn-sm" disabled={busy} onClick={() => void status('draft')}>إعادة إلى مسودة</button>}
        {c.status !== 'archived' && <button className="btn btn-sm" disabled={busy} onClick={() => void status('archived')}><Archive aria-hidden="true" /> أرشفة</button>}
      </div>
      <div className="seg" role="tablist">
        {(['edit', 'preview', 'history'] as const).map((m) => <button key={m} role="tab" aria-selected={mode === m} className="seg-btn" onClick={() => setMode(m)}>{m === 'edit' ? 'تعديل' : m === 'preview' ? 'معاينة كما يراها الطالب' : 'سجل التعديلات'}</button>)}
      </div>
      {mode === 'edit' && <Editor c={c} list={list} people={people} onSaved={onChange} />}
      {mode === 'preview' && <div className="xc-preview" data-testid="xc-preview"><ExtraView item={full ?? c} /></div>}
      {mode === 'history' && <HistoryList id={c.id} />}
      <Danger c={c} onGone={onGone} />
    </section>
  )
}

function Editor({ c, list, people, onSaved, onCancel }: { c?: Item; list: List; people: People | null; onSaved: (id: string) => void; onCancel?: () => void }) {
  const [f, setF] = useState({
    type: c?.type ?? 'lesson', title: c?.title ?? '', description: c?.description ?? '', subject: c?.subject ?? '', lesson: c?.lesson ?? '',
    author: c?.author ?? '', link: c?.link ?? '', publishAt: toLocal(c?.publishAt ?? null), expireAt: toLocal(c?.expireAt ?? null),
  })
  const [body, setBody] = useState<string | null>(c ? null : '')
  const [targets, setTargets] = useState<Target[]>(c?.targets ?? [])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [preview, setPreview] = useState(false)
  // النص الكامل لا يأتي مع القائمة: يُجلب عند فتح المحرر
  useEffect(() => {
    if (c) void api<{ item: { body: string } }>(`/content/${c.id}`).then((r) => setBody(r.item.body ?? '')).catch(() => setBody(''))
  }, [c])
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    if (body === null) return
    setBusy(true)
    setErr('')
    const payload = { ...f, subject: f.subject || null, lesson: f.lesson || null, link: f.link.trim() || null, body, publishAt: fromLocal(f.publishAt), expireAt: fromLocal(f.expireAt), targets }
    try {
      if (c) {
        await api(`/admin/content/${c.id}`, { method: 'PUT', body: payload })
        toast('حُفظت التعديلات.')
        onSaved(c.id)
      } else {
        const r = await api<{ id: string }>('/admin/content', { body: payload })
        toast('أُنشئت المسودة. ارفع الملفات إن وُجدت ثم انشرها.')
        onSaved(r.id)
      }
    } catch (e) {
      setErr(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="xc-editor" data-testid="xc-editor">
      <div className="xc-grid">
        <label className="field-label">العنوان<input value={f.title} onChange={set('title')} maxLength={200} required data-testid="xc-title" /></label>
        <label className="field-label">النوع
          <select value={f.type} onChange={set('type')} data-testid="xc-type">{list.types.map((t) => <option key={t} value={t}>{TYPE_LABEL[t] ?? t}</option>)}</select>
        </label>
        <label className="field-label">المادة (اختياري)
          <select value={f.subject} onChange={set('subject')} data-testid="xc-subject"><option value="">عام (بلا مادة)</option>{list.subjects.map((s) => <option key={s} value={s}>{s}</option>)}</select>
        </label>
        <label className="field-label">الدرس المرتبط (اختياري)<input value={f.lesson} onChange={set('lesson')} maxLength={200} placeholder="مثال: الوحدة الثانية – الدرس الأول" /></label>
        <label className="field-label">اسم المُعد<input value={f.author} onChange={set('author')} maxLength={80} /></label>
        <label className="field-label">رابط خارجي (اختياري، https فقط)<input value={f.link} onChange={set('link')} dir="ltr" placeholder="https://" data-testid="xc-link" /></label>
        <label className="field-label">يظهر ابتداءً من (اختياري)<input type="datetime-local" value={f.publishAt} onChange={set('publishAt')} data-testid="xc-publish-at" /></label>
        <label className="field-label">ينتهي ظهوره في (اختياري)<input type="datetime-local" value={f.expireAt} onChange={set('expireAt')} data-testid="xc-expire-at" /></label>
      </div>
      <label className="field-label">وصف قصير<textarea value={f.description} onChange={set('description')} rows={2} maxLength={1000} /></label>
      <label className="field-label">
        النص
        <small className="muted">{FORMAT_HELP[f.type] ?? GENERAL_HELP}</small>
        {body === null ? <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ تحميل النص…</p> : <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={12} dir="rtl" data-testid="xc-body" />}
      </label>
      <button className="btn btn-sm" onClick={() => setPreview(!preview)}><Eye aria-hidden="true" /> {preview ? 'إخفاء المعاينة' : 'معاينة النص'}</button>
      {preview && body !== null && <div className="xc-preview"><ContentBody type={f.type} text={body} /></div>}
      <Audience value={targets} onChange={setTargets} people={people} />
      {c && <Files c={c} onChange={() => onSaved(c.id)} />}
      {err && <p className="warn" role="alert">{err}</p>}
      <div className="row-actions">
        <button className="btn btn-primary" disabled={busy || body === null || !f.title.trim()} onClick={() => void save()} data-testid="xc-save">{busy ? <LoaderCircle className="spin" aria-hidden="true" /> : null} {c ? 'حفظ التعديلات' : 'إنشاء كمسودة'}</button>
        {onCancel && <button className="btn" onClick={onCancel}>إلغاء</button>}
      </div>
      {!c && <p className="muted small">المرفقات (ملف وغلاف) تُرفع بعد إنشاء المسودة.</p>}
    </div>
  )
}

/** اختيار الجمهور: الجميع، أو أدوار، أو مجموعات، أو مستخدمون بعينهم (مع بحث) */
function Audience({ value, onChange, people }: { value: Target[]; onChange: (t: Target[]) => void; people: People | null }) {
  const [q, setQ] = useState('')
  const has = (kind: Target['kind'], target: string) => value.some((t) => t.kind === kind && (kind === 'all' || t.target === target))
  const toggle = (kind: Target['kind'], target: string) => onChange(has(kind, target) ? value.filter((t) => !(t.kind === kind && (kind === 'all' || t.target === target))) : [...value, { kind, target: kind === 'all' ? '*' : target }])
  const users = (people?.users ?? []).filter((u) => u.role !== 'admin' && u.status !== 'archived')
  const found = q.trim() ? users.filter((u) => `${u.name} ${u.id}`.includes(q.trim())) : []
  return (
    <fieldset className="xc-audience" data-testid="xc-audience">
      <legend>من يرى هذا المحتوى؟</legend>
      <p className="muted small">إن لم تختر أحداً فلن يراه أحد حتى بعد النشر. المادة المحددة أعلاه تُحترم دائماً: من لا يملك صلاحية المادة لا يرى المحتوى ولو كان ضمن الجمهور.</p>
      <label className="check"><input type="checkbox" checked={has('all', '*')} onChange={() => toggle('all', '*')} data-testid="xc-aud-all" /> كل المستخدمين</label>
      {Object.entries(ROLE_T).map(([r, t]) => <label key={r} className="check"><input type="checkbox" checked={has('role', r)} onChange={() => toggle('role', r)} /> {t}</label>)}
      {!!people?.groups.length && (
        <div className="subj-pick">
          {people.groups.map((g) => <label key={g.id} className="check"><input type="checkbox" checked={has('group', g.id)} onChange={() => toggle('group', g.id)} /> مجموعة «{g.name}» ({g.members.length})</label>)}
        </div>
      )}
      <div className="xc-chips">
        {value.filter((t) => t.kind === 'user').map((t) => (
          <span key={t.target} className="chip">{users.find((u) => u.id === t.target)?.name ?? t.target}<button aria-label="إزالة" onClick={() => toggle('user', t.target)}><X aria-hidden="true" /></button></span>
        ))}
      </div>
      <label className="field search"><Search aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="أضف مستخدماً بعينه: ابحث بالاسم أو المعرّف" aria-label="بحث عن مستخدم" data-testid="xc-user-search" /></label>
      {!!found.length && (
        <ul className="xc-found">
          {found.slice(0, 8).map((u) => (
            <li key={u.id}><button className="btn btn-sm" onClick={() => { if (!has('user', u.id)) toggle('user', u.id); setQ('') }} data-user={u.id}>{has('user', u.id) ? '✓ ' : '+ '}{u.name} <small dir="ltr">({u.id})</small></button></li>
          ))}
        </ul>
      )}
    </fieldset>
  )
}

function Files({ c, onChange }: { c: Item; onChange: () => void }) {
  const [busy, setBusy] = useState('')
  const up = async (what: 'file' | 'cover', file: File | undefined) => {
    if (!file) return
    setBusy(what)
    try {
      await apiUpload(`/admin/content/${c.id}/${what}?name=${encodeURIComponent(file.name)}`, file)
      toast(what === 'file' ? 'رُفع الملف.' : 'رُفع الغلاف.')
      onChange()
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy('')
    }
  }
  const drop = async (what: 'file' | 'cover') => {
    if (!confirm(what === 'file' ? 'إزالة الملف المرفق؟' : 'إزالة الغلاف؟')) return
    await api(`/admin/content/${c.id}/${what}`, { method: 'DELETE' }).then(onChange, (e) => toast(errText(e)))
  }
  return (
    <fieldset className="xc-files">
      <legend><Paperclip aria-hidden="true" /> المرفقات</legend>
      <p className="muted small">الملف: PDF أو صورة أو صوت أو فيديو MP4 أو Word/PowerPoint/Excel أو نص (حتى 20 م.ب). الغلاف: صورة PNG/JPG/WebP (حتى 1 م.ب). لا يُعطى الملف إلا لمن يحق له رؤية المحتوى.</p>
      <div className="row-actions">
        {c.file ? (
          <>
            <button className="btn btn-sm" onClick={() => void openContentFile(c)}>{c.file.name}</button>
            <button className="btn btn-sm" onClick={() => void drop('file')}><Trash2 aria-hidden="true" /> إزالة الملف</button>
          </>
        ) : <span className="muted">لا ملف مرفق.</span>}
        <label className="btn btn-sm">{busy === 'file' ? <LoaderCircle className="spin" aria-hidden="true" /> : <Paperclip aria-hidden="true" />} {c.file ? 'استبدال الملف' : 'رفع ملف'}
          <input type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.mp3,.m4a,.mp4,.txt,.docx,.pptx,.xlsx" onChange={(e) => void up('file', e.target.files?.[0])} data-testid="xc-file" />
        </label>
      </div>
      <div className="row-actions">
        {c.cover ? <button className="btn btn-sm" onClick={() => void drop('cover')}><Trash2 aria-hidden="true" /> إزالة الغلاف</button> : <span className="muted">لا غلاف.</span>}
        <label className="btn btn-sm">{busy === 'cover' ? <LoaderCircle className="spin" aria-hidden="true" /> : null} {c.cover ? 'استبدال الغلاف' : 'رفع غلاف'}
          <input type="file" hidden accept=".png,.jpg,.jpeg,.webp" onChange={(e) => void up('cover', e.target.files?.[0])} />
        </label>
      </div>
    </fieldset>
  )
}

function HistoryList({ id }: { id: string }) {
  const [h, setH] = useState<Hist[] | null>(null)
  useEffect(() => void api<{ history: Hist[] }>(`/admin/content/${id}/history`).then((r) => setH(r.history)).catch(() => setH([])), [id])
  if (!h) return <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ التحميل…</p>
  return (
    <ol className="xc-history" data-testid="xc-history">
      {h.map((x) => <li key={x.id}><History aria-hidden="true" /> {fmt(x.at)} · {x.admin} · {x.action} · «{x.title}» ({STATUS[x.status] ?? x.status}، {x.bodyLen} حرفاً)</li>)}
    </ol>
  )
}

function Danger({ c, onGone }: { c: Item; onGone: () => void }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const del = async () => {
    try {
      await api(`/admin/content/${c.id}`, { method: 'DELETE', body: { confirm: typed } })
      toast('حُذف المحتوى، وبقي أثره في سجل التدقيق.')
      onGone()
    } catch (e) {
      toast(errText(e))
    }
  }
  return (
    <details className="danger-zone" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>حذف نهائي</summary>
      <p className="small">الأرشفة تكفي عادةً (تخفي المحتوى ويمكن استرجاعه). الحذف يزيل المحتوى وملفاته وتخصيصاته نهائياً، ولا يمس الدروس الأصلية ولا حسابات المستخدمين. للتأكيد اكتب المعرّف: <b dir="ltr">{c.id}</b></p>
      <div className="row-actions">
        <input value={typed} onChange={(e) => setTyped(e.target.value)} dir="ltr" aria-label="اكتب المعرّف للتأكيد" data-testid="xc-del-confirm" />
        <button className="btn btn-sm btn-danger" disabled={typed !== c.id} onClick={() => void del()} data-testid="xc-del"><Trash2 aria-hidden="true" /> حذف نهائي</button>
      </div>
    </details>
  )
}
