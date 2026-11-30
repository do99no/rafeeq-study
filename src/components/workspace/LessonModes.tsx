import { useEffect, useRef, useState } from 'react'
import { BookmarkCheck, BookmarkPlus, Sparkles } from 'lucide-react'
import { hasTool, toolData, type LessonPack, type PackTool } from '../../services/study/lessonPack'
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

/** الأنماط المتاحة في «اشرحه بطريقة أخرى» بترتيبها، ومعها ما يناسب المادة من أدوات الدرس */
export type ModeView = Extract<PackTool, 'zero' | 'simple' | 'detailed' | 'solve' | 'examples' | 'compare' | 'cause' | 'sequence' | 'concept' | 'mindmap' | 'terms' | 'mistakes'>
const SCIENCE = /الرياضيات|الفيزياء|الكيمياء|العلوم الهندسية/

/** أسماء تناسب طبيعة المادة */
export function modeLabel(t: ModeView, subject: string): string {
  const sci = SCIENCE.test(subject)
  const bio = /الأحياء/.test(subject)
  const lang = /اللغة/.test(subject)
  switch (t) {
    case 'zero': return 'من الصفر'
    case 'simple': return 'شرح مبسط'
    case 'detailed': return 'شرح تفصيلي'
    case 'solve': return sci ? 'خطوات الحل' : 'خطوة بخطوة'
    case 'examples': return sci ? 'أمثلة محلولة' : lang ? 'أمثلة وتطبيقات' : 'أمثلة إضافية'
    case 'compare': return 'جدول مقارنة'
    case 'cause': return sci ? 'إذا… فإن' : 'السبب والنتيجة'
    case 'sequence': return bio ? 'تسلسل العملية' : sci ? 'ترتيب الخطوات' : 'التسلسل'
    case 'concept': return 'خريطة المفاهيم'
    case 'mindmap': return 'الخريطة الذهنية'
    case 'terms': return sci ? 'القوانين والمصطلحات' : lang ? 'القواعد والمصطلحات' : 'المصطلحات'
    case 'mistakes': return 'أخطاء شائعة'
  }
}

/** ترتيب الأنماط: التسعة الأساسية أولاً، ثم ما يخص المادة */
export function modeOrder(subject: string): ModeView[] {
  const sci = SCIENCE.test(subject)
  const core: ModeView[] = ['zero', 'simple', 'detailed', 'solve', 'examples', 'compare', 'cause', 'sequence', 'concept']
  return [...core, 'mindmap', ...(sci ? (['terms', 'mistakes'] as const) : (['terms'] as const))]
}
export const modesOf = (p: LessonPack) => modeOrder(p.subject).filter((t) => hasTool(p, t))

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
