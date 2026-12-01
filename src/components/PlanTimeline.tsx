import { CalendarRange } from 'lucide-react'
import { num } from '../lib/format'
import { BREAK_MIN, MAX_STUDY_MIN, SESSION_MIN, SLEEP_H, MEALS_H } from '../lib/intensive'
import { TARGET, useIntensive } from '../services/study/intensiveData'
import { useSubjectProgress } from '../services/study/progressData'

const DAY = 86_400_000
const at = (d: string) => Date.parse(`${d}T00:00:00Z`)
const fmt = (d: string) => new Date(at(d)).toLocaleDateString('ar-EG', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })
const hours = (m: number) => {
  const h = Math.floor(m / 60)
  const r = Math.round(m % 60)
  return h ? `${num(h)} س${r ? ` و${num(r)} د` : ''}` : `${num(r)} د`
}

/**
 * الجدول الزمني من بداية الدراسة إلى الامتحانات: مرحلة إنهاء المنهج ثم مرحلة الاستعداد (مراجعة، امتحانات سابقة، علاج الضعف)،
 * والمتبقي لكل مادة ومتوسطها اليومي، والساعات الواقعية يومياً. موعد الامتحان تخطيطي ما لم يُحدد رسمياً.
 */
export function PlanTimeline() {
  const { plan, preparing } = useIntensive()
  const { progress } = useSubjectProgress()
  if (!plan) return null
  // لا أرقام جزئية قبل فهرسة المنهج كله على الجهاز
  if (preparing) return <section className="panel plan-timeline" aria-busy="true"><h2><CalendarRange aria-hidden="true" /> الجدول الزمني</h2><p className="thinking">يحسب رفيق حجم منهجك من كتبك (أول مرة على هذا الجهاز فقط)…</p></section>
  const start = TARGET.start
  const today = plan.today > start ? plan.today : start
  const total = Math.round((at(TARGET.exam) - at(start)) / DAY)
  const learn = Math.round((at(TARGET.finish) - at(start)) / DAY) + 1
  const learnLeft = Math.max(1, Math.round((at(TARGET.finish) - at(today)) / DAY) + 1)
  const end = plan.feasible ? TARGET.finish : plan.projectedFinish > TARGET.finish ? plan.projectedFinish : TARGET.finish
  const prep = Math.max(0, Math.round((at(TARGET.exam) - at(end)) / DAY) - 1)
  // مرحلة الاستعداد: مراجعة شاملة، ثم امتحانات سابقة بزمن، ثم علاج نقاط الضعف (تتداخل أسبوعياً)
  const review = Math.round(prep * 0.4)
  const past = Math.round(prep * 0.35)
  const weak = prep - review - past
  return (
    <section className="panel plan-timeline" aria-labelledby="ptl-h">
      <h2 id="ptl-h"><CalendarRange aria-hidden="true" /> الجدول الزمني</h2>
      <p className="muted">
        البداية {fmt(start)} · إنهاء المنهج {fmt(TARGET.finish)} · الامتحانات {fmt(TARGET.exam)}{' '}
        <strong>(موعد تخطيطي افتراضي، وليس موعداً رسمياً مؤكداً)</strong>
      </p>
      <ul className="ptl-phases">
        <li><b>{num(total)}</b> يوماً من البداية حتى الامتحانات</li>
        <li><b>{num(learn)}</b> يوماً لإنهاء المنهج (حتى {fmt(TARGET.finish)})، بقي منها {num(learnLeft)}</li>
        <li><b>{num(prep)}</b> يوماً للاستعداد بعد إنهاء المنهج{end !== TARGET.finish ? ` المتوقع في ${fmt(end)}` : ' (فبراير ومارس)'}: مراجعة {num(review)}، وامتحانات الشهادة السابقة {num(past)}، وعلاج نقاط الضعف {num(weak)}</li>
        <li>
          الدراسة الفعلية المطلوبة يومياً: <b>{hours(plan.perDay)}</b> في جلسات {num(SESSION_MIN)} دقيقة بينها استراحات {num(BREAK_MIN)} دقائق، مع نوم {num(SLEEP_H)} ساعات ووجبات ساعة واحدة (الحد الواقعي للدراسة المركزة {hours(MAX_STUDY_MIN)} من {num(24 - SLEEP_H - MEALS_H)} ساعة يقظة).
          {!plan.feasible && <> لإنهاء المنهج كله في الموعد يلزم {hours(plan.requiredPerDay)} يومياً، وهو أكثر من الواقعي؛ بهذه الوتيرة ينتهي في {fmt(plan.projectedFinish)}. نتائج تحديد المستوى تختصر ما أتقنه الطالب، فيقترب الموعد.</>}
        </li>
      </ul>
      <div className="table-wrap">
        <table className="admin-table">
          <thead><tr><th>المادة</th><th>دروس متبقية</th><th>وحدات متبقية</th><th>متوسط يومي</th><th>وقت يومي</th></tr></thead>
          <tbody>
            {plan.subjects.map((s) => {
              const sp = progress.find((x) => x.subject === s.subject)
              const units = new Set((sp?.lessons ?? []).filter((l) => l.state !== 'done').map((l) => l.unit ?? l.title)).size
              return (
                <tr key={s.subject}>
                  <td>{s.subject}</td>
                  <td>{num(s.remainingLessons)} من {num(s.lessons)}</td>
                  <td>{units ? num(units) : '—'}</td>
                  <td>{s.remainingLessons ? `${(s.remainingLessons / learnLeft).toLocaleString('ar-EG', { maximumFractionDigits: 1 })} درس` : 'مكتملة'}</td>
                  <td>{s.remainingMin ? hours(s.remainingMin / learnLeft) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
