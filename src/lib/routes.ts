/**
 * مساحة المادة: كل مادة (دفتر) لها أقسامها تحت عنوانها:
 *   #/notebooks/<id>           نظرة عامة على المادة (التقدم، المتابعة، الوحدات والدروس)
 *   #/notebooks/<id>/lesson    مساحة الدرس (المدرس والشرح والأدوات)
 *   #/notebooks/<id>/books     كتب المادة وفهرسها
 *   #/notebooks/<id>/review    مراجعة المادة (البطاقات والملخصات المحفوظة…)
 *   #/notebooks/<id>/exams     اختبارات المادة وأوراق عملها
 *   #/notebooks/<id>/progress  تقدم المادة ونقاط ضعفها
 * ويمكن أن يتبع القسم نوع فرعي: /review/cards، /exams/sheets.
 */
export const SUBJECT_SECTIONS = ['overview', 'lesson', 'books', 'review', 'exams', 'progress'] as const
export type SubjectSection = (typeof SUBJECT_SECTIONS)[number]

export function parseNotebook(path: string): { id: string; section: SubjectSection; sub?: string } | null {
  const m = path.match(/^\/notebooks\/([^/]+)(?:\/([a-z]+))?(?:\/([a-z-]+))?$/)
  if (!m) return null
  const section = (SUBJECT_SECTIONS as readonly string[]).includes(m[2] ?? '') ? (m[2] as SubjectSection) : 'overview'
  return { id: m[1], section, sub: m[3] }
}
export const subjectPath = (id: string, section: SubjectSection = 'overview', sub?: string) =>
  `/notebooks/${id}${section === 'overview' ? '' : `/${section}`}${sub ? `/${sub}` : ''}`
export const lessonPath = (id: string) => subjectPath(id, 'lesson')
/** هل الطالب في مساحة درس هذا الدفتر */
export const inLesson = (path: string, id?: string) => {
  const r = parseNotebook(path)
  return !!r && r.section === 'lesson' && (!id || r.id === id)
}
