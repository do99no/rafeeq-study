import { useSyncExternalStore } from 'react'
import { subjectAllowed } from '../../lib/subjects'
import { hasPdf, putPdf } from '../books/db'

/**
 * أوراق امتحانات الشهادة السودانية والتدريب: ملفات PDF مشفرة بمفتاح المكتبة في Workers KV (تُعطى بجلسة فقط)،
 * وفهرسها exams/index.bin على الموقع. تُفتح في عارض الكتب نفسه بمعرّف ex-<id>، وتُحل في وضع الامتحان.
 * التصنيف صريح: «رسمية» فقط بدليل (ترويسة مجلس الامتحانات أو مصدر حكومي)، وغيرها «تدريبية — المصدر غير موثق».
 */
export interface ExamPaper {
  id: string
  subject: string
  title: string
  year: number | null
  session: string | null
  kind: 'past' | 'mock' | 'model' | 'practice'
  /** الدليل على الرسمية إن وُجد (نص الترويسة أو المصدر الحكومي) */
  official: string | null
  source: string
  sourceUrl: string
  pages: number
  file: string
  answers: 'official' | 'unofficial' | null
  note?: string
  /** مفتاح إجابة هذه الورقة (عنصر مستقل في الفهرس) */
  solution?: string
  /** هذا العنصر مفتاح إجابة لورقة أخرى: لا يظهر في القائمة بل زراً على ورقته */
  solutionOf?: string
  /**
   * حل تدريبي أعده رفيق (ليس نموذجاً رسمياً). state: verified مكتمل ومتحقق منه بحل مستقل ثانٍ · pending مكتمل وينتظر التحقق
   * · complete مادة لغوية/إنسانية (لا يلزمها حل ثانٍ) · failed فشلت المحاولة وستُعاد · none لم يُحل بعد. file فقط حين يوجد حل.
   */
  ai?: { state: AiState; file?: string; verified?: boolean; disputed?: number; agreed?: number | null; science: boolean }
}
export type AiState = 'verified' | 'pending' | 'complete' | 'failed' | 'none'
export interface AiSolution { md: string; verified: boolean; disputed: { q: string; mine: string; theirs?: string; why: string }[]; agreed?: number | null; unreadable?: number; model: string; verifier?: string | null; at: number }
/** وصف حالة الحل التدريبي للطالب */
export const AI_STATE: Record<AiState, string> = {
  verified: 'حل تدريبي مكتمل ومتحقق منه بحل مستقل ثانٍ',
  pending: 'حل تدريبي مكتمل وينتظر التحقق المستقل: لا تعتمد عليه بعد',
  complete: 'حل تدريبي مكتمل (مادة لغوية/إنسانية)',
  failed: 'لم يُحل: فشلت المحاولة وستُعاد',
  none: 'لم يُحل بعد',
}
/** حالة الحل (والفهرس الأقدم بلا state يُستنتج منه) */
export const aiState = (p: ExamPaper): AiState | null =>
  !p.ai ? null : p.ai.state ?? (!p.ai.file ? 'none' : !p.ai.science ? 'complete' : p.ai.verified ? 'verified' : 'pending')
/** هل للورقة حل يُفتح؟ */
export const hasAiFile = (p: ExamPaper) => !!p.ai?.file
/** يجلب الحل التدريبي ويفك تشفيره */
export async function loadAiSolution(p: ExamPaper): Promise<AiSolution> {
  const { unsealBytes } = await import('../books/library')
  const { apiBytes } = await import('../server/account')
  return JSON.parse(new TextDecoder().decode(await unsealBytes(await apiBytes('/papers/' + p.ai!.file))))
}
export const KIND_LABEL: Record<ExamPaper['kind'], string> = { past: 'امتحان سابق', mock: 'امتحان تجريبي', model: 'نموذج امتحان', practice: 'ورقة تدريب' }
export const trustLabel = (p: ExamPaper) => (p.official ? 'رسمية (بدليل الترويسة أو المصدر)' : p.kind === 'model' ? 'نموذج غير رسمي' : 'ورقة تدريبية — المصدر غير موثق')

let papers: ExamPaper[] | null = null
let loading: Promise<void> | null = null
const subs = new Set<() => void>()
function load() {
  loading ??= (async () => {
    try {
      const { fetchSealed } = await import('../books/library')
      const list = JSON.parse(new TextDecoder().decode(await fetchSealed('exams/index.bin'))) as ExamPaper[]
      // أوراق المادة المستثناة للطالب لا تظهر
      papers = list.filter((p) => subjectAllowed(p.subject))
    } catch {
      papers = []
      loading = null
    }
    subs.forEach((f) => f())
  })()
  return loading
}
export function usePapers(): ExamPaper[] | null {
  return useSyncExternalStore(
    (f) => (subs.add(f), void load(), () => void subs.delete(f)),
    () => papers,
  )
}
export const paperBookId = (p: ExamPaper) => `ex-${p.id}`
export const paperOf = (bookId: string) => (bookId.startsWith('ex-') ? papers?.find((p) => paperBookId(p) === bookId) : undefined)
export const solutionOf = (p: ExamPaper) => (p.solution ? papers?.find((x) => x.id === p.solution) : undefined)

/** ملف الورقة على هذا الجهاز (يُنزَّل ويُفك تشفيره مرة واحدة) */
export async function ensurePaperPdf(bookId: string): Promise<boolean> {
  if (await hasPdf(bookId)) return true
  await load()
  const p = paperOf(bookId)
  if (!p) return false
  // الملف من الخادم بجلسة الطالب (ليس منشوراً على الموقع)، ثم يُفك تشفيره على الجهاز
  const { unsealBytes } = await import('../books/library')
  const { apiBytes } = await import('../server/account')
  await putPdf(bookId, new Blob([await unsealBytes(await apiBytes('/papers/' + p.file))], { type: 'application/pdf' }))
  return true
}

/** حل الورقة داخل رفيق: مهمة لكل صفحة تُقرأ من الورقة نفسها، والتصحيح مقترح وليس نموذجاً رسمياً */
export function paperQuestions(p: ExamPaper) {
  return Array.from({ length: p.pages }, (_, i) => ({
    type: 'essay' as const, q: `أجب عن أسئلة الصفحة ${i + 1} من الورقة، بترقيمها كما في الورقة.`, answer: '', why: '', pageTask: true,
    origin: `${p.title} — ${trustLabel(p)}`,
    cite: { n: 1, bookId: paperBookId(p), bookTitle: p.title, page: i + 1, chunk: 0, quote: '' },
  }))
}
