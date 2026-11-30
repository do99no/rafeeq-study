import { Check, Pause, Play, Square } from 'lucide-react'
import { focus, mmss, useFocus } from '../lib/focusTimer'
import { SESSION_MIN, type Session } from '../lib/intensive'
import { num } from '../lib/format'
import { startStudy } from '../lib/study'
import { Link } from '../router'
import { useIntensive } from '../services/study/intensiveData'
import type { Studied } from '../types'
import { openSession } from './IntensivePlan'

/** حلقة المؤقت الكبيرة (مدار): تنقص مع الوقت، بتدرج ذهبي بنفسجي */
function FocusRing({ frac, label, sub }: { frac: number; label: string; sub: string }) {
  const r = 70
  const c = 2 * Math.PI * r
  return (
    <div className="orb-ring" role="timer" aria-label={`${sub}: ${label}`}>
      <svg viewBox="0 0 160 160" aria-hidden="true">
        <defs>
          <linearGradient id="orb-g" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0" stopColor="var(--gold)" />
            <stop offset="1" stopColor="var(--brand)" />
          </linearGradient>
        </defs>
        <circle className="orb-ring-tr" cx="80" cy="80" r={r} />
        <circle className="orb-ring-pr" cx="80" cy="80" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform="rotate(-90 80 80)" />
      </svg>
      <span className="orb-ring-t">
        <b>{label}</b>
        <small>{sub}</small>
      </span>
    </div>
  )
}

/** بطاقة التركيز ومسار اليوم: المهمة الحالية بارزة مع مؤقت الجلسة، ثم خطوات اليوم */
export function OrbitHero({ last }: { last?: Studied }) {
  const { plan, todaySessions, checked, doneKeys } = useIntensive()
  const f = useFocus()
  const isDone = (s: Session) => doneKeys.has(s.key) || checked.includes(s.key)
  const current = todaySessions.find((s) => !isDone(s))
  const doneN = todaySessions.filter(isDone).length
  const title = current?.title ?? last?.title
  const subject = current ? (current.subject !== 'كل المواد' ? current.subject : '') : ''
  const begin = () => {
    focus.start(title)
    if (current) openSession(current)
    else if (last) startStudy(last.bookId, { bookId: last.bookId, from: last.from, to: last.to, title: last.title })
  }
  if (!title && !todaySessions.length) return null
  const ci = Math.max(0, todaySessions.findIndex((s) => !isDone(s)))
  // المسار: خطوتان قبل الحالية وثلاث بعدها، فلا يزدحم على الهاتف
  const from = Math.max(0, Math.min(ci - 2, todaySessions.length - 6))
  const steps = todaySessions.slice(from, from + 6)
  const ni = steps.findIndex((s) => !isDone(s))
  const lineDone = steps.length > 1 ? ((ni === -1 ? steps.length - 1 : ni) / (steps.length - 1)) * 100 : 0
  const pct = todaySessions.length ? Math.round((doneN / todaySessions.length) * 100) : 0
  return (
    <div className="orbit-hero">
      <section className="orb-card orb-focus" aria-labelledby="orb-focus-h">
        <FocusRing
          frac={f.phase ? f.frac : 1}
          label={mmss(f.phase ? f.left : SESSION_MIN * 60_000)}
          sub={f.phase === 'break' ? 'استراحة' : 'دقيقة تركيز'}
        />
        <div className="orb-focus-body">
          <small className="orb-eyebrow">{f.phase === 'focus' ? 'جلسة جارية' : f.phase === 'break' ? 'استرح قليلاً' : current ? 'مهمتك الآن' : 'تابع من حيث توقفت'}</small>
          <h2 id="orb-focus-h">{f.phase && f.title ? f.title : title}</h2>
          {subject && <p className="muted">{subject} · {num(current!.minutes)} دقيقة</p>}
          {current?.steps?.length ? <p className="orb-steps">{current.steps.join(' ← ')}</p> : null}
          <div className="orb-actions">
            {!f.phase ? (
              <button className="btn btn-gold" onClick={begin}>
                <Play aria-hidden="true" /> ابدأ الجلسة
              </button>
            ) : (
              <>
                {f.running ? (
                  <button className="btn" onClick={focus.pause}><Pause aria-hidden="true" /> إيقاف مؤقت</button>
                ) : (
                  <button className="btn btn-gold" onClick={focus.resume}><Play aria-hidden="true" /> تابع</button>
                )}
                <button className="btn" onClick={focus.stop}><Square aria-hidden="true" /> إنهاء</button>
                {f.phase === 'focus' && (current || last) && <button className="btn" onClick={() => (current ? openSession(current) : begin())}>افتح الدرس</button>}
              </>
            )}
          </div>
        </div>
      </section>

      {todaySessions.length > 0 && plan && (
        <section className="orb-card orb-path" aria-labelledby="orb-path-h">
          <div className="orb-path-head">
            <h2 id="orb-path-h">مسار اليوم</h2>
            <small className="muted">{num(doneN)} من {num(todaySessions.length)} · {num(pct)}٪</small>
          </div>
          <ol className="orb-steps-line" style={{ ['--done' as string]: `${lineDone}%` }}>
            {steps.map((s, i) => {
              const done = isDone(s)
              const now = s === current
              return (
                <li key={s.key} data-done={done} data-now={now}>
                  <button onClick={() => openSession(s)} title={`${s.title} · ${num(s.minutes)} دقيقة`}>
                    <span className="dot" aria-hidden="true">{done ? <Check /> : num(from + i + 1)}</span>
                    <span className="lbl">{s.title}</span>
                    <span className="sr-only">{done ? 'منجزة' : now ? 'الحالية' : 'لاحقاً'}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </section>
      )}
    </div>
  )
}

const DAY = 86_400_000
/** رسم صغير لسبعة أيام (أرقام حقيقية فقط) */
function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values)
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 200, 40 - (v / max) * 34] as const)
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  return (
    <svg className="orb-spark" viewBox="0 0 200 44" preserveAspectRatio="none" aria-hidden="true">
      <path className="ar" d={`${d} L200 44 L0 44Z`} />
      <path className="ln" d={d} />
      <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="3.5" />
    </svg>
  )
}

