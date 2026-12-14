import { useEffect, useState, type FormEvent } from 'react'
import { Copy, Eye, KeyRound, LoaderCircle, Power, RefreshCw, ShieldOff, Trash2 } from 'lucide-react'
import { num } from '../lib/format'
import { adminSetPassword, api, ServerError } from '../services/server/account'
import { toast } from '../store/toast'

interface Limits { chatPerDay: number; embedPerDay: number; maxTokens: number; images: boolean; maxDocs: number }
interface Demo {
  exists: boolean
  id: string
  ready?: boolean
  enabled?: boolean
  limits: Limits
  pwAt?: number | null
  lastLogin?: number | null
  logins?: number
  activeSessions?: number
  lastSeen?: number | null
  lockedUntil?: number | null
  log?: { login_at: number; logout_at: number | null; last_seen: number; end_reason: string | null }[]
  usage?: { day: string; kind: string; n: number }[]
  today?: string
  docs?: number
  docsSize?: number
}

const TZ = 'Africa/Cairo'
const fmt = (ms?: number | null) => (ms ? new Date(ms).toLocaleString('ar-EG', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—')
const REASON: Record<string, string> = { logout: 'تسجيل خروج', expired: 'انتهت الصلاحية', disabled: 'عُطّل الحساب', revoked: 'أُبطلت الجلسة', timeout: 'انقطاع' }
const ID = 'rafeeq-demo'
/** كلمة مرور عشوائية قوية من المتصفح (بلا أحرف ملتبسة)، لا تُرسل إلى الخادم: يُرسل برهانها فقط */
export function strongPassword(n = 20) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const out: string[] = []
  const buf = new Uint32Array(n * 2)
  crypto.getRandomValues(buf)
  for (const x of buf) {
    if (x >= Math.floor(2 ** 32 / A.length) * A.length) continue
    out.push(A[x % A.length]!)
    if (out.length === n) break
  }
  return out.join('').replace(/(.{5})(?=.)/g, '$1-')
}

/** إدارة حساب العرض التجريبي: التفعيل والتعطيل، كلمة المرور، إبطال الجلسات، النشاط، حدود الاستخدام */
export function AdminDemo() {
  const [d, setD] = useState<Demo | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [pw, setPw] = useState('')
  const [lim, setLim] = useState<Limits | null>(null)
  const load = () => api<Demo>('/admin/demo').then((x) => (setD(x), setLim(x.limits), setErr(''))).catch(() => setErr('تعذّر تحميل حالة حساب العرض.'))
  useEffect(() => void load(), [])
  const link = `${location.origin}${location.pathname}#/?demo=1`
  const act = async (key: string, f: () => Promise<unknown>, done: string) => {
    setBusy(key)
    try {
      await f()
      toast(done)
      await load()
    } catch (e) {
      setErr(e instanceof ServerError && e.code === 'no_password' ? 'حدد كلمة مرور أولاً ثم فعّل الحساب.' : 'تعذّر تنفيذ العملية. حاول مرة أخرى.')
    } finally {
      setBusy('')
    }
  }
  const newPassword = () =>
    act('pw', async () => {
      const p = strongPassword()
      await adminSetPassword(ID, p)
      setPw(p)
    }, 'أُنشئت كلمة مرور جديدة وأُنهيت جلسات الحساب السابقة.')
  const saveLimits = (e: FormEvent) => {
    e.preventDefault()
    if (lim) void act('lim', () => api('/admin/demo', { method: 'PUT', body: { limits: lim } }), 'حُفظت حدود الاستخدام.')
  }
  const used = (kind: string) => d?.usage?.find((u) => u.day === d.today && u.kind === kind)?.n ?? 0
  if (!d) return <div className="page">{err ? <p className="warn">{err}</p> : <p className="thinking"><LoaderCircle className="spin" aria-hidden="true" /> جارٍ التحميل…</p>}</div>
  return (
    <div className="page demo-admin" data-testid="admin-demo">
      <header className="page-head">
        <h1><Eye aria-hidden="true" /> حساب العرض التجريبي</h1>
        <button className="btn btn-sm" onClick={() => void load()}><RefreshCw aria-hidden="true" /> تحديث</button>
      </header>
      <p className="muted">
        حساب مستقل بدور «عرض» لمن يعاين المنصة: يرى كل المواد والكتب والدروس والأدوات، ويجرب الاختبارات والبطاقات والمحادثات في بيانات خاصة به.
        لا يرى بيانات الطالبين ولا نتائجهما ولا محادثاتهما، ولا يدخل لوحة المسؤول. كل ذلك يفرضه الخادم لا الواجهة.
      </p>
      {err && <p className="warn" role="alert">{err}</p>}
      <section className="panel">
        <h2>الحالة</h2>
        <p>
          اسم الدخول: <b dir="ltr">{ID}</b> · الحالة:{' '}
          <b data-testid="demo-state" data-on={d.enabled || undefined}>{!d.exists || !d.ready ? 'لم تُحدَّد كلمة مرور بعد' : d.enabled ? 'مفعّل' : 'معطّل'}</b>
        </p>
        <p>رابط الدخول للمعاين: <span dir="ltr" className="mono">{link}</span>{' '}
          <button className="btn btn-sm" onClick={() => void navigator.clipboard?.writeText(link).then(() => toast('نُسخ الرابط.'))}><Copy aria-hidden="true" /> نسخ</button>
        </p>
        <div className="row-actions">
          {d.enabled ? (
            <button className="btn btn-danger" data-testid="demo-disable" disabled={!!busy} onClick={() => void act('en', () => api('/admin/demo', { method: 'PUT', body: { enabled: false } }), 'عُطّل الحساب وأُنهيت كل جلساته فوراً.')}>
              <Power aria-hidden="true" /> تعطيل الحساب
            </button>
          ) : (
            <button className="btn btn-primary" data-testid="demo-enable" disabled={!!busy || !d.ready} onClick={() => void act('en', () => api('/admin/demo', { method: 'PUT', body: { enabled: true } }), 'فُعّل حساب العرض.')}>
              <Power aria-hidden="true" /> تفعيل الحساب
            </button>
          )}
          <button className="btn" data-testid="demo-new-password" disabled={!!busy} onClick={() => void newPassword()}>
            <KeyRound aria-hidden="true" /> {d.ready ? 'إعادة تعيين كلمة المرور' : 'إنشاء كلمة مرور'}
          </button>
          <button className="btn" data-testid="demo-revoke" disabled={!!busy || !d.activeSessions} onClick={() => void act('rv', () => api('/admin/demo/revoke', { body: {} }), 'أُبطلت كل جلسات حساب العرض.')}>
            <ShieldOff aria-hidden="true" /> إبطال كل الجلسات
          </button>
          <button className="btn" disabled={!!busy} onClick={() => confirm('مسح بيانات التجربة الخاصة بحساب العرض وحده؟ لا تتأثر بيانات الطالبين.') && void act('rs', () => api('/admin/demo/reset-data', { body: {} }), 'مُسحت بيانات التجربة.')}>
            <Trash2 aria-hidden="true" /> مسح بيانات التجربة
          </button>
        </div>
        {pw && (
          <div className="demo-secret" role="status" data-testid="demo-password">
            <p><b>كلمة المرور الجديدة (تظهر مرة واحدة فقط، ولا تُحفظ في أي مكان):</b></p>
            <p dir="ltr" className="mono big">{pw}</p>
            <div className="row-actions">
              <button className="btn btn-sm" onClick={() => void navigator.clipboard?.writeText(pw).then(() => toast('نُسخت كلمة المرور.'))}><Copy aria-hidden="true" /> نسخ</button>
              <button className="btn btn-sm" onClick={() => setPw('')}>أخفيتها، تم</button>
            </div>
            {!d.enabled && <p className="muted">الحساب معطّل: فعّله ليتمكن المعاين من الدخول.</p>}
          </div>
        )}
      </section>
      <section className="panel">
        <h2>الدخول والنشاط</h2>
        <ul className="demo-facts">
          <li>آخر دخول: <b>{fmt(d.lastLogin)}</b> (مرات الدخول: {num(d.logins ?? 0)})</li>
          <li>آخر نشاط: <b>{fmt(d.lastSeen)}</b></li>
          <li>الجلسات النشطة الآن: <b data-testid="demo-sessions">{num(d.activeSessions ?? 0)}</b></li>
          <li>آخر تغيير لكلمة المرور: {fmt(d.pwAt)}</li>
          <li>بيانات التجربة المحفوظة: {num(d.docs ?? 0)} ملف ({num(Math.round((d.docsSize ?? 0) / 1024))} ك.ب)</li>
          {d.lockedUntil && <li className="warn">الدخول موقوف مؤقتاً بعد محاولات خاطئة حتى {fmt(d.lockedUntil)}</li>}
        </ul>
        {!!d.log?.length && (
          <div className="table-wrap">
            <table className="admin-table">
              <thead><tr><th>الدخول</th><th>آخر ظهور</th><th>الخروج</th></tr></thead>
              <tbody>{d.log.map((l, i) => <tr key={i}><td>{fmt(l.login_at)}</td><td>{fmt(l.last_seen)}</td><td>{l.logout_at ? `${fmt(l.logout_at)} (${REASON[l.end_reason ?? ''] ?? l.end_reason ?? ''})` : '—'}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </section>
      <section className="panel">
        <h2>حدود الاستخدام (تُفرض في الخادم)</h2>
        <p className="muted">اليوم: {num(used('chat'))} من {num(d.limits.chatPerDay)} طلب محادثة وشرح، و{num(used('embed'))} من {num(d.limits.embedPerDay)} طلب بحث دلالي. الدروس الجاهزة والبطاقات والاختبارات المحفوظة لا تستهلك أي حصة.</p>
        {lim && (
          <form className="form demo-limits" onSubmit={saveLimits}>
            <label className="field"><span>طلبات المحادثة والشرح في اليوم (0 يوقفها)</span><input type="number" min={0} max={200} value={lim.chatPerDay} onChange={(e) => setLim({ ...lim, chatPerDay: Number(e.target.value) })} /></label>
            <label className="field"><span>طلبات البحث الدلالي في اليوم</span><input type="number" min={0} max={2000} value={lim.embedPerDay} onChange={(e) => setLim({ ...lim, embedPerDay: Number(e.target.value) })} /></label>
            <label className="field"><span>أقصى طول للرد (رموز)</span><input type="number" min={500} max={8000} step={100} value={lim.maxTokens} onChange={(e) => setLim({ ...lim, maxTokens: Number(e.target.value) })} /></label>
            <label className="field"><span>أقصى عدد لملفات بيانات التجربة</span><input type="number" min={5} max={200} value={lim.maxDocs} onChange={(e) => setLim({ ...lim, maxDocs: Number(e.target.value) })} /></label>
            <label className="check"><input type="checkbox" checked={lim.images} onChange={(e) => setLim({ ...lim, images: e.target.checked })} /> السماح بإرسال صور الصفحات إلى الذكاء الاصطناعي (يستهلك حصة أكبر)</label>
            <button className="btn btn-primary" disabled={!!busy}>حفظ الحدود</button>
          </form>
        )}
      </section>
    </div>
  )
}
