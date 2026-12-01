import { useEffect, useState } from 'react'
import { Activity, Circle, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react'
import { dur } from '../components/admin/Charts'
import { num } from '../lib/format'
import { api } from '../services/server/account'

interface Sess { login: number; approxLogin: boolean; end: number | null; endApprox: boolean; reason: 'logout' | 'expired' | 'timeout' | null; lastSeen: number; online: boolean; ms: number }
interface Student {
  id: string
  name: string
  online: boolean
  lastSeen: number | null
  lastLogin: number | null
  current: Sess | null
  sessions: Sess[]
  days: { day: string; open_ms: number; active_ms: number }[]
  study: { day: string; ms: number }[]
  subjects: { subject: string; ms: number }[]
  lessons: { lesson: string; subject: string | null; at: number; n: number }[]
  tests: { type: string; detail: string | null; subject: string | null; at: number }[]
  lastStudy: { type: string; subject: string | null; lesson: string | null; at: number } | null
  lastLesson: { lesson: string; subject: string | null; at: number } | null
}
interface Data { now: number; offlineAfterMs: number; beatMs: number; retainDays: number; students: Student[]; audit: { at: number; admin_id: string; action: string }[] }

/** الأوقات تُحفظ UTC وتُعرض بتوقيت القاهرة */
const TZ = 'Africa/Cairo'
const fmt = (ms: number | null, withDate = true) =>
  ms ? new Date(ms).toLocaleString('ar-EG', { timeZone: TZ, ...(withDate ? { weekday: 'short', day: 'numeric', month: 'short' } : {}), hour: 'numeric', minute: '2-digit' }) : '—'
const dayKey = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ })
const dayName = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('ar-EG', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'short' })
const REASON = { logout: 'تسجيل خروج', expired: 'انتهت صلاحية الجلسة', timeout: 'انقطاع (تقديري)' } as const

/** «متابعة الطلاب»: حالة الاتصال وسجل الدخول والخروج وملخص النشاط. للمسؤول فقط (والخادم يرفض غيره) */
export function AdminActivity() {
  const [data, setData] = useState<Data | null>(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const load = () => api<Data>('/admin/activity').then((d) => (setData(d), setErr(''))).catch(() => setErr('تعذّر تحميل بيانات المتابعة.'))
  useEffect(() => {
    void load()
    // تحديث تلقائي كل 30 ثانية دون إعادة تحميل الصفحة
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 30_000)
    return () => clearInterval(t)
  }, [])
  if (!data) return <div className="page">{err ? <p className="warn">{err}</p> : <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ التحميل…</p>}</div>
  return (
    <div className="page activity-page">
      <header className="page-head">
        <h1><Activity aria-hidden="true" /> متابعة الطلاب</h1>
        <button className="btn btn-sm" onClick={() => void load()}><RefreshCw aria-hidden="true" /> تحديث</button>
      </header>
      <p className="muted">
        تتحدث تلقائياً كل ٣٠ ثانية. «متصل» = وصلت نبضة من الموقع خلال آخر {num(Math.round(data.offlineAfterMs / 60_000))} دقيقة. إغلاق المتصفح لا يرسل دائماً إشعار خروج، فوقت الانقطاع تقديري (آخر نبضة). الأوقات بتوقيت القاهرة. «مفتوح» = الموقع ظاهر ومتصل؛ «نشط» = تفاعل فعلي؛ «دراسة» = داخل الدروس والمراجعة والاختبارات.
      </p>
      {err && <p className="warn">{err}</p>}
      <div className="act-cards">
        {data.students.map((s) => (
          <button key={s.id} className="act-card" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
            <span className="act-name">
              <Circle className="act-dot" data-on={s.online || undefined} aria-hidden="true" />
              <strong>{s.name}</strong>
              <span className="act-state">{s.online ? 'متصل الآن' : 'غير متصل'}</span>
            </span>
            <small>{s.online && s.current ? `الجلسة منذ ${fmt(s.current.login, false)} · ${dur(s.current.ms)}` : `آخر ظهور: ${fmt(s.lastSeen)}`}</small>
            <small>آخر دخول: {fmt(s.lastLogin)}</small>
            <small>آخر درس: {s.lastLesson ? `${s.lastLesson.lesson}${s.lastLesson.subject ? ` (${s.lastLesson.subject})` : ''}` : '—'}</small>
            <small className="act-more">{open === s.id ? 'إخفاء التفاصيل' : 'التفاصيل'}</small>
          </button>
        ))}
      </div>
      {data.students.filter((s) => s.id === open).map((s) => <Details key={s.id} s={s} now={data.now} />)}
      <section className="panel">
        <h2><ShieldCheck aria-hidden="true" /> سجل اطلاع المسؤول</h2>
        <p className="muted">يُسجَّل فتح هذه اللوحة (مرة كل عشر دقائق على الأكثر). تُحذف السجلات الأقدم من {num(data.retainDays)} يوماً تلقائياً.</p>
        <ul className="act-audit">{data.audit.map((a, i) => <li key={i}>{fmt(a.at)} — فتح لوحة المتابعة</li>)}</ul>
      </section>
    </div>
  )
}

