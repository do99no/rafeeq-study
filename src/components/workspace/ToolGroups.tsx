import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { num } from '../../lib/format'
import { GROUPS, normAr, type LessonAction, type ToolItem } from '../../lib/lessonActions'

const KEY = 'rafeeq-tool-groups'
const load = (): string[] => {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return Array.isArray(x) ? x : ['المدرس الذكي', 'الفهم والشرح']
  } catch {
    return ['المدرس الذكي', 'الفهم والشرح']
  }
}

/**
 * أدوات الدرس في مجموعات قابلة للفتح والإغلاق (تُتذكر)، بدل قائمة طويلة. عند البحث تُفتح المجموعات التي فيها نتائج.
 * variant: «list» للشريط الجانبي (صفوف)، و«grid» لمساحة الدرس (أزرار).
 */
export function ToolGroups({ items, q, onRun, variant = 'list' }: { items: ToolItem[]; q: string; onRun: (a: LessonAction) => void; variant?: 'list' | 'grid' }) {
  const [open, setOpen] = useState<string[]>(load)
  const toggle = (g: string) =>
    setOpen((o) => {
      const n = o.includes(g) ? o.filter((x) => x !== g) : [...o, g]
      try { localStorage.setItem(KEY, JSON.stringify(n)) } catch { /* بلا تخزين */ }
      return n
    })
  const nq = normAr(q)
  const found = nq ? items.filter((x) => normAr(`${x.label} ${x.group}`).includes(nq)) : items
  const groups = [...GROUPS, ...new Set(items.map((x) => x.group))].filter((g, i, a) => a.indexOf(g) === i && found.some((x) => x.group === g))
  if (!found.length) return <p className="side-tools-hint">لا أداة باسم «{q}». جرّب كلمة أخرى، أو اسأل المدرس مباشرة.</p>
  return (
    <div className={`tgroups tgroups-${variant}`}>
      {groups.map((g) => {
        const list = found.filter((x) => x.group === g)
        const isOpen = !!nq || open.includes(g)
        const id = `tg-${variant}-${GROUPS.indexOf(g as (typeof GROUPS)[number])}`
        return (
          <section key={g} className="tgroup" data-open={isOpen || undefined} data-group={g}>
            <button className="tgroup-h" aria-expanded={isOpen} aria-controls={id} onClick={() => toggle(g)}>
              <span>{g}</span>
              <small>{num(list.length)}</small>
              <ChevronDown aria-hidden="true" />
            </button>
            {isOpen && (
              <ul id={id} className="tgroup-list">
                {list.map((x) => (
                  <li key={x.key}>
                    <button className={variant === 'list' ? 'stl-item' : 'tool'} data-main={x.main || undefined} onClick={() => onRun(x.action)}>
                      <x.icon aria-hidden="true" />
                      <span>{x.label}</span>
                      {x.n ? <small>{num(x.n)}</small> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
