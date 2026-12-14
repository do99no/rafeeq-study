import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Archive, Copy, KeyRound, LoaderCircle, Plus, Power, RefreshCw, Search, ShieldOff, Trash2, UserCog, Users } from 'lucide-react'
import { dur } from '../components/admin/Charts'
import { num } from '../lib/format'
import { api, newSecret, ServerError } from '../services/server/account'
import { toast } from '../store/toast'
import { strongPassword } from './AdminDemo'

interface U {
  id: string; role: string; name: string; ready: boolean; kind: 'core' | 'tester' | 'demo' | 'custom'; protected: boolean
  status: 'active' | 'disabled' | 'archived' | null; mustChange: boolean; note: string
  subjects: string[] | null; defaultSubjects: string[]; created: number; pwAt: number | null; lockedUntil: number | null
  lastLogin: number | null; logins: number; lastSeen: number | null; sessions: number; study7: number; groups: string[]
}
interface G { id: string; name: string; created: number; members: string[] }
interface Data { subjects: string[]; groups: G[]; users: U[] }
interface Detail { log: { login_at: number; logout_at: number | null; last_seen: number; end_reason: string | null }[]; days: { day: string; ms: number }[]; subjects: { subject: string; ms: number }[]; docs: number; docsSize: number; events: { type: string; n: number }[] }
interface AuditRow { id: number; at: number; admin_id: string; action: string; target: string | null; detail: string | null }

