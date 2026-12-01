import { useState } from 'react'
import { BookOpenText, ExternalLink, KeyRound, Play, ShieldCheck, Sparkles, TriangleAlert } from 'lucide-react'
import { AiSolutionDialog } from './AiSolutionDialog'
import { num } from '../../lib/format'
import { AI_STATE, KIND_LABEL, aiState, hasAiFile, paperBookId, paperQuestions, trustLabel, usePapers, type ExamPaper } from '../../services/study/examPapers'
import { openPage } from '../../store/viewer'

/**
 * «امتحانات الشهادة والتدريب»: أوراق الامتحانات المحفوظة في رفيق لهذه المادة (أو كلها)، بتصفية حسب السنة والنوع،
 * وحالة التوثيق ظاهرة. الورقة تُقرأ في العارض، وتُحل في وضع الامتحان (تُحفظ وتُسلَّم ويُراجع تصحيحها المقترح).
 */
export function PapersSection({ subject, onSolve }: { subject?: string; onSolve: (p: ExamPaper, questions: ReturnType<typeof paperQuestions>) => void }) {
  const all = usePapers()
  const sol = (p: ExamPaper) => (p.solution ? all?.find((x) => x.id === p.solution) : undefined)
  const [year, setYear] = useState('')
  const [kind, setKind] = useState('')
  const [trust, setTrust] = useState('')
  const [ai, setAi] = useState<ExamPaper | null>(null)
  if (all === null) return <p className="thinking">يُحمَّل فهرس أوراق الامتحانات…</p>
  const mine = all.filter((p) => (!subject || p.subject === subject) && !p.solutionOf)
  if (!mine.length) return <p className="muted">لا أوراق امتحانات محفوظة لهذه المادة بعد. أوراق امتحان أبريل 2020 من موقع حكومي أدناه.</p>
  const years = [...new Set(mine.map((p) => p.year).filter((y): y is number => !!y))].sort((a, b) => b - a)
  const kinds = [...new Set(mine.map((p) => p.kind))]
  const shown = mine
    .filter((p) => (!year || String(p.year ?? 'none') === year) && (!kind || p.kind === kind) && (!trust || (trust === 'official' ? !!p.official : !p.official)))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title, 'ar'))
  return (
    <section className="papers" aria-labelledby="papers-h">
      <h3 className="mini-h" id="papers-h">أوراق امتحانات الشهادة والتدريب ({num(mine.length)})</h3>
      <p className="muted small">
        «رسمية» فقط حين تدل الترويسة أو المصدر على ذلك؛ وغيرها أوراق تدريبية من مصادر عامة غير موثقة، لا تُنسب إلى مجلس الامتحانات. الحلول: لا نموذج إجابة رسمياً منشوراً إلا حيث يُذكر؛ وتصحيح رفيق لإجاباتك مقترح.
      </p>
      <AiSummary papers={mine} />
      <div className="papers-filters">
        <label className="field">
          <span>السنة</span>
          <select className="input" value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">كل السنوات</option>
            {years.map((y) => <option key={y} value={y}>{num(y)}</option>)}
            {mine.some((p) => !p.year) && <option value="none">سنة غير مذكورة</option>}
          </select>
        </label>
        <label className="field">
          <span>النوع</span>
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">كل الأنواع</option>
            {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
        <label className="field">
          <span>التوثيق</span>
          <select className="input" value={trust} onChange={(e) => setTrust(e.target.value)}>
            <option value="">الكل</option>
            <option value="official">رسمية بدليل</option>
            <option value="unofficial">تدريبية / غير موثقة</option>
          </select>
        </label>
      </div>
      <ul className="papers-list">
        {shown.map((p) => (
          <li key={p.id} className="paper" data-official={!!p.official || undefined}>
            <div className="grow">
              <strong>{p.title}</strong>
              <small className="muted">
                {p.subject} · {KIND_LABEL[p.kind]}{p.year ? ` · ${num(p.year)}` : ' · السنة غير مذكورة'}{p.session ? ` · ${p.session}` : ''} · {num(p.pages)} صفحة
              </small>
              <span className={p.official ? 'pill paper-ok' : 'pill paper-warn'}>
                {p.official ? <ShieldCheck aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />} {trustLabel(p)}
              </span>
              <small className="muted">
                المصدر: {p.source} · الحل: {p.answers === 'official' ? 'مفتاح إجابة بترويسة رسمية' : p.answers === 'unofficial' ? 'حل منشور من المصدر (غير مؤكد الرسمية)' : p.ai ? AI_STATE[aiState(p)!] : 'غير متوفر (تصحيح رفيق مقترح بعد التسليم)'}
                {p.note ? ` · ${p.note}` : ''}
              </small>
            </div>
            <div className="paper-actions">
              <button className="btn btn-sm" onClick={() => openPage({ bookId: paperBookId(p), page: 1 })}>
                <BookOpenText aria-hidden="true" /> اقرأ الورقة
              </button>
              {sol(p) && (
                <button className="btn btn-sm" onClick={() => openPage({ bookId: paperBookId(sol(p)!), page: 1 })} title="افتحه بعد أن تحل الورقة">
                  <KeyRound aria-hidden="true" /> الحل
                </button>
              )}
              {hasAiFile(p) && (
                <button className="btn btn-sm" data-ai-state={aiState(p)!} onClick={() => setAi(p)} title={AI_STATE[aiState(p)!]}>
                  {aiState(p) === 'pending' ? <TriangleAlert aria-hidden="true" /> : <Sparkles aria-hidden="true" />} {aiState(p) === 'pending' ? 'حل تدريبي غير متحقق منه' : 'حل تدريبي (رفيق)'}
                </button>
              )}
              <button className="btn btn-sm btn-primary" onClick={() => onSolve(p, paperQuestions(p))}>
                <Play aria-hidden="true" /> حلّ الورقة
              </button>
              <a className="btn btn-sm" href={p.sourceUrl} target="_blank" rel="noreferrer" title="صفحة المصدر الأصلية">
                <ExternalLink aria-hidden="true" /> المصدر
              </a>
            </div>
          </li>
        ))}
        {!shown.length && <li className="muted">لا أوراق بهذه التصفية.</li>}
      </ul>
      {ai && <AiSolutionDialog paper={ai} onClose={() => setAi(null)} />}
    </section>
  )
}

/** العدد الحقيقي للحلول التدريبية لأوراق هذه المادة بلا مفتاح إجابة منشور، بحسب حالتها */
function AiSummary({ papers }: { papers: ExamPaper[] }) {
  const t = papers.filter((p) => p.ai)
  if (!t.length) return null
  const n = (st: string) => t.filter((p) => aiState(p) === st).length
  const parts = [
    ['verified', 'مكتمل ومتحقق منه'],
    ['complete', 'مكتمل (مادة لغوية/إنسانية)'],
    ['pending', 'مكتمل وينتظر التحقق'],
    ['failed', 'فشل وسيُعاد'],
    ['none', 'لم يُحل بعد'],
  ].filter(([k]) => n(k))
  return (
    <p className="muted small ai-summary" data-testid="ai-summary">
      حلول رفيق التدريبية لـ{num(t.length)} ورقة بلا مفتاح إجابة منشور: {parts.map(([k, l]) => `${l} ${num(n(k))}`).join(' · ')}.
    </p>
  )
}
