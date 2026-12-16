import { useEffect, useState } from 'react'
import { Eye, EyeOff, ListChecks, LoaderCircle, Plus, RefreshCw, RotateCcw, Save, Search, Trash2, X } from 'lucide-react'
import { RichText } from '../components/RichText'
import { api, ServerError } from '../services/server/account'
import { toast } from '../store/toast'
import { TYPE_LABEL, type QType } from '../services/study/qbank'

/**
 * «بنك الأسئلة» في لوحة المسؤول: استعراض وبحث وتعديل وإضافة وإخفاء وحذف (بتأكيد)،
 * والتغطية لكل مادة ودرس مع ما يحتاج معالجة، وإعداد إظهار طرق الدراسة القديمة (قابل للعكس دون إعادة بناء الموقع).
 * كل العمليات محمية على الخادم (دور المسؤول فقط) وتُسجَّل في سجل التدقيق.
 */
const SUBJECTS = ['الرياضيات', 'الفيزياء', 'الكيمياء', 'الأحياء', 'العلوم الهندسية', 'اللغة العربية', 'اللغة الإنجليزية', 'التربية الإسلامية']
interface AQ {
  id: string; q: string; answer: string; why?: string; options?: string[]; type: QType; level?: string; page?: number; kind: string; origin: string
  b: string; s: string; subject: string; status: 'active' | 'hidden' | 'deleted'; verify: string; forUser: string | null; quote?: string; edited: boolean; updated: number; updatedBy: string
}
interface CovLesson { b: string; s: string; subject: string; book: string; unit: string; lesson: string; lo: number; uo: number; hasPack: boolean; n: number; gaps: string[]; active?: number; hidden?: number; deleted?: number; flagged?: number; existing?: number; extracted?: number; admin?: number; audited?: number; corrected?: number; review?: number; auditHidden?: number }
interface Flags { legacy: boolean; exams: boolean; extra: boolean }
const ERR: Record<string, string> = { bad_type: 'اختر نوع السؤال.', answer_not_in_options: 'الإجابة يجب أن تطابق أحد الخيارات حرفياً.', bad_lesson: 'الدرس غير موجود.', bad_user: 'المستخدم غير موجود أو ليس طالباً.', confirm: 'أكّد الحذف.', bad_request: 'بيانات ناقصة أو غير صالحة.' }
const errText = (e: unknown) => (e instanceof ServerError ? ERR[e.code] ?? 'تعذّر تنفيذ العملية.' : 'تعذّر تنفيذ العملية.')
const STATUS: Record<string, string> = { active: 'ظاهر', hidden: 'مخفي', deleted: 'محذوف' }
const ORIGIN: Record<string, string> = { existing: 'موجود مسبقاً في الدرس', extracted: 'مستخرج من الشرح', admin: 'أضافه المسؤول' }
const VERIFY: Record<string, string> = { source: 'من مصدره', flagged: 'يحتاج مراجعة', admin: 'راجعه المسؤول', stale: 'لم يعد في الدرس', audited: 'دُقق ولم يظهر فيه خطأ', corrected: 'صُحح بعد التدقيق', review: 'يحتاج قرار معلم', error: 'خطأ مؤكد (مخفي)', duplicate: 'مكرر (مخفي)' }
const VERDICT: Record<string, string> = { ok: 'صحيح بعد التحقق', wording: 'صحيح ويحتاج تحسين صياغة', incomplete: 'إجابة ناقصة', sci_error: 'خطأ علمي مؤكد', calc_error: 'خطأ حسابي مؤكد', unverifiable: 'مصدر غير كافٍ للتحقق', conflict: 'تعارض بين الكتاب والمرجع العلمي', duplicate: 'تكرار غير ضروري', out_of_scope: 'خارج نطاق المنهج', human: 'يحتاج مراجعة معلم' }
interface Hist { audit: { verdict: string; note: string | null; src: string | null; round: string; at: number } | null; revisions: { rid: number; at: number; by: string; reason: string | null; src: string | null; old: Record<string, unknown>; new: Record<string, unknown> }[] }
const FIELD: Record<string, string> = { q: 'السؤال', answer: 'الإجابة', why: 'التوضيح', options: 'الخيارات', status: 'الحالة', qtype: 'النوع', page: 'الصفحة' }
const showVal = (v: unknown) => (v == null ? '—' : typeof v === 'string' ? (v.startsWith('[') ? (() => { try { return (JSON.parse(v) as string[]).join(' | ') } catch { return v } })() : v) : String(v))

