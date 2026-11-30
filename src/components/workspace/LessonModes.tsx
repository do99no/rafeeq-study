import { useEffect, useRef, useState } from 'react'
import { BookmarkCheck, BookmarkPlus, Sparkles } from 'lucide-react'
import { toolData, type LessonPack } from '../../services/study/lessonPack'
import { logEvent, setTask } from '../../services/server/tracker'
import { actions, getState, useData } from '../../store/store'
import { toast } from '../../store/toast'
import type { Notebook } from '../../types'
import { Dialog } from '../Dialog'
import { RichText } from '../RichText'
import { CauseMap, CompareView, ExamplesView, SequenceFlow, SolveSteps, visualOk } from '../outputs/LessonVisuals'
import { MapCanvas } from '../outputs/MapCanvas'
import { packLabel } from './toolIcons'
import { ICONS } from './toolIcons'

export { modeLabel, modeOrder, modesOf, type ModeView } from './toolIcons'
import { modeLabel, modesOf, type ModeView } from './toolIcons'

const MAPS: ModeView[] = ['concept', 'mindmap']
const KEY = 'rafeeq-mode'

function Body({ p, t }: { p: LessonPack; t: ModeView }) {
  if (MAPS.includes(t)) {
    const d = toolData(p, t)
    return d.kind === 'mindmap' ? <MapCanvas key={t} root={d.root} kind={t === 'concept' ? 'concept' : 'mind'} title={`${modeLabel(t, p.subject)}: ${p.title}`} /> : null
  }
  const raw = t === 'terms' || t === 'mistakes' ? '' : ((p.modes?.[t as 'zero'] as string | undefined) ?? '')
  if (t === 'sequence' && visualOk.sequence(raw)) return <SequenceFlow p={p} text={raw} />
  if (t === 'solve' && visualOk.solve(raw)) return <SolveSteps key={p.sectionId} p={p} text={raw} />
  if (t === 'cause' && visualOk.cause(raw)) return <CauseMap p={p} text={raw} />
  if (t === 'compare' && visualOk.compare(raw)) return <CompareView p={p} text={raw} />
  if (t === 'examples' && visualOk.examples(raw)) return <ExamplesView key={p.sectionId} p={p} text={raw} />
  const d = toolData(p, t)
  return d.kind === 'summary' ? <RichText text={d.text} citations={d.citations} /> : null
}

/**
 * مساحة «اشرحه بطريقة أخرى»: كل الطرق المحفوظة للدرس في مكان واحد، ينتقل الطالب بينها دون رجوع ودون أي طلب ذكاء اصطناعي.
 * تُتذكر آخر طريقة اختارها، ويمكن حفظ أي طريقة في محفوظاته.
 */
export function LessonModes({ notebook, pack: p, start, onClose }: { notebook: Notebook; pack: LessonPack; start?: ModeView; onClose: () => void }) {
  const list = modesOf(p)
  const remembered = (() => { try { return localStorage.getItem(KEY) as ModeView | null } catch { return null } })()
  const [t, setT] = useState<ModeView>(start && list.includes(start) ? start : remembered && list.includes(remembered) ? remembered : list[0])
  const outputs = useData().outputs
  const id = `pk-${p.bookId}-${p.sectionId}-${t}`
  const saved = outputs.some((o) => o.id === id)
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setTask('review')
    logEvent('output_open', `${modeLabel(t, p.subject)}: ${p.title}`)
    try { localStorage.setItem(KEY, t) } catch { /* بلا تخزين */ }
    bar.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t])
  const save = () => {
    if (saved || getState().data.outputs.some((o) => o.id === id)) return
    actions.addOutput({ id, notebookId: notebook.id, title: `${modeLabel(t, p.subject)}: ${p.title}`, createdAt: Date.now(), data: toolData(p, t) })
    toast('حُفظت في «المحفوظات» ضمن أدوات الدرس.')
  }
  return (
    <Dialog variant="wide" back="رجوع إلى الدرس" title={`اشرحه بطريقة أخرى: ${p.title}`} onClose={onClose} data={{ modes: t }}>
      <div className="modes-bar" ref={bar} role="tablist" aria-label="طرق الشرح">
        {list.map((m) => {
          const Icon = ICONS[m]
          return (
            <button key={m} role="tab" aria-selected={m === t} className="mode-chip" onClick={() => setT(m)}>
              <Icon aria-hidden="true" /> {modeLabel(m, p.subject)}
            </button>
          )
        })}
      </div>
      <div className="modes-meta">
        <p className="ready-tag">
          <Sparkles aria-hidden="true" /> {t === 'terms' || t === 'mindmap' ? packLabel(p) : 'من إعداد رفيق ولم يراجعه معلم، ومبني على صفحات الكتاب المذكورة.'}
        </p>
        <button className="btn btn-sm" onClick={save} disabled={saved} aria-live="polite">
          {saved ? <BookmarkCheck aria-hidden="true" /> : <BookmarkPlus aria-hidden="true" />} {saved ? 'محفوظة في محفوظاتك' : 'احفظها'}
        </button>
      </div>
      <div className="modes-body" role="tabpanel" aria-label={modeLabel(t, p.subject)}>
        <Body key={t} p={p} t={t} />
      </div>
    </Dialog>
  )
}
