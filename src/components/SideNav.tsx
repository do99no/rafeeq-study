import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  Archive, BookOpenCheck, CircleHelp, Sparkles, CalendarDays, ChartNoAxesColumn, ChevronDown, ClipboardList, Database, FileText, GraduationCap, House, Layers,
  FileCheck, Library, ListChecks, Network, NotebookPen, NotebookTabs, PanelRightClose, PanelRightOpen, RotateCcw, Scale, Search, Settings, Star, Target, WandSparkles, Zap, type LucideIcon,
} from 'lucide-react'
import { num } from '../lib/format'
import { nav, openSearch, useNav } from '../lib/navState'
import { Link } from '../router'
import { useAccount } from '../services/server/account'
import { inLesson, lessonPath, parseNotebook } from '../lib/routes'
import { usePlacement } from '../services/study/placement'
import { useData } from '../store/store'
import { SidebarTools } from './SidebarTools'
import { useFlags, useTree } from '../services/study/qbank'

/**
 * القائمة الجانبية الرئيسية: مجموعات بعناوين واضحة، وكل عنصر باسمه وأيقونته،
 * والعناصر التي لها أقسام فرعية لها سهم فتح وإغلاق يُتذكر. الصفحة الحالية مميزة دائماً،
 * والقسم الذي فيه الطالب يُفتح تلقائياً فلا يضيع موضعه.
 */
export interface NavLeaf { id: string; to?: string; label: string; short?: string; icon: LucideIcon; badge?: number; hue?: string; act?: () => void; active?: boolean }
export interface NavItem extends NavLeaf { children?: NavLeaf[]; panel?: ReactNode; sub?: string }
export interface NavGroup { id: string; label?: string; items: NavItem[] }

export const REVIEW_KINDS = [
  { id: 'cards', label: 'البطاقات', icon: Layers },
  { id: 'summary', label: 'الملخصات', icon: FileText },
  { id: 'quiz', label: 'الاختبارات المحفوظة', icon: ListChecks },
  { id: 'mindmap', label: 'الخرائط الذهنية', icon: Network },
  { id: 'note', label: 'الملاحظات', icon: NotebookPen },
  { id: 'compare', label: 'المقارنات', icon: Scale },
] as const
export const EXAM_TABS = [
  { id: 'assess', label: 'التقييمات', icon: Target },
  { id: 'exams', label: 'امتحانات الشهادة والتدريب', icon: Archive },
  { id: 'sheets', label: 'أوراق العمل', icon: ClipboardList },
  { id: 'bank', label: 'بنك الأسئلة', icon: Database },
] as const

const isAt = (path: string, to: string) => (to === '/' ? path === '/' : path === to || path.startsWith(to + '/'))

/** الفهرس يُجلب فقط حين تظهر الدراسة بالأسئلة والأجوبة */
function useTreeIf(on: boolean) {
  const t = useTree(on)
  return on ? t : { tree: null }
}

