import { useEffect, useState } from 'react'
import { ShieldCheck, TriangleAlert } from 'lucide-react'
import { Dialog } from '../Dialog'
import { RichText } from '../RichText'
import { loadAiSolution, type AiSolution, type ExamPaper } from '../../services/study/examPapers'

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
        <p className={paper.ai.verified ? 'pill paper-ok' : 'pill paper-warn'}>
          {paper.ai.verified ? <ShieldCheck aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}{' '}
          {paper.ai.verified ? (paper.ai.disputed ? `راجعه حل مستقل ثانٍ؛ ${paper.ai.disputed} موضع اختلف فيه الحلان (أدناه)` : 'راجعه حل مستقل ثانٍ واتفق الحلان') : 'لم يُراجَع بحل مستقل بعد'}
        </p>
      )}
      {err && <p className="warn">تعذّر تحميل الحل. تحقق من الاتصال.</p>}
      {!sol && !err && <p className="thinking">يُحمَّل الحل…</p>}
      {sol && sol.disputed.length > 0 && (
        <section className="ai-sol-disputed">
          <h3 className="mini-h">⚠ مواضع تحتاج مراجعة (اختلف فيها الحلان؛ لا تعتمد أياً منهما دون تحقق)</h3>
          <ul>
            {sol.disputed.map((d, i) => (
              <li key={i}><b>{d.q}</b>: الحل الثاني «{d.mine}» — {d.why}</li>
            ))}
          </ul>
        </section>
      )}
      {sol && <RichText text={sol.md} />}
    </Dialog>
  )
}
