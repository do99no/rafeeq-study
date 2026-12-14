import type { StudentData } from '../types'
import { currentUser } from '../services/server/account'

/**
 * مواد كل طالب: أمنة كل المواد عدا العلوم الهندسية، ومحمد كل المواد عدا الأحياء (وحسابا التجربة مثلهما).
 * القاعدة نفسها في الخادم (worker/placement.mjs) تمنع الدروس والاختبارات والخطة؛ وهنا تُخفى المادة من كل الواجهة
 * دون حذف أي بيانات: ما سبق تنزيله أو حفظه يبقى كما هو ولا يظهر.
 */
const EXCLUDED: Record<string, string> = { amna: 'العلوم الهندسية', qa_bio: 'العلوم الهندسية', mohamed: 'الأحياء', qa_eng: 'الأحياء' }

/** مواد المنصة الثماني (علوم الحاسوب والتربية المسيحية خارج نطاقها) */
export const ALL_SUBJECTS = ['الرياضيات', 'الفيزياء', 'الكيمياء', 'الأحياء', 'العلوم الهندسية', 'اللغة العربية', 'اللغة الإنجليزية', 'التربية الإسلامية']
/**
 * المواد الممنوعة على المستخدم: من الخادم (المواد المسموحة التي يحددها المسؤول في «إدارة المستخدمين»)،
 * وإلا القاعدة الأصلية بالمعرّف. الخادم يفرضها في كل مسار؛ هنا تُخفى من الواجهة فقط.
 */
export function excludedSubjects(userId?: string): string[] {
  const me = currentUser()
  if (!userId && me?.role === 'student' && Array.isArray(me.subjects)) return ALL_SUBJECTS.filter((s) => !me.subjects!.includes(s))
  const id = userId ?? (me?.role === 'student' ? me.id : undefined)
  return id && EXCLUDED[id] ? [EXCLUDED[id]] : []
}
/** للتوافق: أول مادة ممنوعة (أو لا شيء) */
export const excludedSubject = (userId?: string) => excludedSubjects(userId)[0]
export const subjectAllowed = (subject?: string, userId?: string) => !subject || !excludedSubjects(userId).includes(subject)

let last: { data: StudentData; x?: string; out: StudentData } | undefined
/** بيانات الطالب كما تُعرض: دون كتب المادة المستثناة ودفاترها ومخرجاتها وأخطائها */
export function visibleData(data: StudentData): StudentData {
  const xs = excludedSubjects()
  if (!xs.length) return data
  const x = xs.join('|')
  if (last && last.data === data && last.x === x) return last.out
  const hiddenBooks = new Set(data.books.filter((b) => !!b.subject && xs.includes(b.subject)).map((b) => b.id))
  const hiddenNbs = new Set(data.notebooks.filter((n) => (!!n.subject && xs.includes(n.subject)) || (n.bookIds.length > 0 && n.bookIds.every((id) => hiddenBooks.has(id)))).map((n) => n.id))
  if (!hiddenBooks.size && !hiddenNbs.size) return (last = { data, x, out: data }).out
  const outputs = data.outputs.filter((o) => !hiddenNbs.has(o.notebookId))
  const outIds = new Set(outputs.map((o) => o.id))
  const out: StudentData = {
    ...data,
    books: data.books.filter((b) => !hiddenBooks.has(b.id)),
    notebooks: data.notebooks.filter((n) => !hiddenNbs.has(n.id)).map((n) => (n.bookIds.some((id) => hiddenBooks.has(id)) ? { ...n, bookIds: n.bookIds.filter((id) => !hiddenBooks.has(id)) } : n)),
    outputs,
    attempts: data.attempts.filter((a) => outIds.has(a.outputId) || !data.outputs.some((o) => o.id === a.outputId)),
    studied: Object.fromEntries(Object.entries(data.studied).filter(([, s]) => !hiddenBooks.has(s.bookId))),
    mistakes: data.mistakes.filter((m) => !hiddenBooks.has(m.bookId)),
  }
  last = { data, x, out }
  return out
}
