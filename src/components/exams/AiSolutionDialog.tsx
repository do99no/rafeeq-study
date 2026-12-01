import { useEffect, useState } from 'react'
import { ShieldCheck, TriangleAlert } from 'lucide-react'
import { Dialog } from '../Dialog'
import { num } from '../../lib/format'
import { RichText } from '../RichText'
import { aiState, loadAiSolution, type AiSolution, type ExamPaper } from '../../services/study/examPapers'

/** الحل التدريبي الذي أعده رفيق لورقة امتحان: موسوم بوضوح، وما اختلف فيه الحل المستقل معلّم */
export function AiSolutionDialog({ paper, onClose }: { paper: ExamPaper; onClose: () => void }) {
  const [sol, setSol] = useState<AiSolution | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    void loadAiSolution(paper).then(setSol).catch(() => setErr(true))
  }, [paper])
  return (
    <Dialog variant="wide" back="رجوع إلى الأوراق" title={`حل تدريبي: ${paper.title}`} onClose={onClose}>
      <p className="insight ai-sol-note">
        <TriangleAlert aria-hidden="true" /> حل تدريبي أعده رفيق من الورقة نفسها، وليس نموذج إجابة رسمياً ولم يراجعه معلم. حلّ الورقة أولاً ثم قارن.
      </p>
      {paper.ai?.science && (
        <p className={aiState(paper) === 'verified' ? 'pill paper-ok' : 'pill paper-warn'} data-testid="ai-state">
          {aiState(paper) === 'verified' ? <ShieldCheck aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}{' '}
          {aiState(paper) === 'verified'
            ? paper.ai.disputed
              ? `مكتمل ومتحقق منه: حلّه نموذج ثانٍ مستقلاً من نص الأسئلة؛ اتفقا في ${num(paper.ai.agreed ?? 0)} جزءاً واختلفا في ${num(paper.ai.disputed)} (أدناه)`
              : `مكتمل ومتحقق منه: حلّه نموذج ثانٍ مستقلاً واتفق الحلان${paper.ai.agreed ? ` في ${num(paper.ai.agreed)} جزءاً` : ''}`
            : 'مكتمل وينتظر التحقق المستقل: لم يُراجَع بحل ثانٍ بعد، فلا تعتمد على إجاباته وتحقق منها بنفسك'}
        </p>
      )}
      {err && <p className="warn">تعذّر تحميل الحل. تحقق من الاتصال.</p>}
      {!sol && !err && <p className="thinking">يُحمَّل الحل…</p>}
      {sol && sol.disputed.length > 0 && (
        <section className="ai-sol-disputed">
          <h3 className="mini-h">⚠ مواضع تحتاج مراجعة (اختلف فيها الحلان؛ لا تعتمد أياً منهما دون تحقق)</h3>
          <ul>
            {sol.disputed.map((d, i) => (
              <li key={i}><b>{d.q}</b>: {d.theirs ? <>الحل أدناه «{d.theirs}»، </> : null}الحل الثاني «{d.mine}» — {d.why}</li>
            ))}
          </ul>
        </section>
      )}
      {sol && !!sol.unreadable && <p className="muted small">⚠ {num(sol.unreadable)} موضعاً غير مقروء في الورقة الممسوحة، فلم يُخترع نصه: ارجع إلى الورقة نفسها.</p>}
      {sol && <RichText text={sol.md} />}
    </Dialog>
  )
}
