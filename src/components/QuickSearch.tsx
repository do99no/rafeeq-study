import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, CornerDownLeft, NotebookTabs, Search, type LucideIcon } from 'lucide-react'
import { normAr, queueAction, toolItems } from '../lib/lessonActions'
import { SEARCH_EVENT } from '../lib/navState'
import { focusOf, lessonsOf, startStudy } from '../lib/study'
import { go } from '../router'
import { inLesson, lessonPath, parseNotebook } from '../lib/routes'
import { useDocs } from '../services/books/process'
import { packOf, usePacks } from '../services/study/lessonPack'
import { useData } from '../store/store'
import { Dialog } from './Dialog'
import { useNavModel } from './SideNav'
import { useFlags, useTree } from '../services/study/qbank'
import { useAccount } from '../services/server/account'

interface Hit { key: string; label: string; where: string; icon: LucideIcon; run: () => void; text: string; unit?: boolean }

/**
 * البحث السريع (Ctrl+K، أو زر البحث في القائمة والشريط العلوي):
 * أقسام المنصة، والمواد، وكل دروس المنهج، وأدوات الدرس المفتوح. الاختيار يفتح الوجهة مباشرة.
 */
export function QuickSearch({ path }: { path: string }) {
  const [open, setOpen] = useState(false)
  // الانتقال إلى صفحة أخرى يغلق البحث
  useEffect(() => {
    setOpen(false)
  }, [path])
  useEffect(() => {
    const show = () => setOpen(true)
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]')
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        setOpen(true)
      } else if (e.key === '/' && !typing && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        setOpen(true)
      }
    }
    addEventListener(SEARCH_EVENT, show)
    addEventListener('keydown', key)
    return () => (removeEventListener(SEARCH_EVENT, show), removeEventListener('keydown', key))
  }, [])
  if (!open) return null
  return <Palette path={path} onClose={() => setOpen(false)} />
}

