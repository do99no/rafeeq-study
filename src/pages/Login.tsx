import { useState, type FormEvent } from 'react'
import { Logo } from '../components/Logo'
import { Eye, EyeOff, LoaderCircle, LogIn, ShieldCheck } from 'lucide-react'
import { changePassword, login, logout, ServerError, setupAdmin, refreshStatus, type Status } from '../services/server/account'
import { num } from '../lib/format'

function errorText(e: unknown) {
  if (!(e instanceof ServerError)) return 'حدث خطأ غير متوقع. حاول مرة أخرى.'
  if (e.code === 'locked') return `توقف الدخول مؤقتاً بعد محاولات خاطئة. حاول بعد ${num(Math.max(1, Math.ceil(Number(e.extra.retryAfter ?? 900) / 60)))} دقيقة.`
  if (e.code === 'network' || e.code === 'no_server') return 'تعذّر الاتصال بالخادم. تأكد من الإنترنت ثم حاول مرة أخرى.'
  if (e.code === 'weak_password') return 'كلمة المرور يجب ألا تقل عن 8 أحرف.'
  if (e.code === 'setup_code') return 'رمز الإعداد غير صحيح.'
  if (e.code === 'disabled') return 'هذا الحساب معطَّل حالياً. تواصل مع المسؤول.'
  if (e.code === 'worker_setup') return 'الخادم يحتاج إلى إعداد أسراره أولاً.'
  return 'الاسم أو كلمة المرور غير صحيحة.'
}

function Password({ value, onChange, label, auto, min = 8 }: { value: string; onChange: (v: string) => void; label: string; auto: string; min?: number }) {
  const [show, setShow] = useState(false)
  return (
    <label className="field">
      <span>{label}</span>
      <span className="pw">
        <input type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={auto} dir="auto" required minLength={min} maxLength={128} autoFocus />
        <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}>
          {show ? <EyeOff /> : <Eye />}
        </button>
      </span>
    </label>
  )
}

