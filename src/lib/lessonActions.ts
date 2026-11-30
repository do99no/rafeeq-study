import { BookOpenText, FileText, GraduationCap, Moon, Network, type LucideIcon } from 'lucide-react'
import { ICONS } from '../components/workspace/toolIcons'
import { modeLabel, modesOf, type ModeView } from '../components/workspace/toolIcons'
import { hasTool, PACK_TOOLS, type LessonPack, type PackTool } from '../services/study/lessonPack'

/**
 * أدوات الدرس كقائمة واحدة يشترك فيها الشريط الجانبي الرئيسي (في كل الصفحات) وقائمة مساحة المادة.
 * الضغط على أداة من خارج مساحة المادة يفتح الدرس ثم ينفّذها هناك (طلب منتظر، مثل queueAsk).
 */
export type LessonAction = { t: 'pack'; tool: PackTool } | { t: 'unit'; which: 'summary' | 'final' | 'map' } | { t: 'pages' } | { t: 'teach' }
export interface ToolItem { key: string; label: string; group: string; icon: LucideIcon; n?: number; main?: boolean; action: LessonAction }

const MAIN: PackTool[] = ['explain', 'short', 'mindmap']
const countOf = (p: LessonPack, t: PackTool) => (t === 'cards' ? p.cards.length : t.startsWith('quiz') ? p.quiz.filter((q) => q.level === t.slice(5)).length : t === 'worksheet' ? p.worksheet.length : t === 'qa' ? p.qa.length : 0)

export function toolItems(p: LessonPack, unit?: { title: string; ready: number } | null): ToolItem[] {
  const tools = PACK_TOOLS.filter((t) => hasTool(p, t.id))
  const modes = modesOf(p).filter((m) => m !== 'mindmap' && m !== 'terms' && m !== 'mistakes')
  const it = (t: PackTool, group: string, label = PACK_TOOLS.find((x) => x.id === t)!.label, main = false): ToolItem => ({ key: t, label, group, icon: ICONS[t], n: countOf(p, t), main, action: { t: 'pack', tool: t } })
  const ug = unit ? `الوحدة كلها: ${unit.title}` : ''
  return [
    ...MAIN.filter((t) => hasTool(p, t)).map((t) => it(t, 'الأساسيات', t === 'short' ? 'الملخص' : t === 'mindmap' ? 'الخريطة الذهنية' : 'شرح الدرس', true)),
    ...modes.map((m: ModeView) => it(m, 'اشرحه بطريقة أخرى', modeLabel(m, p.subject))),
    ...tools.filter((t) => t.group === 'read' && !MAIN.includes(t.id)).map((t) => it(t.id, 'اقرأ وراجع', t.id === 'terms' || t.id === 'mistakes' ? modeLabel(t.id, p.subject) : t.label)),
    { key: 'pages', label: 'صفحات الكتاب', group: 'اقرأ وراجع', icon: BookOpenText, action: { t: 'pages' } },
    ...tools.filter((t) => t.group === 'practice').map((t) => it(t.id, 'تدرّب')),
    ...(unit
      ? [
          { key: 'u-sum', label: 'ملخص الوحدة', group: ug, icon: FileText, n: unit.ready, action: { t: 'unit', which: 'summary' } },
          { key: 'u-final', label: 'مراجعة الوحدة قبل الامتحان', group: ug, icon: Moon, action: { t: 'unit', which: 'final' } },
          { key: 'u-map', label: 'خريطة الوحدة', group: ug, icon: Network, action: { t: 'unit', which: 'map' } },
        ] satisfies ToolItem[]
      : []),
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