function Palette({ path, onClose }: { path: string; onClose: () => void }) {
  usePacks()
  const groups = useNavModel(path)
  const flags = useFlags()
  const bank = !!useAccount().session && !flags.legacy
  const { tree } = useTree(bank)
  const { notebooks } = useData()
  const docs = useDocs()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const all = useMemo(() => {
    const hits: Hit[] = []
    const done = (f: () => void) => () => (onClose(), f())
    for (const g of groups)
      for (const it of g.items) {
        if (it.to || it.act) hits.push({ key: it.id, label: it.label, where: g.label ?? 'رفيق', icon: it.icon, text: `${it.label} ${g.label ?? ''}`, run: done(() => (it.act ? it.act() : go(it.to!))) })
        if (it.id === 'subjects' || it.id === 'bank') continue // المواد تأتي أدناه بدروسها
        for (const k of it.children ?? []) hits.push({ key: k.id, label: k.label, where: it.label, icon: k.icon, text: `${k.label} ${it.label}`, run: done(() => go(k.to!)) })
      }
    // الدراسة بالأسئلة والأجوبة: المواد ودروس بنك الأسئلة فقط (لا أدوات الشرح القديمة)
    if (bank) {
      for (const s of new Set((tree?.lessons ?? []).map((l) => l.subject))) hits.push({ key: `bs-${s}`, label: s, where: 'مادة', icon: NotebookTabs, text: `${s} مادة`, run: done(() => go(`/bank/s/${encodeURIComponent(s)}`)) })
      for (const l of tree?.lessons ?? []) hits.push({ key: `ls-${l.b}-${l.s}`, label: l.lesson, where: `درس · ${l.subject} · ${l.unit}`, icon: BookOpen, text: `${l.lesson} ${l.unit} ${l.subject}`, run: done(() => go(`/bank/l/${encodeURIComponent(l.b)}/${encodeURIComponent(l.s)}`)) })
      return hits
    }
    const subjects = notebooks.filter((n) => n.bookIds.length)
    for (const n of subjects) hits.push({ key: `nb-${n.id}`, label: n.title, where: 'مادة', icon: NotebookTabs, text: `${n.title} مادة`, run: done(() => go(`/notebooks/${n.id}`)) })
    // أدوات الدرس المفتوح (أو آخر درس)
    const here = parseNotebook(path)?.id
    const nb = here ? notebooks.find((n) => n.id === here) : [...notebooks].filter((n) => n.focus).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)[0]
    const p = nb?.focus ? packOf(nb.focus.bookId, nb.focus.sectionId) : undefined
    if (nb && p)
      for (const t of toolItems(p)) hits.push({ key: `tool-${t.key}`, label: t.label, where: `أداة في «${p.title}»`, icon: t.icon, text: `${t.label} ${t.group} اداه`, run: done(() => (queueAction(nb.id, t.action), !inLesson(path, nb.id) && go(lessonPath(nb.id)))) })
    // كل دروس المنهج (الكتاب مرة واحدة وإن تكرر في دفترين)
    const seen = new Set<string>()
    for (const n of subjects)
      for (const bookId of n.bookIds)
        for (const s of seen.has(bookId) ? [] : (seen.add(bookId), lessonsOf(docs[bookId])))
          hits.push({ key: `ls-${bookId}-${s.id}`, unit: s.level === 1, label: s.title, where: s.level === 1 ? `وحدة · ${n.title}` : `درس · ${n.title}`, icon: BookOpen, text: `${s.title} ${n.title}`, run: done(() => startStudy(bookId, focusOf(bookId, s))) })
    return hits
  }, [groups, notebooks, docs, path, onClose, bank, tree])
  const nq = normAr(q)
  const words = nq.split(/\s+/).filter(Boolean)
  // الأقرب أولاً: ما يبدأ اسمه بالكلمة، ثم ما يحتويها في اسمه، ثم في مكانه
  const rank = (h: Hit) => { const l = normAr(h.label); const i = l.indexOf(nq); return (i === 0 ? 0 : i > 0 ? 1 + i / 1000 : 2) + (h.unit ? 0.0005 : 0) }
  const found = (words.length ? all.filter((h) => { const t = normAr(h.text); return words.every((w) => t.includes(w)) }).sort((a, b) => rank(a) - rank(b)) : all.filter((h) => !h.key.startsWith('ls-'))).slice(0, 60)
  useEffect(() => {
    setSel(0)
  }, [q])
  useEffect(() => {
    // بين قوسين عمداً: scrollIntoView يعيد Promise في المتصفحات الحديثة
    void list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [sel])
  return (
    <Dialog title="بحث سريع" onClose={onClose} data={{ kind: 'search' }}>
      <div className="qs">
        <label className="studio-search qs-input">
          <Search aria-hidden="true" />
          <input
            autoFocus
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={bank ? 'اكتب اسم درس أو مادة: الموجات، المصفوفات…' : 'اكتب اسم درس أو مادة أو أداة: الموجات، ملخص، أوراق العمل…'}
            aria-label="ابحث في رفيق"
            role="combobox"
            aria-expanded="true"
            aria-controls="qs-list"
            aria-activedescendant={found[sel] ? `qs-${found[sel].key}` : undefined}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), setSel((i) => Math.min(i + 1, found.length - 1)))
              else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((i) => Math.max(i - 1, 0)))
              else if (e.key === 'Enter' && found[sel]) (e.preventDefault(), found[sel].run())
            }}
          />
        </label>
        {!q && <p className="qs-hint">{bank ? 'الأقسام والمواد. اكتب للبحث في كل دروس بنك الأسئلة.' : 'الأقسام والمواد وأدوات الدرس المفتوح. اكتب للبحث في كل دروس المنهج.'}</p>}
        {found.length === 0 ? (
          <p className="qs-hint">لا نتيجة لـ«{q}». جرّب كلمة أقصر.</p>
        ) : (
          <ul className="qs-list" id="qs-list" role="listbox" ref={list} aria-label="النتائج">
            {found.map((h, i) => (
              <li key={h.key} id={`qs-${h.key}`} role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={h.run}>
                <h.icon aria-hidden="true" />
                <span className="grow">
                  <strong>{h.label}</strong>
                  <small>{h.where}</small>
                </span>
                {i === sel && <CornerDownLeft className="qs-enter" aria-hidden="true" />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  )
}