/** صفحة الدخول: اسما الطالبين، ثم كلمة مرور من يختار. لا إنشاء حسابات من هنا. */
export function Login({ status, onDone }: { status: Status; onDone: () => void }) {
  const [who, setWho] = useState<string | null>(null)
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  // حسابا التجربة لا يظهران إلا برابط فيه qa (لاختبار الموقع المنشور دون المساس بحسابي الطالبين)
  const students = [...(status.students ?? []), ...(location.hash.includes('qa=1') ? [{ id: 'qa_bio', name: 'تجربة: مسار الأحياء', ready: true }, { id: 'qa_eng', name: 'تجربة: مسار العلوم الهندسية', ready: true }] : []),
    // حساب العرض التجريبي: يظهر برابط فيه demo=1 فقط (يُعطى لمن يعاين المنصة)
    ...(location.hash.includes('demo=1') ? [{ id: 'rafeeq-demo', name: 'حساب العرض التجريبي', ready: true }] : [])]
  const [custom, setCustom] = useState(false)
  const [uname, setUname] = useState('')
  const name = custom ? 'بك' : who === 'admin' ? 'المسؤول' : students.find((s) => s.id === who)?.name

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const id = custom ? uname.trim().toLowerCase() : who
    if (!id || busy) return
    setBusy(true)
    setErr('')
    try {
      await login(id, pw)
      setPw('')
      onDone()
    } catch (x) {
      setErr(errorText(x))
      setPw('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <div className="login-card">
        <div className="login-brand">
          <Logo className="brand-logo" size={60} />
          <h1>رفيق</h1>
          <p className="muted">مساعدك الدراسي للشهادة السودانية</p>
        </div>
        {(!who || !name) && !custom ? (
          <>
            <h2>من يدرس الآن؟</h2>
            <div className="who">
              {students.map((s) => (
                <button key={s.id} className="who-btn" onClick={() => (setWho(s.id), setErr(''))} disabled={!s.ready}>
                  <span className="who-avatar" aria-hidden="true">
                    {s.name.slice(0, 1)}
                  </span>
                  <strong>{s.name}</strong>
                  {!s.ready && <small className="muted">لم تُحدَّد كلمة المرور بعد</small>}
                </button>
              ))}
            </div>
            <button className="text-link admin-link" onClick={() => setWho('admin')}>
              <ShieldCheck aria-hidden="true" /> دخول المسؤول
            </button>
            <button className="text-link admin-link" onClick={() => (setCustom(true), setErr(''))} data-testid="login-username">
              <LogIn aria-hidden="true" /> دخول باسم المستخدم (لحساب أنشأه لك المسؤول)
            </button>
          </>
        ) : (
          <form className="form" onSubmit={submit}>
            <h2>
              أهلاً {name}
            </h2>
            {custom && (
              <label className="field">
                <span>اسم المستخدم</span>
                <input value={uname} onChange={(e) => setUname(e.target.value)} autoComplete="username" dir="ltr" required maxLength={32} autoFocus data-testid="login-uname" />
              </label>
            )}
            <Password value={pw} onChange={setPw} label="كلمة المرور" auto="current-password" min={1} />
            {err && (
              <p className="warn" role="alert">
                {err}
              </p>
            )}
            <button className="btn btn-primary" disabled={busy || !pw}>
              {busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <LogIn aria-hidden="true" />} دخول
            </button>
            <p className="muted privacy-note">تسجّل المنصة أوقات الدخول والخروج ومدة الجلسات والنشاط الدراسي (الدروس والاختبارات) ليتابع المسؤول تقدمك. لا تُسجَّل كلمات المرور ولا نصوص المحادثات ولا ضغطات المفاتيح ولا الشاشة أو الكاميرا أو الميكروفون.</p>
            <button type="button" className="text-link" onClick={() => (setWho(null), setCustom(false), setPw(''), setErr(''))}>
              {custom ? 'رجوع' : 'ليس أنا'}
            </button>
          </form>
        )}
        <p className="login-note">يسجّل رفيق وقت دراستك الفعلي ونشاطك التعليمي (الدروس والشروح والاختبارات) ليتابع المسؤول تقدمك. لا يُسجَّل ما تكتبه على لوحة المفاتيح ولا الصوت ولا الكاميرا ولا صور الشاشة.</p>
      </div>
    </div>
  )
}

/** الإعداد الأول: إنشاء حساب المسؤول برمز الإعداد من أسرار الخادم */
export function Setup({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (pw !== pw2) return setErr('كلمتا المرور غير متطابقتين.')
    setBusy(true)
    setErr('')
    try {
      await setupAdmin(code.trim(), pw)
      await refreshStatus()
      onDone()
    } catch (x) {
      setErr(errorText(x))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="login">
      <form className="login-card form" onSubmit={submit}>
        <div className="login-brand">
          <Logo className="brand-logo" size={60} />
          <h1>إعداد رفيق</h1>
          <p className="muted">إنشاء حساب المسؤول مرة واحدة. بعدها تحدد كلمتي مرور محمد وأمنة من لوحة المتابعة.</p>
        </div>
        <label className="field">
          <span>رمز الإعداد (من أسرار الخادم)</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" dir="ltr" />
        </label>
        <Password value={pw} onChange={setPw} label="كلمة مرور المسؤول (8 أحرف على الأقل)" auto="new-password" />
        <label className="field">
          <span>تأكيد كلمة المرور</span>
          <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required minLength={8} autoComplete="new-password" />
        </label>
        {err && (
          <p className="warn" role="alert">
            {err}
          </p>
        )}
        <button className="btn btn-primary" disabled={busy}>
          {busy && <LoaderCircle className="spin" aria-hidden="true" />} إنشاء حساب المسؤول
        </button>
      </form>
    </div>
  )
}

/** تغيير كلمة المرور الإلزامي عند أول دخول لحساب أنشأه المسؤول (الخادم يرفض أي طلب آخر حتى يتم) */
export function ForceChange({ name }: { name: string }) {
  const [cur, setCur] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (pw !== pw2) return setErr('كلمتا المرور غير متطابقتين.')
    if (pw === cur) return setErr('اختر كلمة مرور جديدة مختلفة عن المؤقتة.')
    setBusy(true)
    setErr('')
    try {
      await changePassword(cur, pw)
      location.reload()
    } catch (x) {
      setErr(x instanceof ServerError && (x.code === 'bad_credentials' || x.code === 'wrong_password' || x.status === 401 || x.status === 403) ? 'كلمة المرور المؤقتة غير صحيحة.' : errorText(x))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="login">
      <form className="login-card form" onSubmit={submit} data-testid="force-change">
        <div className="login-brand">
          <Logo className="brand-logo" size={60} />
          <h1>أهلاً {name}</h1>
          <p className="muted">هذه أول مرة تدخل فيها. اختر كلمة مرور خاصة بك بدل الكلمة المؤقتة التي أعطاك إياها المسؤول، ولا تشاركها مع أحد.</p>
        </div>
        <Password value={cur} onChange={setCur} label="كلمة المرور المؤقتة" auto="current-password" min={1} />
        <Password value={pw} onChange={setPw} label="كلمة المرور الجديدة (8 أحرف على الأقل)" auto="new-password" />
        <label className="field">
          <span>تأكيد كلمة المرور الجديدة</span>
          <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" dir="auto" required minLength={8} maxLength={128} />
        </label>
        {err && <p className="warn" role="alert">{err}</p>}
        <button className="btn btn-primary" disabled={busy || !cur || pw.length < 8}>{busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />} حفظ كلمة المرور والمتابعة</button>
        <button type="button" className="text-link" onClick={() => void logout()}>خروج</button>
      </form>
    </div>
  )
}