/** بنية القائمة، يشترك فيها الشريط الجانبي وقائمة الهاتف والبحث السريع */
export function useNavModel(path: string): NavGroup[] {
  const { notebooks, outputs } = useData()
  const placement = usePlacement()
  const online = !!useAccount().session
  const here = parseNotebook(path)?.id
  // مادة واحدة لكل اسم في القائمة (المفتوحة الآن أو الأحدث)؛ كل الدفاتر في صفحة «المواد»
  const byTitle = new Map<string, (typeof notebooks)[number]>()
  for (const n of [...notebooks].filter((n) => n.bookIds.length).sort((a, b) => Number(b.id === here) - Number(a.id === here) || Number(!!b.focus) - Number(!!a.focus) || b.lastOpenedAt - a.lastOpenedAt))
    if (!byTitle.has(n.title)) byTitle.set(n.title, n)
  const subjects = [...byTitle.values()].sort((a, b) => a.title.localeCompare(b.title, 'ar'))
  const lessonNb = here ? notebooks.find((n) => n.id === here) : [...notebooks].filter((n) => n.focus).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)[0]
  const count = (k: string) => outputs.filter((o) => o.data.kind === k).length
  const flags = useFlags()
  const { tree } = useTreeIf(online && !flags.legacy)
  const me: NavGroup = {
    id: 'me',
    label: 'الحساب',
    items: [
      ...(flags.legacy ? [{ id: 'library', to: '/library', label: 'كل الكتب', short: 'الكتب', icon: Library }] : []),
      ...(placement?.journey ? [{ id: 'placement', to: '/placement', label: 'تحديد المستوى', short: 'المستوى', icon: Target }] : []),
      { id: 'settings', to: '/settings', label: 'الحساب والإعدادات', short: 'الإعدادات', icon: Settings },
      { id: 'guide', to: '/guide', label: 'دليل الاستخدام', short: 'الدليل', icon: CircleHelp },
    ],
  }
  // الدراسة بالأسئلة والأجوبة وحدها: لا تظهر أدوات الشرح والملخصات والخرائط والبطاقات وأوراق العمل القديمة
  if (online && !flags.legacy) {
    const bankSubjects = [...new Set((tree?.lessons ?? []).map((l) => l.subject))]
    const extra = [
      ...(flags.exams ? [{ id: 'exams', to: '/exams', label: 'امتحانات الشهادة', short: 'الامتحانات', icon: FileCheck }] : []),
      ...(flags.extra ? [{ id: 'extra', to: '/extra', label: 'المحتوى الإضافي', short: 'إضافي', icon: Sparkles }] : []),
    ]
    return [
      { id: 'main', items: [{ id: 'home', to: '/', label: 'الرئيسية', icon: House }] },
      {
        id: 'study',
        label: 'ادرس بالأسئلة والأجوبة',
        items: [
          { id: 'bank', to: '/bank', label: 'المواد وبنك الأسئلة', short: 'المواد', icon: NotebookTabs, badge: bankSubjects.length || undefined, children: bankSubjects.map((s) => ({ id: `bs-${s}`, to: `/bank/s/${encodeURIComponent(s)}`, label: s, icon: BookOpenCheck })) },
          { id: 'mistakes', to: '/bank/r/mistakes', label: 'مراجعة الأخطاء', short: 'الأخطاء', icon: RotateCcw },
          { id: 'quick', to: '/bank/r/quick', label: 'مراجعة سريعة', short: 'سريعة', icon: Zap },
          { id: 'marked', to: '/bank/r/marked', label: 'الأسئلة المهمة', short: 'المهمة', icon: Star },
          { id: 'all', to: '/bank/all', label: 'بنك الأسئلة الكامل', short: 'الكامل', icon: Database },
        ],
      },
      ...(extra.length ? [{ id: 'all-subjects', label: 'إضافي', items: extra }] : []),
      me,
    ]
  }
  return [
    { id: 'main', items: [{ id: 'home', to: '/', label: 'الرئيسية', icon: House }] },
    {
      id: 'study',
      label: 'ادرس',
      items: [
        {
          id: 'subjects', to: '/notebooks', label: 'المواد الدراسية', short: 'المواد', icon: NotebookTabs, badge: subjects.length || undefined,
          children: subjects.map((n) => ({ id: `nb-${n.id}`, to: `/notebooks/${n.id}`, label: n.title, icon: BookOpenCheck, hue: n.hue })),
        },
        {
          id: 'lesson', label: here ? 'الدرس المفتوح وأدواته' : 'آخر درس وأدواته', short: 'الدرس', icon: WandSparkles,
          to: lessonNb ? lessonPath(lessonNb.id) : undefined, sub: lessonNb?.focus?.title,
          panel: lessonNb ? <SidebarTools path={path} /> : <p className="side-tools-hint">افتح أي درس من «المواد الدراسية» لتظهر هنا كل أدواته: الشرح والملخص والخريطة الذهنية وطرق الشرح والاختبارات.</p>,
        },
        { id: 'plan', to: '/plan', label: 'خطة الدراسة', short: 'الخطة', icon: CalendarDays },
      ],
    },
    {
      id: 'all',
      label: 'لكل المواد',
      items: [
        {
          id: 'review', to: '/review', label: 'المراجعة العامة', short: 'المراجعة', icon: GraduationCap,
          children: REVIEW_KINDS.map((k) => ({ id: `rv-${k.id}`, to: `/review/${k.id}`, label: k.label, icon: k.icon, badge: count(k.id) || undefined })),
        },
        {
          id: 'exams', to: '/exams', label: 'الاختبارات الشاملة', short: 'الاختبارات', icon: FileCheck,
          children: EXAM_TABS.map((t) => ({ id: `ex-${t.id}`, to: `/exams/${t.id}`, label: t.label, icon: t.icon })),
        },
        { id: 'progress', to: '/progress', label: 'تقدمي وإنجازاتي', short: 'تقدمي', icon: ChartNoAxesColumn },
        ...(online ? [{ id: 'extra', to: '/extra', label: 'المحتوى الإضافي', short: 'إضافي', icon: Sparkles }] : []),
      ],
    },
    {
      id: 'me',
      label: 'الحساب',
      items: [
        { id: 'library', to: '/library', label: 'كل الكتب', short: 'الكتب', icon: Library },
        ...(placement?.journey ? [{ id: 'placement', to: '/placement', label: 'تحديد المستوى', short: 'المستوى', icon: Target }] : []),
        { id: 'settings', to: '/settings', label: 'الحساب والإعدادات', short: 'الإعدادات', icon: Settings },
        { id: 'guide', to: '/guide', label: 'دليل الاستخدام', short: 'الدليل', icon: CircleHelp },
      ],
    },
  ]
}