/** حكم التدقيق العلمي وسجل التعديلات، مع استعادة أي نص سابق */
function AuditBox({ q, onDone }: { q: AQ; onDone: (changed: boolean) => void }) {
  const [h, setH] = useState<Hist | null>(null)
  useEffect(() => void api<Hist>(`/admin/qbank/${q.id}/history`).then(setH, () => setH({ audit: null, revisions: [] })), [q.id])
  if (!h || (!h.audit && !h.revisions.length)) return null
  const back = async (old: Record<string, unknown>) => {
    const body: Record<string, unknown> = {}
    for (const k of ['q', 'answer', 'why'] as const) if (k in old) body[k] = old[k]
    if ('options' in old) body.options = old.options ? JSON.parse(String(old.options)) : null
    if (!Object.keys(body).length) return toast('لا يوجد نص يمكن استعادته في هذا التعديل.')
    try { await api(`/admin/qbank/${q.id}`, { method: 'PUT', body }); toast('أُعيد النص السابق، وسُجّلت الاستعادة في السجل.'); onDone(true) } catch (e) { toast(errText(e)) }
  }
  return (
    <details className="small qb-audit" open={!!h.audit && h.audit.verdict !== 'ok'} data-testid="qb-e-audit">
      <summary>التدقيق العلمي{h.audit ? `: ${VERDICT[h.audit.verdict] ?? h.audit.verdict}` : ''}{h.revisions.length ? ` · ${h.revisions.length} تعديل` : ''}</summary>
      {h.audit?.note && <p><strong>الملاحظة: </strong>{h.audit.note}</p>}
      {h.audit?.src && <p><strong>مصدر التحقق: </strong>{h.audit.src}</p>}
      {h.audit && <p className="muted">تدقيق آلي بنموذج ذكاء اصطناعي ({h.audit.round})، وليس مراجعة معلم.</p>}
      {h.revisions.map((r) => (
        <div key={r.rid} className="qb-rev">
          <p className="muted">{new Date(r.at).toLocaleString('ar-EG')} · {r.by}{r.reason ? ` · ${r.reason}` : ''}{r.src ? ` · المصدر: ${r.src}` : ''}</p>
          {Object.keys(r.new).map((k) => <p key={k}><strong>{FIELD[k] ?? k}:</strong> <del>{showVal(r.old[k])}</del><br /><ins>{showVal(r.new[k])}</ins></p>)}
          <button className="btn btn-sm" onClick={() => void back(r.old)}><RotateCcw aria-hidden="true" /> استعادة النص قبل هذا التعديل</button>
        </div>
      ))}
    </details>
  )
}
const KIND: Record<string, string> = { qa: 'أسئلة وأجوبة الدرس', quiz: 'سؤال اختبار', worksheet: 'ورقة عمل', check: 'سؤال فهم في الشرح', card: 'بطاقة', term: 'مصطلح وتعريفه', law: 'قانون', mistake: 'خطأ شائع', admin: 'المسؤول' }

export function AdminQBank() {
  const [tab, setTab] = useState<'list' | 'coverage' | 'settings'>('list')
  return (
    <div className="page qb-admin xc-admin" data-testid="admin-qbank">
      <header className="page-head"><h1><ListChecks aria-hidden="true" /> بنك الأسئلة والأجوبة</h1></header>
      <p className="muted">طريقة الدراسة الظاهرة للطلاب. الأسئلة مستخرجة من محتوى الدروس الجاهز دون ذكاء اصطناعي، وكل سؤال مرتبط بدرسه وصفحته. محتوى الدروس الأصلي لم يُحذف ويبقى في «محتوى الدروس».</p>
      <div className="seg" role="tablist">
        <button role="tab" className="seg-btn" aria-selected={tab === 'list'} onClick={() => setTab('list')}>الأسئلة</button>
        <button role="tab" className="seg-btn" aria-selected={tab === 'coverage'} onClick={() => setTab('coverage')} data-testid="qb-tab-coverage">التغطية وما يحتاج معالجة</button>
        <button role="tab" className="seg-btn" aria-selected={tab === 'settings'} onClick={() => setTab('settings')} data-testid="qb-tab-settings">طرق الدراسة الظاهرة</button>
      </div>
      {tab === 'list' ? <List /> : tab === 'coverage' ? <Coverage /> : <Settings />}
    </div>
  )
}