const TZ = 'Africa/Cairo'
const fmt = (ms?: number | null) => (ms ? new Date(ms).toLocaleString('ar-EG', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—')
const ROLE: Record<string, string> = { admin: 'مسؤول', student: 'طالب', demo: 'عرض تجريبي' }
const STATUS: Record<string, string> = { active: 'نشط', disabled: 'معطّل', archived: 'مؤرشف' }
const KIND: Record<string, string> = { core: 'حساب أساسي', tester: 'حساب تجربة', demo: 'حساب العرض', custom: 'أضافه المسؤول' }
const ERR: Record<string, string> = {
  bad_id: 'اسم المستخدم غير صالح أو محجوز (أحرف إنجليزية صغيرة وأرقام و _ و - من 3 إلى 32، ويبدأ بحرف).', exists: 'اسم المستخدم مستخدم من قبل.', protected: 'هذا الحساب محمي من هذه العملية.',
  last_admin: 'لا يمكن ذلك: هذا آخر مسؤول نشط.', self: 'لا يمكنك تطبيق هذه العملية على حسابك نفسه.', archive_first: 'أرشف الحساب أولاً ثم احذفه.', confirm: 'اكتب اسم المستخدم كما هو للتأكيد.',
}
const errText = (e: unknown) => (e instanceof ServerError ? ERR[e.code] ?? 'تعذّر تنفيذ العملية.' : 'تعذّر تنفيذ العملية.')
const ACTION: Record<string, string> = {
  'user:create': 'إنشاء حساب', 'user:update': 'تعديل حساب', 'user:active': 'تفعيل حساب', 'user:disabled': 'تعطيل حساب', 'user:archived': 'أرشفة حساب', 'user:password-reset': 'إعادة تعيين كلمة المرور',
  'user:revoke': 'إبطال الجلسات', 'user:delete': 'حذف حساب', 'group:create': 'إنشاء مجموعة', 'group:update': 'تعديل مجموعة', 'group:delete': 'حذف مجموعة',
}
const actionText = (a: string) => ACTION[a] ?? (a.startsWith('content:') ? `محتوى إضافي: ${a.slice(8)}` : a)

function Secret({ pw, onDone }: { pw: string; onDone: () => void }) {
  return (
    <div className="demo-secret" role="status" data-testid="user-secret">
      <p><b>كلمة المرور المؤقتة (تظهر مرة واحدة فقط ولا تُحفظ في أي مكان):</b></p>
      <p dir="ltr" className="mono big">{pw}</p>
      <div className="row-actions">
        <button className="btn btn-sm" onClick={() => void navigator.clipboard?.writeText(pw).then(() => toast('نُسخت كلمة المرور.'))}><Copy aria-hidden="true" /> نسخ</button>
        <button className="btn btn-sm" onClick={onDone}>أخفيتها، تم</button>
      </div>
    </div>
  )
}

function SubjectsPick({ all, value, onChange }: { all: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="subj-pick">
      {all.map((s) => (
        <label key={s} className="check"><input type="checkbox" checked={value.includes(s)} onChange={(e) => onChange(e.target.checked ? [...value, s] : value.filter((x) => x !== s))} /> {s}</label>
      ))}
    </div>
  )
}

/** «إدارة المستخدمين»: للمسؤول وحده، وكل عملية يتحقق منها الخادم */
export function AdminUsers() {
  const [d, setD] = useState<Data | null>(null)
  const [err, setErr] = useState('')
  const [tab, setTab] = useState<'users' | 'groups' | 'audit'>('users')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [secret, setSecret] = useState('')
  const load = () => api<Data>('/admin/users').then((x) => (setD(x), setErr(''))).catch(() => setErr('تعذّر تحميل الحسابات.'))
  useEffect(() => void load(), [])
  const shown = useMemo(() => (d?.users ?? []).filter((u) => !q.trim() || `${u.name} ${u.id} ${ROLE[u.role]}`.includes(q.trim())), [d, q])
  if (!d) return <div className="page">{err ? <p className="warn">{err}</p> : <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ التحميل…</p>}</div>
  const user = d.users.find((u) => u.id === sel)
  return (
    <div className="page users-admin" data-testid="admin-users">
      <header className="page-head">
        <h1><UserCog aria-hidden="true" /> إدارة المستخدمين</h1>
        <button className="btn btn-sm" onClick={() => void load()}><RefreshCw aria-hidden="true" /> تحديث</button>
      </header>
      <p className="muted">كل صلاحية هنا يفرضها الخادم: الحساب المعطّل أو المؤرشف يُرفض دخوله وتسقط جلساته فوراً، والمواد غير المسموحة لا تصل إلى صاحبها من أي مسار. كلمات المرور تُنشأ في متصفحك ولا تصل إلى الخادم ولا تُسجَّل.</p>
      <div className="seg" role="tablist">
        {(['users', 'groups', 'audit'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className="seg-btn" onClick={() => setTab(t)}>{t === 'users' ? 'الحسابات' : t === 'groups' ? 'المجموعات' : 'سجل التدقيق'}</button>)}
      </div>
      {err && <p className="warn" role="alert">{err}</p>}
      {secret && <Secret pw={secret} onDone={() => setSecret('')} />}
      {tab === 'users' && (
        <>
          <div className="row-actions">
            <label className="field search"><Search aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالاسم أو المعرّف أو الدور" aria-label="بحث في الحسابات" /></label>
            <button className="btn btn-primary" data-testid="user-add" onClick={() => setAdding(!adding)}><Plus aria-hidden="true" /> إضافة مستخدم</button>
          </div>
          {adding && <AddUser subjects={d.subjects} onDone={(pw) => { setAdding(false); setSecret(pw); void load() }} />}
          <div className="table-wrap">
            <table className="admin-table" data-testid="users-table">
              <thead><tr><th>الاسم</th><th>المعرّف</th><th>الدور</th><th>الحالة</th><th>آخر دخول</th><th>آخر نشاط</th><th>دراسة ٧ أيام</th><th></th></tr></thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id} data-user={u.id} aria-selected={sel === u.id}>
                    <td><strong>{u.name}</strong><br /><small className="muted">{KIND[u.kind]}</small></td>
                    <td dir="ltr">{u.id}</td>
                    <td>{ROLE[u.role] ?? u.role}</td>
                    <td>{u.status ? STATUS[u.status] : '—'}{u.mustChange ? ' · ينتظر تغيير كلمة المرور' : ''}{!u.ready ? ' · بلا كلمة مرور' : ''}</td>
                    <td>{fmt(u.lastLogin)}</td>
                    <td>{fmt(u.lastSeen)}</td>
                    <td>{u.role === 'admin' ? '—' : dur(u.study7)}</td>
                    <td><button className="btn btn-sm" onClick={() => setSel(sel === u.id ? null : u.id)}>{sel === u.id ? 'إغلاق' : 'إدارة'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {user && <UserPanel key={user.id} u={user} data={d} onChange={load} onSecret={setSecret} onGone={() => { setSel(null); void load() }} />}
        </>
      )}
      {tab === 'groups' && <Groups data={d} onChange={load} />}
      {tab === 'audit' && <Audit />}
    </div>
  )
}

function AddUser({ subjects, onDone }: { subjects: string[]; onDone: (pw: string) => void }) {
  const [name, setName] = useState('')
  const [id, setId] = useState('')
  const [role, setRole] = useState('student')
  const [subs, setSubs] = useState<string[]>(subjects)
  const [must, setMust] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const pw = strongPassword()
      await api('/admin/users', { body: { id: id.trim(), name: name.trim(), role, subjects: role === 'admin' ? undefined : subs, mustChange: must, ...(await newSecret(pw)) } })
      toast('أُنشئ الحساب.')
      onDone(pw)
    } catch (x) {
      setErr(errText(x))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="panel form" onSubmit={submit} data-testid="user-add-form">
      <h2>مستخدم جديد</h2>
      <label className="field"><span>اسم العرض</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} /></label>
      <label className="field"><span>اسم المستخدم (للدخول، فريد)</span><input dir="ltr" value={id} onChange={(e) => setId(e.target.value.toLowerCase())} required pattern="[a-z][a-z0-9_\-]{2,31}" /></label>
      <label className="field"><span>الدور</span><select value={role} onChange={(e) => setRole(e.target.value)}><option value="student">طالب</option><option value="admin">مسؤول</option></select></label>
      {role === 'admin' && <p className="warn">المسؤول يرى بيانات كل الطلاب ويدير الحسابات والمحتوى. أنشئ هذا الدور فقط لمن تثق به.</p>}
      {role !== 'admin' && <><p className="field-label">المواد المسموحة</p><SubjectsPick all={subjects} value={subs} onChange={setSubs} /></>}
      <label className="check"><input type="checkbox" checked={must} onChange={(e) => setMust(e.target.checked)} /> إجبار المستخدم على تغيير كلمة المرور عند أول دخول</label>
      <p className="muted">تُنشأ كلمة مرور مؤقتة قوية تظهر لك مرة واحدة بعد الحفظ؛ أعطها لصاحب الحساب بنفسك.</p>
      {err && <p className="warn" role="alert">{err}</p>}
      <button className="btn btn-primary" disabled={busy || (role !== 'admin' && !subs.length)}>{busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Plus aria-hidden="true" />} إنشاء الحساب</button>
    </form>
  )
}

function UserPanel({ u, data, onChange, onSecret, onGone }: { u: U; data: Data; onChange: () => Promise<unknown>; onSecret: (pw: string) => void; onGone: () => void }) {
  const [det, setDet] = useState<Detail | null>(null)
  const [log, setLog] = useState<AuditRow[]>([])
  const [name, setName] = useState(u.name)
  const [role, setRole] = useState(u.role)
  const [custom, setCustom] = useState(!!u.subjects)
  const [subs, setSubs] = useState<string[]>(u.subjects ?? u.defaultSubjects)
  const [groups, setGroups] = useState<string[]>(u.groups)
  const [must, setMust] = useState(true)
  const [confirmId, setConfirmId] = useState('')
  const [purge, setPurge] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    void api<Detail>(`/admin/users/${u.id}`).then(setDet).catch(() => {})
    void api<{ log: AuditRow[] }>(`/admin/audit?target=${encodeURIComponent(u.id)}`).then((r) => setLog(r.log)).catch(() => {})
  }, [u.id])
  const run = async (f: () => Promise<unknown>, done: string) => {
    setBusy(true)
    setErr('')
    try {
      await f()
      toast(done)
      await onChange()
    } catch (x) {
      setErr(errText(x))
    } finally {
      setBusy(false)
    }
  }
  const save = () => run(() => api(`/admin/users/${u.id}`, { method: 'PATCH', body: { name, ...(role !== u.role ? { role } : {}), ...(u.role !== 'admin' && u.role !== 'demo' ? { subjects: custom ? subs : null } : {}), groups } }), 'حُفظت التعديلات.')
  const status = (s: string, done: string) => run(() => api(`/admin/users/${u.id}/status`, { body: { status: s } }), done)
  const reset = () => run(async () => { const pw = strongPassword(); await api(`/admin/users/${u.id}/password`, { body: { ...(await newSecret(pw)), mustChange: must } }); onSecret(pw) }, 'أُعيد تعيين كلمة المرور وأُنهيت جلسات الحساب.')
  const remove = () => run(async () => { await api(`/admin/users/${u.id}`, { method: 'DELETE', body: { confirm: confirmId, purge } }); onGone() }, 'حُذف الحساب (بقيت نسخة احتياطية من بياناته ٣٠ يوماً).')
  const studied = det?.days.reduce((s, x) => s + x.ms, 0) ?? 0
  return (
    <section className="panel user-panel" data-testid="user-panel" aria-label={`إدارة ${u.name}`}>
      <h2>{u.name} <small dir="ltr" className="muted">({u.id})</small></h2>
      <p className="muted">{KIND[u.kind]} · أُنشئ {fmt(u.created)} · آخر تغيير لكلمة المرور {fmt(u.pwAt)} · مرات الدخول {num(u.logins)} · جلسات نشطة {num(u.sessions)}{u.lockedUntil ? ` · الدخول موقوف مؤقتاً حتى ${fmt(u.lockedUntil)}` : ''}</p>
      {u.role === 'demo' && <p className="muted">حساب العرض يُدار من قسم «حساب العرض».</p>}
      {err && <p className="warn" role="alert">{err}</p>}
      {u.role !== 'demo' && (
        <>
          <div className="form">
            <label className="field"><span>اسم العرض</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></label>
            <label className="field"><span>الدور</span><select value={role} disabled={u.protected} onChange={(e) => setRole(e.target.value)}><option value="student">طالب</option><option value="admin">مسؤول</option></select></label>
            {u.protected && <p className="muted">دور هذا الحساب ثابت (حساب أساسي).</p>}
            {u.role !== 'admin' && (
              <>
                <label className="check"><input type="checkbox" checked={custom} data-testid="subjects-custom" onChange={(e) => setCustom(e.target.checked)} /> تحديد المواد المسموحة يدوياً</label>
                {custom ? <SubjectsPick all={data.subjects} value={subs} onChange={setSubs} /> : <p className="muted">القاعدة الأصلية: {u.defaultSubjects.join('، ')}</p>}
              </>
            )}
            {data.groups.length > 0 && <><p className="field-label">المجموعات</p><div className="subj-pick">{data.groups.map((g) => <label key={g.id} className="check"><input type="checkbox" checked={groups.includes(g.id)} onChange={(e) => setGroups(e.target.checked ? [...groups, g.id] : groups.filter((x) => x !== g.id))} /> {g.name}</label>)}</div></>}
            <button className="btn btn-primary" data-testid="user-save" disabled={busy || (custom && !subs.length)} onClick={() => void save()}>حفظ التعديلات</button>
          </div>
          <div className="row-actions">
            {u.status !== 'active' && <button className="btn" data-testid="user-activate" disabled={busy} onClick={() => void status('active', 'فُعّل الحساب.')}><Power aria-hidden="true" /> تفعيل</button>}
            {u.status === 'active' && <button className="btn btn-danger" data-testid="user-disable" disabled={busy} onClick={() => void status('disabled', 'عُطّل الحساب وأُنهيت جلساته.')}><Power aria-hidden="true" /> تعطيل</button>}
            {u.status !== 'archived' && <button className="btn" disabled={busy} onClick={() => void status('archived', 'أُرشف الحساب.')}><Archive aria-hidden="true" /> أرشفة</button>}
            <button className="btn" data-testid="user-revoke" disabled={busy || !u.sessions} onClick={() => void run(() => api(`/admin/users/${u.id}/revoke`, { body: {} }), 'أُبطلت كل الجلسات.')}><ShieldOff aria-hidden="true" /> إبطال كل الجلسات</button>
          </div>
          <div className="row-actions">
            <button className="btn" data-testid="user-reset" disabled={busy} onClick={() => void reset()}><KeyRound aria-hidden="true" /> إعادة تعيين كلمة المرور</button>
            <label className="check"><input type="checkbox" checked={must} onChange={(e) => setMust(e.target.checked)} /> يغيّرها عند أول دخول</label>
          </div>
        </>
      )}
      <h3>ملخص الاستخدام</h3>
      {!det ? <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /></p> : (
        <ul className="demo-facts">
          <li>وقت الدراسة في آخر ١٤ يوماً: <b>{dur(studied)}</b> ({num(det.days.length)} يوماً فيه دراسة)</li>
          <li>حسب المادة (٣٠ يوماً): {det.subjects.length ? det.subjects.map((s) => `${s.subject || 'بلا مادة'} ${dur(s.ms)}`).join('، ') : '—'}</li>
          <li>النشاط التعليمي (٣٠ يوماً): {det.events.length ? det.events.slice(0, 8).map((e) => `${e.type} ×${num(e.n)}`).join('، ') : '—'}</li>
          <li>البيانات المحفوظة: {num(det.docs)} ملف ({num(Math.round(det.docsSize / 1024))} ك.ب)</li>
        </ul>
      )}
      {!!det?.log.length && (
        <div className="table-wrap"><table className="admin-table"><thead><tr><th>الدخول</th><th>آخر ظهور</th><th>الخروج</th></tr></thead>
          <tbody>{det.log.map((l, i) => <tr key={i}><td>{fmt(l.login_at)}</td><td>{fmt(l.last_seen)}</td><td>{l.logout_at ? `${fmt(l.logout_at)} (${l.end_reason ?? ''})` : '—'}</td></tr>)}</tbody></table></div>
      )}
      {!!log.length && <><h3>سجل العمليات على هذا الحساب</h3><ul className="act-audit">{log.slice(0, 20).map((a) => <li key={a.id}>{fmt(a.at)} — {actionText(a.action)} ({a.admin_id})</li>)}</ul></>}
      {!u.protected && u.kind !== 'tester' && (
        <details className="danger-zone">
          <summary><Trash2 aria-hidden="true" /> حذف الحساب</summary>
          <p className="muted">يُحذف الحساب فقط بعد أرشفته. تُحفظ نسخة احتياطية من بياناته ٣٠ يوماً. السجلات التعليمية تبقى ما لم تختر المسح النهائي.</p>
          {u.status !== 'archived' ? <p className="warn">أرشف الحساب أولاً.</p> : (
            <>
              <label className="field"><span>اكتب اسم المستخدم للتأكيد: <b dir="ltr">{u.id}</b></span><input dir="ltr" value={confirmId} onChange={(e) => setConfirmId(e.target.value)} /></label>
              <label className="check"><input type="checkbox" checked={purge} onChange={(e) => setPurge(e.target.checked)} /> امسح أيضاً سجلاته التعليمية ومحادثاته نهائياً (تبقى النسخة الاحتياطية ٣٠ يوماً)</label>
              <button className="btn btn-danger" disabled={busy || confirmId !== u.id} onClick={() => void remove()}><Trash2 aria-hidden="true" /> احذف الحساب</button>
            </>
          )}
        </details>
      )}
    </section>
  )
}

