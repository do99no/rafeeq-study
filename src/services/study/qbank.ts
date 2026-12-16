import { useEffect, useState, useSyncExternalStore } from 'react'
import { api, getAccount, onSessionEnd } from '../server/account'
import { load, save } from '../storage/local'

/**
 * بنك الأسئلة والأجوبة (من الخادم): طريقة الدراسة الأساسية.
 * - فهرس الدروس يُجلب مرة في الجلسة (ويبقى نسخة منه على الجهاز للعرض الفوري).
 * - أسئلة كل درس تُخزَّن حسب نسخة البنك، فلا تُجلب مرة أخرى ما لم يتغير البنك.
 * - التقدم منفصل لكل طالب على الخادم، ويُرسل التقييم فور اختياره (وما فشل يُعاد لاحقاً).
 */
export type QType = 'mcq' | 'tf' | 'fill' | 'short' | 'reason' | 'essay' | 'problem' | 'define' | 'list' | 'compare' | 'explain' | 'steps' | 'law' | 'fix'
export interface BankQ {
  id: string
  /** لم يُحسم التحقق منه في التدقيق العلمي */
  unsure?: boolean
  q: string
  answer: string
  why?: string
  options?: string[]
  type: QType
  level?: 'easy' | 'medium' | 'hard'
  page?: number
  kind: string
  origin: 'existing' | 'extracted' | 'admin'
  mine?: boolean
  b?: string
  s?: string
}
export interface BankLesson { b: string; s: string; subject: string; book: string; unit: string; uo: number; lesson: string; lo: number; from?: number; to?: number; n?: number }
export interface QProg { state: 'right' | 'wrong' | 'review' | 'new'; marked: boolean; attempts: number; last?: number; due?: number }
export interface LessonProg { right: number; wrong: number; review: number; marked: number }
export interface Tree { v: string; subjects: string[]; lessons: BankLesson[]; progress: Record<string, LessonProg> }
export interface Flags { legacy: boolean; exams: boolean; extra: boolean }

export const TYPE_LABEL: Record<QType, string> = {
  mcq: 'اختر', tf: 'صح أو خطأ', fill: 'أكمل', short: 'أجب', reason: 'علّل', essay: 'سؤال مقالي', problem: 'حل المسألة',
  define: 'عرّف', list: 'اذكر', compare: 'قارن', explain: 'اشرح', steps: 'اذكر الخطوات', law: 'القانون', fix: 'صحّح الخطأ',
}
export const lessonKey = (b: string, s: string) => `${b}|${s}`

// ===== الإعدادات العامة (ما يظهر من طرق الدراسة) =====
const DEFAULT_FLAGS: Flags = { legacy: false, exams: false, extra: true }
const LOCAL_FLAGS: Flags = { legacy: true, exams: true, extra: false }
let flags: Flags = load<Flags>('app-flags') ?? DEFAULT_FLAGS
const fsubs = new Set<() => void>()
let flagsAt = 0
export function refreshFlags() {
  if (!getAccount().session || Date.now() - flagsAt < 60_000) return
  flagsAt = Date.now()
  void api<{ flags: Flags }>('/flags')
    .then((r) => {
      flags = { ...DEFAULT_FLAGS, ...r.flags }
      save('app-flags', flags)
      fsubs.forEach((l) => l())
    })
    .catch(() => {})
}
/** الوضع المحلي (بلا حسابات) يبقى كما كان؛ مع الحسابات يقرر المسؤول */
export function useFlags(): Flags {
  const f = useSyncExternalStore((l) => (fsubs.add(l), () => void fsubs.delete(l)), () => flags)
  const online = !!getAccount().session
  useEffect(() => {
    if (online) refreshFlags()
  }, [online])
  return online ? f : LOCAL_FLAGS
}
// يُعاد فحص الإعداد عند العودة إلى الصفحة (مرة في الدقيقة على الأكثر)، فيصل تغيير المسؤول دون إعادة تحميل
addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refreshFlags())
addEventListener('focus', () => refreshFlags())
export const legacyOn = () => (getAccount().session ? flags.legacy : true)

// ===== الفهرس (لكل حساب مفتاحه على الجهاز: لا يرى طالب فهرس غيره ولو تشاركا الجهاز) =====
const uid = () => getAccount().session?.user.id ?? ''
let treeUid = uid()
let tree: Tree | null = load<Tree>(`qbank-tree:${treeUid}`)
const current = () => {
  if (treeUid !== uid()) {
    treeUid = uid()
    tree = load<Tree>(`qbank-tree:${treeUid}`)
    treeAt = 0
  }
  return tree
}
let treeAt = 0
let treeReq: Promise<Tree> | null = null
const tsubs = new Set<() => void>()
const emitTree = () => tsubs.forEach((l) => l())
export function loadTree(force = false): Promise<Tree> {
  if (!force && current() && Date.now() - treeAt < 5 * 60_000) return Promise.resolve(tree!)
  const who = uid()
  treeReq ??= api<Tree>('/qbank/tree')
    .then((t) => {
      if (who !== uid()) return t
      tree = t
      treeUid = who
      treeAt = Date.now()
      save(`qbank-tree:${who}`, t)
      emitTree()
      return t
    })
    .finally(() => (treeReq = null))
  return treeReq
}
export function useTree(enabled = true): { tree: Tree | null; error: boolean } {
  const t = useSyncExternalStore((l) => (tsubs.add(l), () => void tsubs.delete(l)), current)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (enabled) void loadTree().then(() => setError(false), () => setError(true))
  }, [enabled])
  return { tree: t, error }
}
/** يحدّث تقدم درس في الفهرس المحلي فوراً (دون طلب) */
function bumpTree(b: string, s: string, from: QProg['state'] | undefined, to: QProg['state'] | undefined, marked?: [boolean, boolean]) {
  const t0 = current()
  if (!t0) return
  const k = lessonKey(b, s)
  const p = { ...(t0.progress[k] ?? { right: 0, wrong: 0, review: 0, marked: 0 }) }
  if (from && from !== to && from !== 'new') p[from] = Math.max(0, p[from] - 1)
  if (to && from !== to && to !== 'new') p[to] += 1
  if (marked && marked[0] !== marked[1]) p.marked += marked[1] ? 1 : -1
  tree = { ...t0, progress: { ...t0.progress, [k]: p } }
  save(`qbank-tree:${treeUid}`, tree)
  emitTree()
}

