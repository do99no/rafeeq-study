import { useEffect, useState } from 'react'
import { canSpeak, speak, stopSpeaking } from '../../lib/speech'
import { cachedSpoken, spokenScript } from '../../services/study/spoken'
import { logEvent, setTask } from '../../services/server/tracker'
import { Maximize2, Minimize2, Pencil, Printer, Type, Volume2, VolumeX } from 'lucide-react'
import { printOutput } from '../../lib/print'
import { actions, getState } from '../../store/store'
import { toast } from '../../store/toast'
import type { StudyOutput } from '../../types'
import { Dialog } from '../Dialog'
import { RichText } from '../RichText'
import { CardsView } from './CardsView'
import { MapCanvas } from './MapCanvas'
import { MatchView } from './MatchView'
import { QuizView } from './QuizView'

function NoteView({ output, text, onDone }: { output: StudyOutput; text: string; onDone: () => void }) {
  const [title, setTitle] = useState(output.title)
  const [body, setBody] = useState(text)
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        actions.editNote(output.id, title.trim() || 'ملاحظة', body)
        toast('تم حفظ الملاحظة.')
        onDone()
      }}
    >
      <label className="field">
        <span>العنوان</span>
        <input maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="field">
        <span>{output.data.kind === 'note' ? 'الملاحظة' : 'النص'}</span>
        <textarea className="input note-area" rows={9} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      {output.data.kind !== 'quiz' && output.data.kind !== 'cards' && output.data.kind !== 'mindmap' && output.data.citations.length > 0 && <RichText text="" citations={output.data.citations} />}
      <div className="dialog-actions">
        <button className="btn btn-primary">حفظ</button>
      </div>
    </form>
  )
}

/** prepared: محتوى جاهز من الدرس يُعرض دون تعديل، مع بيان مصدره */
export default function OutputDialog({ output, onClose, prepared }: { output: StudyOutput; onClose: () => void; prepared?: string }) {
  const { data } = output
  const [editing, setEditing] = useState(false)
  const [reading, setReading] = useState(false)
  // حجم نص القراءة (يُحفظ على الجهاز) ووضع التركيز
  const [scale, setScale] = useState(() => { try { return Number(localStorage.getItem('rafeeq-read-scale') ?? 0) || 0 } catch { return 0 } })
  const [focusMode, setFocusMode] = useState(false)
  const readable = data.kind === 'summary' || data.kind === 'compare' || data.kind === 'note'
  useEffect(() => () => stopSpeaking(), [])
  // وقت المراجعة يُنسب إلى نوعها
  useEffect(() => {
    setTask(data.kind === 'quiz' ? 'quiz' : data.kind === 'cards' ? 'cards' : 'review')
    logEvent('output_open', output.title)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [output.id])
  return (
    <Dialog
      variant="wide"
      back="رجوع إلى الدرس"
      title={output.title}
      onClose={onClose}
      data={{ scale: String(scale), focus: String(focusMode) }}
      tools={readable ? (
        <span className="read-tools">
          <button className="icon-btn" onClick={() => { const n = (scale + 1) % 3; setScale(n); try { localStorage.setItem('rafeeq-read-scale', String(n)) } catch { /* بلا تخزين */ } }} aria-label="حجم النص" title="حجم النص"><Type /></button>
          <button className="icon-btn" aria-pressed={focusMode} onClick={() => setFocusMode(!focusMode)} aria-label="وضع التركيز" title="وضع التركيز">{focusMode ? <Minimize2 /> : <Maximize2 />}</button>
        </span>
      ) : undefined}
    >
      {prepared && <p className="ready-tag">{prepared}</p>}
      <div className="btn-row">
        {canSpeak && (data.kind === 'summary' || data.kind === 'compare' || data.kind === 'note') && (
          <button className="btn btn-sm" aria-pressed={reading} onClick={() => { if (reading) { stopSpeaking(); setReading(false) } else { const s = getState().data.settings; setReading(true); const end = () => setReading(false); if ((s.voiceStyle ?? 'fusha') === 'fusha') speak(data.text, { voice: s.voice, rate: s.rate, onEnd: end, title: output.title }); else { if (!cachedSpoken(output.id)) toast('يجهّز رفيق الشرح الصوتي…'); void spokenScript(output.id, data.text, new AbortController().signal).then((sc) => speak(sc ?? data.text, { voice: s.voice, rate: s.rate, egyptian: !!sc, onEnd: end, title: output.title })) } } }}>
            {reading ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />} {reading ? 'إيقاف القراءة' : 'استمع'}
          </button>
        )}
        <button className="btn btn-sm" onClick={() => printOutput(output) || toast('اسمح للموقع بفتح نافذة جديدة لطباعة هذه الورقة.')}>
          <Printer aria-hidden="true" /> {data.kind === 'quiz' ? 'طباعة مع نموذج الإجابة' : 'طباعة أو حفظ PDF'}
        </button>
      </div>
      {(data.kind === 'summary' || data.kind === 'compare') &&
        (editing ? (
          <NoteView output={output} text={data.text} onDone={() => setEditing(false)} />
        ) : (
          <>
            <div hidden={!!prepared}>
              <button className="btn btn-sm" onClick={() => setEditing(true)}>
                <Pencil aria-hidden="true" /> تعديل
              </button>
            </div>
            <RichText text={data.text} citations={data.citations} />
          </>
        ))}
      {data.kind === 'note' && <NoteView output={output} text={data.text} onDone={onClose} />}
      {data.kind === 'quiz' && <QuizView output={output} questions={data.questions} onClose={onClose} />}
      {data.kind === 'cards' && output.id.endsWith('-match') && <MatchView cards={data.cards} />}
      {data.kind === 'cards' && !output.id.endsWith('-match') && <CardsView outputId={output.id} cards={data.cards} known={data.known} />}
      {data.kind === 'mindmap' && <MapCanvas root={data.root} kind={data.style ?? 'mind'} title={output.title} />}
    </Dialog>
  )
}