function Groups({ data, onChange }: { data: Data; onChange: () => Promise<unknown> }) {
  const [name, setName] = useState('')
  const [edit, setEdit] = useState<G | null>(null)
  const [err, setErr] = useState('')
  const people = data.users.filter((u) => u.role !== 'admin')
  const save = async (g: { id?: string; name: string; members?: string[] }) => {
    try {
      await api('/admin/groups', { body: g })
      toast('حُفظت المجموعة.')
      setName('')
      setEdit(null)
      await onChange()
    } catch {
      setErr('تعذّر حفظ المجموعة.')
    }
  }
  return (
    <section className="panel" data-testid="groups">
      <h2><Users aria-hidden="true" /> المجموعات</h2>
      <p className="muted">تُستخدم المجموعات لتخصيص المحتوى الإضافي لعدة طلاب دفعة واحدة. حذف مجموعة يزيل تخصيصها فقط، ولا يحذف أي محتوى.</p>
      {err && <p className="warn">{err}</p>}
      <form className="row-actions" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save({ name: name.trim(), members: [] }) }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="اسم مجموعة جديدة" aria-label="اسم مجموعة جديدة" maxLength={60} />
        <button className="btn btn-primary" disabled={!name.trim()}><Plus aria-hidden="true" /> إنشاء</button>
      </form>
      <ul className="xc-list">
        {data.groups.map((g) => (
          <li key={g.id} className="xc-item">
            <span><strong>{g.name}</strong><small className="muted">{num(g.members.length)} عضو: {g.members.map((m) => data.users.find((u) => u.id === m)?.name ?? m).join('، ') || '—'}</small></span>
            <span className="row-actions">
              <button className="btn btn-sm" onClick={() => setEdit(edit?.id === g.id ? null : g)}>الأعضاء</button>
              <button className="btn btn-sm" onClick={() => confirm(`حذف مجموعة «${g.name}»؟ لن يُحذف أي محتوى.`) && void api(`/admin/groups/${g.id}`, { method: 'DELETE' }).then(onChange)}><Trash2 aria-hidden="true" /></button>
            </span>
          </li>
        ))}
      </ul>
      {edit && (
        <div className="panel">
          <h3>أعضاء «{edit.name}»</h3>
          <div className="subj-pick">{people.map((u) => <label key={u.id} className="check"><input type="checkbox" checked={edit.members.includes(u.id)} onChange={(e) => setEdit({ ...edit, members: e.target.checked ? [...edit.members, u.id] : edit.members.filter((x) => x !== u.id) })} /> {u.name} <small dir="ltr" className="muted">{u.id}</small></label>)}</div>
          <button className="btn btn-primary" onClick={() => void save({ id: edit.id, name: edit.name, members: edit.members })}>حفظ الأعضاء</button>
        </div>
      )}
    </section>
  )
}

function Audit() {
  const [rows, setRows] = useState<AuditRow[] | null>(null)
  useEffect(() => void api<{ log: AuditRow[] }>('/admin/audit').then((r) => setRows(r.log)).catch(() => setRows([])), [])
  if (!rows) return <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /></p>
  return (
    <section className="panel" data-testid="audit">
      <h2>سجل التدقيق</h2>
      <p className="muted">آخر ٣٠٠ عملية إدارية: الحسابات والمجموعات والمحتوى الإضافي. لا يحتوي على كلمات مرور ولا مفاتيح ولا نصوص محادثات. للمسؤول فقط.</p>
      <div className="table-wrap"><table className="admin-table"><thead><tr><th>الوقت</th><th>المسؤول</th><th>العملية</th><th>الهدف</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td>{fmt(r.at)}</td><td dir="ltr">{r.admin_id}</td><td>{actionText(r.action)}</td><td dir="auto">{r.target ?? '—'}</td></tr>)}</tbody></table></div>
    </section>
  )
}
