import { BookOpenText, Layers, ListChecks, Shapes, WandSparkles } from 'lucide-react'
import { hasTool, type LessonPack, type PackTool } from '../../services/study/lessonPack'
import { num } from '../../lib/format'
import { modesOf } from './LessonModes'
import { ICONS } from './toolIcons'

interface Props {
  pack: LessonPack
  variant: 'tiles' | 'bar'
  onPack: (p: LessonPack, t: PackTool) => void
  onModes: (p: LessonPack) => void
  onTools?: () => void
  onPages?: () => void
}

/**
 * أدوات الدرس الأساسية أمام الطالب مباشرة: الشرح والملخص والخريطة الذهنية و«اشرحه بطريقة أخرى» والتدريب.
 * tiles: بطاقات كبيرة عند فتح الدرس. bar: شريط ثابت أعلى المحادثة لا يختفي أثناء الدراسة.
 */
export function LessonQuick({ pack: p, variant, onPack, onModes, onTools, onPages }: Props) {
  const modes = modesOf(p).filter((m) => m !== 'mindmap')
  const quiz: PackTool | undefined = (['quiz-easy', 'quiz-medium', 'quiz-hard'] as const).find((t) => hasTool(p, t))
  const items: { key: string; label: string; hint?: string; icon: typeof Layers; on: () => void; main?: boolean }[] = [
    ...(hasTool(p, 'explain') ? [{ key: 'explain', label: 'الشرح', hint: `${num(p.steps.length)} خطوات`, icon: ICONS.explain, on: () => onPack(p, 'explain') }] : []),
    ...(hasTool(p, 'short') ? [{ key: 'short', label: 'الملخص', hint: 'سريع وشامل', icon: ICONS.short, on: () => onPack(p, 'short') }] : []),
    ...(hasTool(p, 'mindmap') ? [{ key: 'mindmap', label: 'الخريطة الذهنية', hint: 'مرئية تفاعلية', icon: ICONS.mindmap, on: () => onPack(p, 'mindmap') }] : []),
    ...(modes.length ? [{ key: 'modes', label: 'اشرحه بطريقة أخرى', hint: `${num(modes.length)} طرق`, icon: Shapes, on: () => onModes(p), main: true }] : []),
    ...(hasTool(p, 'cards') ? [{ key: 'cards', label: 'البطاقات', hint: `${num(p.cards.length)} بطاقة`, icon: Layers, on: () => onPack(p, 'cards') }] : []),
    ...(quiz ? [{ key: 'quiz', label: 'اختبر نفسك', hint: `${num(p.quiz.length)} سؤالاً`, icon: ListChecks, on: () => onPack(p, quiz) }] : []),
    ...(variant === 'tiles' && onPages ? [{ key: 'pages', label: 'صفحات الكتاب', hint: `ص ${num(p.from)}${p.to > p.from ? `–${num(p.to)}` : ''}`, icon: BookOpenText, on: onPages }] : []),
    ...(onTools ? [{ key: 'tools', label: 'كل الأدوات', hint: 'ورقة عمل، مطابقة…', icon: WandSparkles, on: onTools }] : []),
  ]
  if (variant === 'bar')
    return (
      <nav className="lesson-quick" aria-label="أدوات الدرس السريعة">
        {items.map((x) => (
          <button key={x.key} className="lq-chip" data-main={x.main || undefined} onClick={x.on}>
            <x.icon aria-hidden="true" /> {x.label}
          </button>
        ))}
      </nav>
    )
  return (
    <div className="lesson-tiles" role="group" aria-label="أدوات الدرس">
      {items.map((x) => (
        <button key={x.key} className="lt-tile" data-key={x.key} onClick={x.on}>
          <span className="lt-icon" aria-hidden="true"><x.icon /></span>
          <span className="lt-label">{x.label}</span>
          {x.hint && <small className="muted">{x.hint}</small>}
        </button>
      ))}
    </div>
  )
}
