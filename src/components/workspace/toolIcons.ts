import { ArrowLeftRight, BookOpenCheck, CircleHelp, ClipboardList, Columns2, FileText, Footprints, GitBranch, Layers, Lightbulb, ListChecks, ListOrdered, Microscope, Moon, Network, Shuffle, Sparkles, Sprout, Target, TriangleAlert, Workflow, Zap, type LucideIcon } from 'lucide-react'
import type { LessonPack, PackTool } from '../../services/study/lessonPack'

/** أيقونة كل أداة من أدوات الدرس (موحدة في الأدوات والمحادثة ومساحة «اشرحه بطريقة أخرى») */
export const ICONS: Record<PackTool, LucideIcon> = {
  explain: BookOpenCheck, full: FileText, short: Zap, final: Moon, guide: ClipboardList, terms: Target, points: Sparkles, mistakes: TriangleAlert,
  mindmap: Network, match: Shuffle, qa: CircleHelp, cards: Layers, 'quiz-easy': ListChecks, 'quiz-medium': ListChecks, 'quiz-hard': ListChecks, worksheet: ClipboardList,
  zero: Sprout, simple: Lightbulb, detailed: Microscope, solve: Footprints, examples: ListOrdered, compare: Columns2, cause: ArrowLeftRight, sequence: Workflow, concept: GitBranch,
}

export const packLabel = (p: LessonPack) => (p.status === 'reviewed' ? 'محتوى جاهز راجعه المسؤول' : 'محتوى جاهز أعدّه رفيق من صفحات الكتاب، ولم يراجعه معلم')