/** أرقام الأسبوع: الدروس المدروسة يومياً، ودقة الإجابات، والبطاقات المستحقة */
export function WeekStats({ studied, due }: { studied: Studied[]; due: number }) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const days = Array.from({ length: 7 }, (_, i) => start.getTime() - (6 - i) * DAY)
  const perDay = days.map((d) => studied.filter((s) => s.at >= d && s.at < d + DAY).length)
  const week = perDay.reduce((a, b) => a + b, 0)
  const checks = studied.filter((s) => s.at >= days[0] && s.checks?.total)
  const right = checks.reduce((n, s) => n + s.checks!.right, 0)
  const total = checks.reduce((n, s) => n + s.checks!.total, 0)
  if (!studied.length && !due) return null
  return (
    <div className="orb-stats">
      <div className="orb-card orb-stat">
        <small>دروس هذا الأسبوع</small>
        <b>{num(week)}</b>
        <Spark values={perDay} />
      </div>
      <div className="orb-card orb-stat">
        <small>دقة إجاباتك هذا الأسبوع</small>
        <b>{total ? `${num(Math.round((right / total) * 100))}٪` : '–'}</b>
        <span className="orb-meter"><i style={{ width: `${total ? (right / total) * 100 : 0}%` }} /></span>
        <small className="muted">{total ? `${num(right)} من ${num(total)} سؤالاً` : 'اختبر نفسك لتظهر دقتك'}</small>
      </div>
      <Link to="/review" className="orb-card orb-stat orb-link">
        <small>بطاقات للمراجعة اليوم</small>
        <b>{num(due)}</b>
        <small className="muted">{due ? 'خمس دقائق تكفي' : 'لا شيء مستحق الآن'}</small>
      </Link>
    </div>
  )
}
