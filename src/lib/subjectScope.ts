import { createContext, useContext } from 'react'

/** داخل مساحة مادة: الصفحات المشتركة (المراجعة، الاختبارات، التقدم) تعرض ما يخص هذه المادة وحدها */
export interface SubjectScope { subject: string; notebookId: string; bookIds: string[]; base: string }
export const ScopeContext = createContext<SubjectScope | null>(null)
export const useScope = () => useContext(ScopeContext)
