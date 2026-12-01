import { BookOpenText, ChartNoAxesColumn, FileCheck, FileText, GraduationCap, MessagesSquare, Moon, Network, type LucideIcon } from 'lucide-react'
import { ICONS } from '../components/workspace/toolIcons'
import { modeLabel, modesOf, type ModeView } from '../components/workspace/toolIcons'
import { hasTool, PACK_TOOLS, type LessonPack, type PackTool } from '../services/study/lessonPack'

/**
 * أدوات الدرس في سبع مجموعات بحسب غرض الطالب (القراءة، الفهم، التلخيص، الحفظ، التطبيق، التقييم، المدرس)،
 * يشترك فيها الشريط الجانبي ومساحة الدرس والبحث السريع. لا تظهر أداة ليس لها محتوى في الدرس،
 * وأسماء طرق الشرح تناسب المادة (خطوات الحل للعلوم، أمثلة وتطبيقات للغات…).
 * الضغط على أداة من خارج مساحة الدرس يفتح الدرس ثم ينفّذها هناك (طلب منتظر، مثل queueAsk).
 */
export type LessonAction =
  | { t: 'pack'; tool: PackTool }
  | { t: 'unit'; which: 'summary' | 'final' | 'map' }
  | { t: 'pages' }
  | { t: 'teach' }
  | { t: 'chat' }
  | { t: 'section'; section: 'exams' | 'progress' | 'review' }
export interface ToolItem { key: string; label: string; group: string; icon: LucideIcon; n?: number; main?: boolean; action: LessonAction }

export const GROUPS = ['المدرس الذكي', 'القراءة', 'الفهم والشرح', 'التلخيص والتنظيم', 'الحفظ والمراجعة', 'التطبيق والتدريب', 'التقييم'] as const
const countOf = (p: LessonPack, t: PackTool) => (t === 'cards' ? p.cards.length : t.startsWith('quiz') ? p.quiz.filter((q) => q.level === t.slice(5)).length : t === 'worksheet' ? p.worksheet.length : t === 'qa' ? p.qa.length : 0)

export function toolItems(p: LessonPack, unit?: { title: string; ready: number } | null): ToolItem[] {
  const has = (t: PackTool) => hasTool(p, t)
  const label = (t: PackTool) => PACK_TOOLS.find((x) => x.id === t)!.label
  const it = (t: PackTool, group: string, l = label(t), main = false): ToolItem => ({ key: t, label: l, group, icon: ICONS[t], n: countOf(p, t), main, action: { t: 'pack', tool: t } })
  const modes = new Set(modesOf(p))
  const mode = (m: ModeView, group: string) => (modes.has(m) ? [it(m, group, modeLabel(m, p.subject))] : [])
  const pick = (ts: PackTool[], group: string, names: Partial<Record<PackTool, string>> = {}) => ts.filter(has).map((t) => it(t, group, names[t] ?? label(t)))
  const [tutor, read, understand, organize, memorize, apply, assess] = GROUPS
  return [
    { key: 'teach', label: 'ادرس مع رفيق خطوة بخطوة', group: tutor, icon: GraduationCap, main: true, action: { t: 'teach' } },
    { key: 'chat', label: 'اسأل المدرس عن هذا الدرس', group: tutor, icon: MessagesSquare, action: { t: 'chat' } },
    ...pick(['explain'], read, { explain: 'قراءة الدرس مشروحاً' }).map((x) => ({ ...x, main: true })),
    { key: 'pages', label: 'صفحات الكتاب الأصلية', group: read, icon: BookOpenText, action: { t: 'pages' } },
    ...pick(['guide'], read),
    ...(['zero', 'simple', 'detailed', 'solve', 'examples', 'compare', 'cause', 'sequence'] as ModeView[]).flatMap((m) => mode(m, understand)),
    ...pick(['points'], understand),
    ...pick(['short', 'full'], organize).map((x) => (x.key === 'short' ? { ...x, main: true } : x)),
    ...mode('mindmap', organize),
    ...mode('concept', organize),
    ...mode('terms', organize),
    ...pick(['cards', 'match', 'final'], memorize),
    ...pick(['quiz-easy', 'quiz-medium', 'quiz-hard', 'qa', 'worksheet'], apply, { 'quiz-easy': 'اختبر نفسك: سهل', 'quiz-medium': 'اختبر نفسك: متوسط', 'quiz-hard': 'اختبر نفسك: صعب' }),
    ...mode('mistakes', assess),
    ...(unit
      ? ([
          { key: 'u-sum', label: `ملخص الوحدة: ${unit.title}`, group: assess, icon: FileText, n: unit.ready, action: { t: 'unit', which: 'summary' } },
          { key: 'u-final', label: 'مراجعة الوحدة قبل الامتحان', group: assess, icon: Moon, action: { t: 'unit', which: 'final' } },
          { key: 'u-map', label: 'خريطة الوحدة', group: assess, icon: Network, action: { t: 'unit', which: 'map' } },
        ] satisfies ToolItem[])
      : []),
    { key: 's-exams', label: 'اختبارات المادة وامتحاناتها السابقة', group: assess, icon: FileCheck, action: { t: 'section', section: 'exams' } },
    { key: 's-progress', label: 'نتائجي ونقاط ضعفي في المادة', group: assess, icon: ChartNoAxesColumn, action: { t: 'section', section: 'progress' } },
  ]
}
export const TEACH_ICON = GraduationCap

/** تطبيع البحث العربي: بلا تشكيل، والهمزات ألف، والتاء المربوطة هاء، والألف المقصورة ياء */
export const normAr = (x: string) => x.replace(/[ً-ٰٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase().trim()

let pending: { notebookId: string; a: LessonAction } | null = null
const subs = new Set<() => void>()
export function queueAction(notebookId: string, a: LessonAction) {
  pending = { notebookId, a }
  subs.forEach((f) => f())
}
export const hasAction = (notebookId: string) => pending?.notebookId === notebookId
export function takeAction(notebookId: string) {
  if (pending?.notebookId !== notebookId) return null
  const a = pending.a
  pending = null
  return a
}
export function onAction(f: () => void) {
  subs.add(f)
  return () => void subs.delete(f)
}