// ===== قائمة الأسئلة =====
function List() {
  const [f, setF] = useState({ subject: '', status: '', verify: '', origin: '', text: '', b: '', s: '' })
  const [offset, setOffset] = useState(0)
  const [d, setD] = useState<{ total: number; items: AQ[] } | null>(null)
  const [err, setErr] = useState('')
  const [sel, setSel] = useState<AQ | null>(null)
  const [adding, setAdding] = useState(false)
  const [lessons, setLessons] = useState<CovLesson[]>([])
  const load = () => {
    const p = new URLSearchParams(Object.entries({ ...f, offset: String(offset) }).filter(([, v]) => v))
    api<{ total: number; items: AQ[] }>(`/admin/qbank?${p}`).then((x) => (setD(x), setErr('')), () => setErr('تعذّر التحميل.'))
  }
  useEffect(() => {
    const t = setTimeout(load, 250)
    return () => clearTimeout(t)
  }, [f, offset]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void api<{ lessons: CovLesson[] }>('/admin/qbank/coverage').then((x) => setLessons(x.lessons), () => {}), [])
  const set = (k: keyof typeof f, v: string) => (setOffset(0), setF((x) => ({ ...x, [k]: v, ...(k === 'subject' ? { b: '', s: '' } : {}) })))
  const subjLessons = lessons.filter((l) => l.subject === f.subject && l.hasPack)
  return (
    <>
      <div className="xc-filters">
        <label className="field-label">المادة<select value={f.subject} onChange={(e) => set('subject', e.target.value)} data-testid="qb-f-subject"><option value="">الكل</option>{SUBJECTS.map((s) => <option key={s}>{s}</option>)}</select></label>
        {f.subject && (
          <label className="field-label">الدرس
            <select value={f.b ? `${f.b}|${f.s}` : ''} onChange={(e) => { const [b, s] = e.target.value.split('|'); setOffset(0); setF((x) => ({ ...x, b: b ?? '', s: s ?? '' })) }} data-testid="qb-f-lesson">
              <option value="">كل الدروس</option>
              {subjLessons.map((l) => <option key={`${l.b}|${l.s}`} value={`${l.b}|${l.s}`}>{l.book} · {l.lesson} ({l.n})</option>)}
            </select>
          </label>
        )}
        <label className="field-label">الحالة<select value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">ظاهر ومخفي</option><option value="active">ظاهر</option><option value="hidden">مخفي</option><option value="deleted">محذوف</option></select></label>
        <label className="field-label">التحقق<select value={f.verify} onChange={(e) => set('verify', e.target.value)}><option value="">الكل</option>{Object.entries(VERIFY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="field-label">المصدر<select value={f.origin} onChange={(e) => set('origin', e.target.value)}><option value="">الكل</option>{Object.entries(ORIGIN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="field-label search">بحث في السؤال والإجابة<input type="search" value={f.text} onChange={(e) => set('text', e.target.value)} data-testid="qb-f-text" /></label>
      </div>
      <div className="row-actions">
        <button className="btn btn-primary" onClick={() => (setAdding(true), setSel(null))} data-testid="qb-add"><Plus aria-hidden="true" /> سؤال جديد</button>
        <button className="btn" onClick={load}><RefreshCw aria-hidden="true" /> تحديث</button>
        {d && <span className="muted" role="status">{d.total.toLocaleString('ar-EG')} سؤالاً</span>}
      </div>
      {err && <p className="warn">{err}</p>}
      {adding && <Editor lessons={lessons} preset={f.b ? { b: f.b, s: f.s } : undefined} onDone={(ok) => (setAdding(false), ok && load())} />}
      {sel && <Editor key={sel.id} q={sel} lessons={lessons} onDone={(ok) => (setSel(null), ok && load())} />}
      {!d ? <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ التحميل…</p> : (
        <div className="table-wrap">
          <table className="admin-table qb-table" data-testid="qb-table">
            <thead><tr><th>السؤال</th><th>النوع</th><th>الدرس</th><th>ص</th><th>الحالة</th><th>المصدر</th></tr></thead>
            <tbody>
              {d.items.map((x) => {
                const l = lessons.find((y) => y.b === x.b && y.s === x.s)
                return (
                  <tr key={x.id} data-status={x.status} onClick={() => (setSel(x), setAdding(false))} className="clickable" data-testid="qb-row">
                    <td><span className="qb-clamp">{x.q}</span>{x.forUser && <small className="muted"> · خاص بـ {x.forUser}</small>}</td>
                    <td>{TYPE_LABEL[x.type] ?? x.type}</td>
                    <td><small>{x.subject} · {l?.lesson ?? x.s}</small></td>
                    <td>{x.page ?? '—'}</td>
                    <td>{STATUS[x.status]}{x.verify !== 'source' ? ` · ${VERIFY[x.verify] ?? x.verify}` : ''}</td>
                    <td><small>{ORIGIN[x.origin]} · {KIND[x.kind] ?? x.kind}</small></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {d.total > 50 && (
            <div className="row-actions">
              <button className="btn btn-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>السابق</button>
              <span>{Math.floor(offset / 50) + 1} / {Math.ceil(d.total / 50)}</span>
              <button className="btn btn-sm" disabled={offset + 50 >= d.total} onClick={() => setOffset(offset + 50)}>التالي</button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

// ===== التحرير والإضافة =====
const TYPES = Object.keys(TYPE_LABEL) as QType[]
function Editor({ q, lessons, preset, onDone }: { q?: AQ; lessons: CovLesson[]; preset?: { b: string; s: string }; onDone: (changed: boolean) => void }) {
  const [v, setV] = useState({
    q: q?.q ?? '', answer: q?.answer ?? '', why: q?.why ?? '', type: (q?.type ?? 'short') as QType, level: q?.level ?? '',
    options: (q?.options ?? []).join('\n'), page: q?.page ? String(q.page) : '', lesson: q ? `${q.b}|${q.s}` : preset ? `${preset.b}|${preset.s}` : '', forUser: q?.forUser ?? '',
  })
  const [users, setUsers] = useState<{ id: string; name: string; role: string }[]>([])
  const [subject, setSubject] = useState(q?.subject ?? lessons.find((l) => `${l.b}|${l.s}` === v.lesson)?.subject ?? '')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const [confirm, setConfirm] = useState('')
  useEffect(() => void api<{ users: { id: string; name: string; role: string }[] }>('/admin/users').then((x) => setUsers(x.users.filter((u) => u.role === 'student' || u.role === 'demo')), () => {}), [])
  const closed = v.type === 'mcq' || v.type === 'tf'
  const body = () => {
    const [b, s] = v.lesson.split('|')
    return {
      q: v.q, answer: v.answer, why: v.why.trim() || null, type: v.type, level: v.level || null,
      options: closed ? v.options.split('\n').map((x) => x.trim()).filter(Boolean) : null,
      page: v.page ? Number(v.page) : null, b, s, forUser: v.forUser || null,
    }
  }
  const save = async () => {
    setBusy(true)
    try {
      if (q) await api(`/admin/qbank/${q.id}`, { method: 'PUT', body: body() })
      else await api('/admin/qbank', { body: body() })
      toast(q ? 'حُفظ التعديل.' : 'أُضيف السؤال.')
      onDone(true)
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const status = async (st: 'active' | 'hidden') => {
    try {
      await api(`/admin/qbank/${q!.id}/status`, { body: { status: st } })
      toast(st === 'active' ? 'أصبح السؤال ظاهراً للطلاب.' : 'أُخفي السؤال مؤقتاً.')
      onDone(true)
    } catch (e) { toast(errText(e)) }
  }
  const remove = async () => {
    try {
      await api(`/admin/qbank/${q!.id}`, { method: 'DELETE', body: { confirm: true } })
      toast('حُذف السؤال من البنك.')
      onDone(true)
    } catch (e) { toast(errText(e)) }
  }
  const restore = async () => {
    try {
      await api(`/admin/qbank/${q!.id}/restore`, { body: {} })
      toast('أُعيد السؤال (مخفياً). أظهره بعد مراجعته.')
      onDone(true)
    } catch (e) { toast(errText(e)) }
  }
  const lessonList = lessons.filter((l) => l.subject === subject)
  return (
    <section className="qb-panel qb-editor" aria-label={q ? 'تعديل سؤال' : 'سؤال جديد'} data-testid="qb-editor">
      <div className="row-actions"><h2 className="grow">{q ? 'تعديل السؤال' : 'سؤال جديد'}</h2><button className="icon-btn" onClick={() => onDone(false)} aria-label="إغلاق"><X aria-hidden="true" /></button></div>
      {q && <p className="muted small">{ORIGIN[q.origin]} · {KIND[q.kind] ?? q.kind} · {STATUS[q.status]} · {VERIFY[q.verify] ?? q.verify} · آخر تعديل: {new Date(q.updated).toLocaleString('ar-EG')} ({q.updatedBy}) · <span className="mono">{q.id}</span></p>}
      {q && <AuditBox q={q} onDone={onDone} />}
      {q?.quote && <details className="small"><summary>نص المصدر في الكتاب (مقتطف قد يكون من نص مصوَّر)</summary><p>{q.quote}</p></details>}
      <div className="qb-form">
        <label className="field-label">المادة<select value={subject} onChange={(e) => (setSubject(e.target.value), setV((x) => ({ ...x, lesson: '' })))}><option value="">اختر</option>{SUBJECTS.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="field-label">الدرس (المصدر الأصلي)<select value={v.lesson} onChange={(e) => setV((x) => ({ ...x, lesson: e.target.value }))} data-testid="qb-e-lesson"><option value="">اختر الدرس</option>{lessonList.map((l) => <option key={`${l.b}|${l.s}`} value={`${l.b}|${l.s}`}>{l.book} · {l.unit} · {l.lesson}</option>)}</select></label>
        <label className="field-label">الصفحة في الكتاب<input inputMode="numeric" value={v.page} onChange={(e) => setV((x) => ({ ...x, page: e.target.value.replace(/\D/g, '') }))} /></label>
        <label className="field-label">النوع<select value={v.type} onChange={(e) => setV((x) => ({ ...x, type: e.target.value as QType, options: e.target.value === 'tf' && !x.options ? 'صح\nخطأ' : x.options }))} data-testid="qb-e-type">{TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></label>
        <label className="field-label">الصعوبة<select value={v.level} onChange={(e) => setV((x) => ({ ...x, level: e.target.value }))}><option value="">غير محددة</option><option value="easy">سهل</option><option value="medium">متوسط</option><option value="hard">صعب</option></select></label>
        <label className="field-label">لطالب محدد (اختياري)<select value={v.forUser} onChange={(e) => setV((x) => ({ ...x, forUser: e.target.value }))} data-testid="qb-e-user"><option value="">كل من يدرس هذا الدرس</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.id})</option>)}</select></label>
      </div>
      <label className="field-label">نص السؤال<textarea rows={3} value={v.q} onChange={(e) => setV((x) => ({ ...x, q: e.target.value }))} data-testid="qb-e-q" /></label>
      {closed && <label className="field-label">الخيارات (كل خيار في سطر)<textarea rows={4} value={v.options} onChange={(e) => setV((x) => ({ ...x, options: e.target.value }))} /><small>الإجابة يجب أن تطابق أحد الخيارات حرفياً.</small></label>}
      <label className="field-label">الإجابة النموذجية<textarea rows={6} value={v.answer} onChange={(e) => setV((x) => ({ ...x, answer: e.target.value }))} data-testid="qb-e-answer" /><small>للمسائل: اكتب الخطوات كاملة (المعطيات، القانون، التعويض، الناتج). المعادلات بين علامتي `…`.</small></label>
      <label className="field-label">التوضيح (اختياري)<textarea rows={2} value={v.why} onChange={(e) => setV((x) => ({ ...x, why: e.target.value }))} /></label>
      <div className="row-actions">
        <button className="btn btn-primary" disabled={busy || !v.q.trim() || !v.answer.trim() || !v.lesson} onClick={() => void save()} data-testid="qb-e-save"><Save aria-hidden="true" /> {q ? 'حفظ التعديل' : 'إضافة السؤال'}</button>
        <button className="btn" onClick={() => setPreview(!preview)}><Eye aria-hidden="true" /> {preview ? 'إخفاء المعاينة' : 'معاينة'}</button>
        {q && q.status === 'active' && <button className="btn" onClick={() => void status('hidden')} data-testid="qb-e-hide"><EyeOff aria-hidden="true" /> إخفاء مؤقت</button>}
        {q && q.status === 'hidden' && <button className="btn" onClick={() => void status('active')} data-testid="qb-e-show"><Eye aria-hidden="true" /> {q.verify === 'flagged' ? 'اعتماد وإظهار' : 'إظهار'}</button>}
        {q && q.status === 'deleted' && <button className="btn" onClick={() => void restore()}><RotateCcw aria-hidden="true" /> استعادة</button>}
      </div>
      {preview && (
        <div className="qb-card qb-preview" aria-label="معاينة كما يراها الطالب">
          <span className="qb-type">{TYPE_LABEL[v.type]}</span>
          <div className="qb-q"><RichText text={v.q || '…'} /></div>
          {closed && <ul className="qb-opt-list">{v.options.split('\n').filter(Boolean).map((o) => <li key={o} data-right={o.trim() === v.answer.trim() || undefined}>{o}</li>)}</ul>}
          <div className="qb-answer"><h3>الإجابة النموذجية</h3><RichText text={v.answer || '…'} />{v.why && <div className="qb-why"><strong>التوضيح: </strong><RichText text={v.why} /></div>}</div>
        </div>
      )}
      {q && q.status !== 'deleted' && (
        <details className="danger-zone">
          <summary><Trash2 aria-hidden="true" /> حذف السؤال من البنك</summary>
          <p className="small">{q.origin === 'admin' ? 'يُحذف السؤال نهائياً (مع تقييمات الطلاب له)، وتبقى نسخته في سجل التدقيق.' : 'يُعلَّم السؤال محذوفاً فلا يظهر لأحد ولا يعود عند إعادة الاستخراج. محتوى الدرس الأصلي لا يتغير، ويمكن استعادته.'}</p>
          <label className="check"><input type="checkbox" checked={confirm === 'yes'} onChange={(e) => setConfirm(e.target.checked ? 'yes' : '')} data-testid="qb-e-confirm" /> نعم، أريد حذف هذا السؤال</label>
          <button className="btn btn-danger" disabled={confirm !== 'yes'} onClick={() => void remove()} data-testid="qb-e-delete"><Trash2 aria-hidden="true" /> حذف</button>
        </details>
      )}
    </section>
  )
}

// ===== التغطية =====
function Coverage() {
  const [d, setD] = useState<CovLesson[] | null>(null)
  const [only, setOnly] = useState(false)
  const [q, setQ] = useState('')
  useEffect(() => void api<{ lessons: CovLesson[] }>('/admin/qbank/coverage').then((x) => setD(x.lessons), () => setD([])), [])
  if (!d) return <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ التحميل…</p>
  const bySub = SUBJECTS.map((s) => {
    const ls = d.filter((l) => l.subject === s)
    return { s, lessons: ls.length, covered: ls.filter((l) => l.n > 0).length, n: ls.reduce((a, l) => a + l.n, 0), existing: ls.reduce((a, l) => a + (l.existing ?? 0), 0), extracted: ls.reduce((a, l) => a + (l.extracted ?? 0), 0), admin: ls.reduce((a, l) => a + (l.admin ?? 0), 0), gaps: ls.filter((l) => l.gaps.length).length }
  }).filter((x) => x.lessons)
  const shown = d.filter((l) => (!only || l.gaps.length || !l.n) && (!q.trim() || `${l.subject} ${l.book} ${l.unit} ${l.lesson}`.includes(q.trim())))
  return (
    <>
      <div className="table-wrap">
        <table className="admin-table" data-testid="qb-coverage">
          <thead><tr><th>المادة</th><th>الدروس المغطاة</th><th>الأسئلة الظاهرة</th><th>موجودة مسبقاً</th><th>مستخرجة</th><th>من المسؤول</th><th>دروس تحتاج معالجة</th></tr></thead>
          <tbody>
            {bySub.map((x) => (
              <tr key={x.s}><td>{x.s}</td><td>{x.covered} من {x.lessons} ({Math.round((x.covered / x.lessons) * 100)}٪)</td><td>{x.n}</td><td>{x.existing}</td><td>{x.extracted}</td><td>{x.admin}</td><td>{x.gaps}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row-actions">
        <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> ما يحتاج معالجة فقط</label>
        <label className="field-label search"><span className="sr-only">بحث</span><input type="search" placeholder="ابحث عن درس" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <Search aria-hidden="true" />
      </div>
      <div className="table-wrap">
        <table className="admin-table">
          <thead><tr><th>الدرس</th><th>ظاهرة</th><th>مخفية</th><th>محذوفة</th><th>التدقيق العلمي</th><th>ملاحظات</th></tr></thead>
          <tbody>
            {shown.map((l) => (
              <tr key={`${l.b}|${l.s}`}>
                <td><strong>{l.lesson}</strong><br /><small className="muted">{l.subject} · {l.book} · {l.unit}</small></td>
                <td>{l.n}</td><td>{l.hidden ?? 0}</td><td>{l.deleted ?? 0}</td>
                <td><small>{l.audited || l.corrected || l.review || l.auditHidden ? `سليم ${l.audited ?? 0} · مصحح ${l.corrected ?? 0} · لقرار معلم ${l.review ?? 0} · أُخفي ${l.auditHidden ?? 0}` : '—'}</small></td>
                <td>{l.gaps.length ? <ul className="small">{l.gaps.map((g) => <li key={g}>{g}</li>)}</ul> : <small className="muted">لا ملاحظات</small>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

// ===== الإعداد: طرق الدراسة الظاهرة للطلاب =====
function Settings() {
  const [f, setF] = useState<Flags | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => void api<{ flags: Flags }>('/admin/flags').then((x) => setF(x.flags), () => {}), [])
  if (!f) return <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ التحميل…</p>
  const put = async (k: keyof Flags, v: boolean) => {
    setBusy(true)
    try {
      const r = await api<{ flags: Flags }>('/admin/flags', { method: 'PUT', body: { [k]: v } })
      setF(r.flags)
      toast('حُفظ. يظهر التغيير للطلاب عند فتح الموقع أو العودة إليه.')
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="qb-panel" aria-label="طرق الدراسة الظاهرة">
      <p>الدراسة بالأسئلة والأجوبة هي الطريقة الظاهرة للطلاب. الطرق القديمة (الشرح والملخصات والخرائط الذهنية والبطاقات وأوراق العمل والمدرس الذكي والخطة) <b>مخفية فقط</b>: محتواها وبياناتها وتقدم الطلاب فيها محفوظة كما هي، ويمكن إعادة إظهارها هنا دون إعادة بناء الموقع.</p>
      <label className="check"><input type="checkbox" checked={f.legacy} disabled={busy} onChange={(e) => void put('legacy', e.target.checked)} data-testid="flag-legacy" /> إظهار طرق الدراسة القديمة للطلاب (الشرح، الملخصات، الخرائط، البطاقات، أوراق العمل، المدرس الذكي، الخطة، الكتب)</label>
      <label className="check"><input type="checkbox" checked={f.exams} disabled={busy} onChange={(e) => void put('exams', e.target.checked)} data-testid="flag-exams" /> إظهار صفحة «الامتحانات» (أوراق الشهادة السابقة وحلولها التدريبية)</label>
      <label className="check"><input type="checkbox" checked={f.extra} disabled={busy} onChange={(e) => void put('extra', e.target.checked)} data-testid="flag-extra" /> إظهار «المحتوى الإضافي» الذي تنشره من لوحتك</label>
    </section>
  )
}