function Badge({ n }: { n?: number }) {
  return n ? <span className="snav-badge">{num(n)}</span> : null
}

function Row({ item, path, depth, onDone, rail }: { item: NavItem; path: string; depth: number; onDone?: () => void; rail: boolean }) {
  const { open } = useNav()
  const pid = useId()
  const kids = item.children?.length ? item.children : null
  const expandable = !rail && (!!kids || !!item.panel)
  // العنصر النشط أو أحد فروعه: مفتوح تلقائياً ما لم يغلقه الطالب
  const activeSelf = item.to && !item.panel ? (kids ? path === item.to : isAt(path, item.to)) : false
  const activeChild = !!kids?.some((k) => k.to && isAt(path, k.to)) || (item.id === 'lesson' && inLesson(path))
  const key = item.id === 'lesson' && inLesson(path) ? 'lesson-ws' : item.id
  const isOpen = expandable && (open[key] ?? (activeChild || activeSelf))
  const Icon = item.icon
  const content = (
    <>
      <Icon aria-hidden="true" />
      <span className="snav-text">
        <span className="snav-label">{rail ? (item.short ?? item.label) : item.label}</span>
        {!rail && item.sub && <small className="snav-sub">{item.sub}</small>}
      </span>
      {!rail && <Badge n={item.badge} />}
    </>
  )
  const cls = `snav-link${activeSelf ? ' is-active' : activeChild ? ' is-within' : ''}`
  const go = () => {
    if (expandable && !isOpen) nav.setOpen(key, true)
    onDone?.()
  }
  return (
    <li className="snav-item" data-depth={depth} data-open={isOpen || undefined}>
      <div className="snav-row">
        {item.to ? (
          <Link to={item.to} className={cls} aria-current={activeSelf ? 'page' : undefined} title={rail ? item.label : undefined} onClick={go}>
            {content}
          </Link>
        ) : (
          <button className={cls} title={rail ? item.label : undefined} onClick={() => (item.act ? (item.act(), onDone?.()) : expandable && nav.setOpen(key, !isOpen))}>
            {content}
          </button>
        )}
        {expandable && (
          <button className="snav-toggle" aria-expanded={isOpen} aria-controls={pid} onClick={() => nav.setOpen(key, !isOpen)} aria-label={`${isOpen ? 'إغلاق' : 'فتح'} أقسام ${item.label}`} title={isOpen ? 'إغلاق' : 'فتح الأقسام'}>
            <ChevronDown aria-hidden="true" />
          </button>
        )}
      </div>
      {expandable && isOpen && (
        <div id={pid} className="snav-children">
          {item.panel ? (
            <div className="snav-panel" onClick={(e) => (e.target as HTMLElement).closest('button.stl-item, .side-tools-teach, .side-tools-lesson') && onDone?.()}>{item.panel}</div>
          ) : (
            <ul>
              {kids!.map((k) => {
                const on = !!k.to && isAt(path, k.to)
                const KIcon = k.icon
                return (
                  <li key={k.id}>
                    <Link to={k.to!} className={`snav-sublink${on ? ' is-active' : ''}`} aria-current={on ? 'page' : undefined} onClick={() => onDone?.()} data-hue={k.hue}>
                      {k.hue ? <span className="snav-dot" aria-hidden="true" /> : <KIcon aria-hidden="true" />}
                      <span className="snav-label">{k.label}</span>
                      <Badge n={k.badge} />
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

/** القائمة نفسها: في الشريط الجانبي (قابلة للطي) وفي قائمة الهاتف */
export function SideNav({ path, onDone, rail = false, footer }: { path: string; onDone?: () => void; rail?: boolean; footer?: ReactNode }) {
  const groups = useNavModel(path)
  // الخطّافان يُستدعيان دائماً (لا اختصار بـ &&) حتى لا يتغير ترتيبهما حين يتبدّل الإعداد
  const legacy = useFlags().legacy
  const signedIn = !!useAccount().session
  const bank = !legacy && signedIn
  const scroller = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  // مؤشر واضح عند وجود عناصر أسفل الجزء الظاهر
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 12)
    check()
    el.addEventListener('scroll', check, { passive: true })
    const ro = new ResizeObserver(check)
    ro.observe(el)
    const mo = new MutationObserver(check)
    mo.observe(el, { childList: true, subtree: true })
    return () => (el.removeEventListener('scroll', check), ro.disconnect(), mo.disconnect())
  }, [rail])
  return (
    <div className="snav" data-rail={rail || undefined}>
      <button className="snav-search" onClick={() => (onDone?.(), openSearch())} title={bank ? 'ابحث عن مادة أو درس (Ctrl+K)' : 'ابحث عن مادة أو درس أو أداة (Ctrl+K)'}>
        <Search aria-hidden="true" />
        <span className="snav-label">{rail ? 'بحث' : bank ? 'ابحث عن درس…' : 'ابحث عن درس أو أداة…'}</span>
        {!rail && <kbd>Ctrl K</kbd>}
      </button>
      <div className="snav-scroll" ref={scroller}>
        <nav aria-label="القائمة الرئيسية">
          {groups.map((g) => (
            <section key={g.id} className="snav-group" aria-labelledby={g.label ? `sg-${g.id}` : undefined}>
              {g.label && <h2 id={`sg-${g.id}`} className="snav-group-h">{g.label}</h2>}
              <ul>
                {g.items.map((it) => (
                  <Row key={it.id} item={it} path={path} depth={0} onDone={onDone} rail={rail} />
                ))}
              </ul>
            </section>
          ))}
        </nav>
        {footer}
      </div>
      {more && (
        <button className="snav-more" onClick={() => scroller.current?.scrollBy({ top: 260, behavior: 'smooth' })} aria-label="عناصر أخرى في الأسفل، مرّر للأسفل">
          <ChevronDown aria-hidden="true" /> {rail ? '' : 'المزيد في الأسفل'}
        </button>
      )}
    </div>
  )
}

/** زر طي القائمة وتوسيعها على الحاسوب: نصه ظاهر في الحالتين */
export function CollapseButton() {
  const { collapsed } = useNav()
  return (
    <button className="snav-collapse" onClick={nav.toggleCollapsed} aria-pressed={collapsed} aria-label={collapsed ? 'توسيع القائمة' : 'طي القائمة'} title={collapsed ? 'توسيع القائمة' : 'طي القائمة لتوسيع مساحة المحتوى'}>
      {collapsed ? <PanelRightOpen aria-hidden="true" /> : <PanelRightClose aria-hidden="true" />}
      <span>{collapsed ? 'توسيع' : 'طي القائمة'}</span>
    </button>
  )
}