// ===== أسئلة الدرس وتقدمه =====
const lessonCache = new Map<string, { lesson: BankLesson; questions: BankQ[] }>()
export async function loadLesson(b: string, s: string) {
  const v = current()?.v ?? ''
  const key = `${lessonKey(b, s)}@${v}`
  const hit = lessonCache.get(key)
  if (hit) return hit
  const r = await api<{ lesson: BankLesson; questions: BankQ[] }>(`/qbank/lesson/${encodeURIComponent(b)}/${encodeURIComponent(s)}${v ? `?v=${encodeURIComponent(v)}` : ''}`)
  lessonCache.set(key, r)
  return r
}
export const loadProgress = (b?: string, s?: string) =>
  api<{ progress: Record<string, QProg> }>(`/qbank/progress${b && s ? `?b=${encodeURIComponent(b)}&s=${encodeURIComponent(s)}` : ''}`).then((r) => r.progress)

// تقييمات لم تصل إلى الخادم (انقطاع): تُعاد عند أول فرصة
type Pending = { qid: string; result?: 'right' | 'wrong' | 'review'; marked?: boolean }
const pkey = () => `qbank-pending:${uid()}`
let pending: Pending[] = load<Pending[]>(pkey()) ?? []
let flushing = false
async function flush() {
  if (flushing || !getAccount().session) return
  pending = load<Pending[]>(pkey()) ?? []
  if (!pending.length) return
  flushing = true
  try {
    while (pending.length) {
      await api('/qbank/progress', { body: pending[0] })
      pending = pending.slice(1)
      save(pkey(), pending)
    }
  } catch {
    /* يُعاد لاحقاً */
  } finally {
    flushing = false
  }
}
addEventListener('online', () => void flush())
setTimeout(() => void flush(), 3000)

/** يسجل تقييم الطالب (أو علامة «مهم») ويحدّث الفهرس محلياً */
export async function record(q: { id: string; b: string; s: string }, prev: QProg | undefined, change: { result?: 'right' | 'wrong' | 'review'; marked?: boolean }): Promise<QProg> {
  const next: QProg = {
    state: change.result ?? prev?.state ?? 'new',
    marked: change.marked ?? prev?.marked ?? false,
    attempts: (prev?.attempts ?? 0) + (change.result ? 1 : 0),
    last: change.result ? Date.now() : prev?.last,
    due: prev?.due,
  }
  bumpTree(q.b, q.s, prev?.state, next.state, change.marked !== undefined ? [!!prev?.marked, change.marked] : undefined)
  const body: Pending = { qid: q.id, ...change }
  try {
    const r = await api<{ progress: QProg }>('/qbank/progress', { body })
    return r.progress
  } catch {
    pending = [...(load<Pending[]>(pkey()) ?? []), body]
    save(pkey(), pending)
    return next
  }
}

export const loadReview = (mode: 'mistakes' | 'marked' | 'quick', subject?: string, limit = 15) =>
  api<{ questions: BankQ[]; lessons: Record<string, BankLesson> }>(`/qbank/review?mode=${mode}&limit=${limit}${subject ? `&subject=${encodeURIComponent(subject)}` : ''}`)
export const searchBank = (q: string) =>
  api<{ lessons: BankLesson[]; questions: { id: string; q: string; b: string; s: string; subject: string; lesson?: string }[] }>(`/qbank/search?q=${encodeURIComponent(q)}`)

/** مجاميع مادة أو كل البنك من الفهرس */
export function totals(t: Tree, subject?: string) {
  let n = 0, right = 0, wrong = 0, review = 0, marked = 0, lessons = 0, started = 0
  for (const l of t.lessons) {
    if (subject && l.subject !== subject) continue
    const p = t.progress[lessonKey(l.b, l.s)]
    lessons++
    n += l.n ?? 0
    if (p) {
      right += p.right
      wrong += p.wrong
      review += p.review
      marked += p.marked
      if (p.right + p.wrong + p.review) started++
    }
  }
  return { n, right, wrong, review, marked, lessons, started, done: right + wrong + review }
}

onSessionEnd(() => {
  tree = null
  treeAt = 0
  lessonCache.clear()
  pending = []
  emitTree()
})