function Details({ s, now }: { s: Student; now: number }) {
  // آخر سبعة أيام بتوقيت القاهرة: الدخول والمفتوح والنشط والدراسة
  const days = [...Array(7)].map((_, i) => dayKey(now - i * 86400_000))
  const logins = (d: string) => s.sessions.filter((x) => !x.approxLogin && dayKey(x.login) === d).length
  const row = (d: string) => s.days.find((x) => x.day === d)
  const study = (d: string) => s.study.find((x) => x.day === d)?.ms ?? 0
  const activeDays = days.filter((d) => logins(d) || row(d)?.active_ms || study(d)).length
  return (
    <section className="panel act-details" aria-label={`تفاصيل ${s.name}`}>
      <h2>{s.name}: آخر ٧ أيام</h2>
      <p>أيام النشاط هذا الأسبوع: <b>{num(activeDays)}</b> من ٧ · آخر نشاط دراسي: {s.lastStudy ? `${fmt(s.lastStudy.at)}${s.lastStudy.lesson ? ` — ${s.lastStudy.lesson}` : ''}` : '—'}</p>
      <div className="table-wrap">
        <table className="admin-table">
          <thead><tr><th>اليوم</th><th>مرات الدخول</th><th>الموقع مفتوح</th><th>نشاط فعلي</th><th>وقت الدراسة</th></tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d}><td>{dayName(d)}</td><td>{num(logins(d))}</td><td>{dur(row(d)?.open_ms ?? 0)}</td><td>{dur(row(d)?.active_ms ?? 0)}</td><td>{dur(study(d))}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="mini-h">سجل الدخول والخروج</h3>
      <div className="table-wrap">
        <table className="admin-table">
          <thead><tr><th>الدخول</th><th>الخروج / الانقطاع</th><th>المدة</th><th>آخر نشاط</th><th>الحالة</th></tr></thead>
          <tbody>
            {s.sessions.length === 0 && <tr><td colSpan={5}>لا سجلات بعد (يبدأ التسجيل من هذا الإصدار).</td></tr>}
            {s.sessions.map((x, i) => (
              <tr key={i}>
                <td>{fmt(x.login)}{x.approxLogin ? ' (تقريبي)' : ''}</td>
                <td>{x.online ? '—' : `${fmt(x.end)}${x.endApprox ? ' تقريباً' : ''}`}</td>
                <td>{dur(x.ms)}</td>
                <td>{fmt(x.lastSeen)}</td>
                <td>{x.online ? 'متصل الآن' : x.reason ? REASON[x.reason] : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="act-cols">
        <div>
          <h3 className="mini-h">المواد (وقت الدراسة، ١٤ يوماً)</h3>
          <ul className="act-list">{s.subjects.length ? s.subjects.map((x) => <li key={x.subject}>{x.subject}: {dur(x.ms)}</li>) : <li>—</li>}</ul>
        </div>
        <div>
          <h3 className="mini-h">الدروس التي فتحها</h3>
          <ul className="act-list">{s.lessons.length ? s.lessons.slice(0, 12).map((x) => <li key={x.lesson + x.at}>{x.lesson}{x.subject ? ` (${x.subject})` : ''} — {fmt(x.at)}</li>) : <li>—</li>}</ul>
        </div>
        <div>
          <h3 className="mini-h">الاختبارات المكتملة</h3>
          <ul className="act-list">{s.tests.length ? s.tests.slice(0, 12).map((x, i) => <li key={i}>{x.detail ?? 'اختبار'}{x.subject ? ` (${x.subject})` : ''} — {fmt(x.at)}</li>) : <li>—</li>}</ul>
        </div>
      </div>
    </section>
  )
}
