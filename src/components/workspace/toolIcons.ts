import { ArrowLeftRight, BookOpenCheck, CircleHelp, ClipboardList, Columns2, FileText, Footprints, GitBranch, Layers, Lightbulb, ListChecks, ListOrdered, Microscope, Moon, Network, Shuffle, Sparkles, Sprout, Target, TriangleAlert, Workflow, Zap, type LucideIcon } from 'lucide-react'
import { hasTool, type LessonPack, type PackTool } from '../../services/study/lessonPack'

/** أيقونة كل أداة من أدوات الدرس (موحدة في الأدوات والمحادثة ومساحة «اشرحه بطريقة أخرى») */
export const ICONS: Record<PackTool, LucideIcon> = {
  explain: BookOpenCheck, full: FileText, short: Zap, final: Moon, guide: ClipboardList, terms: Target, points: Sparkles, mistakes: TriangleAlert,
  mindmap: Network, match: Shuffle, qa: CircleHelp, cards: Layers, 'quiz-easy': ListChecks, 'quiz-medium': ListChecks, 'quiz-hard': ListChecks, worksheet: ClipboardList,
  zero: Sprout, simple: Lightbulb, detailed: Microscope, solve: Footprints, examples: ListOrdered, compare: Columns2, cause: ArrowLeftRight, sequence: Workflow, concept: GitBranch,
}

export const packLabel = (p: LessonPack) => (p.status === 'reviewed' ? 'محتوى جاهز راجعه المسؤول' : 'محتوى جاهز أعدّه رفيق من صفحات الكتاب، ولم يراجعه معلم')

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
