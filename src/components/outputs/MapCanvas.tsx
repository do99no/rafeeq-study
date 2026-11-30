import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronsDownUp, ChevronsUpDown, Crosshair, Expand, List, Minus, Network, Plus, ScanSearch, Undo2 } from 'lucide-react'
import { num } from '../../lib/format'
import type { MindNode } from '../../types'
import { Inline, openCite, pageLabel } from '../RichText'
import { TreeList } from './MindMapView'

/**
 * خريطة مرئية حقيقية: فروع متدرجة بخطوط منحنية وألوان لكل فرع رئيسي، مع التكبير والتصغير والتحريك (بالسحب أو بإصبعين)،
 * وفتح الفروع وطيّها، والتركيز على فرع واحد، وملء الشاشة. بديلها النصي (القائمة) متاح لقارئات الشاشة وللطباعة.
 *
 * mind: خريطة ذهنية بجناحين حول العنوان. concept: خريطة مفاهيم تُكتب فيها العلاقة («يؤدي إلى»، «ينقسم إلى»…) على الخط.
 */
export type MapKind = 'mind' | 'concept'

interface Item {
  id: string
  node: MindNode
  depth: number
  branch: number
  side: 1 | -1
  label: string
  rel?: string
  kids: string[]
  parent?: string
}

// «ينقسم إلى: المركب الإضافي» ← العلاقة «ينقسم إلى» والمفهوم «المركب الإضافي»
const REL = /^([^:：\n]{2,28})[:：]\s*(.+)$/s
const MAX_W = 210
/** «قمر الدين -> قمريّ» يُقرأ من اليمين: السهم نحو اليسار */
export const rtlArrows = (s: string) => s.replace(/\s*(?:->|=>|→)\s*/g, ' ← ')
const PAD = 28

const estimate = (label: string, depth: number) => {
  const w = Math.min(depth === 0 ? 250 : MAX_W, 30 + label.length * 7.4)
  const lines = Math.ceil((label.length * 7.4) / ((depth === 0 ? 250 : MAX_W) - 30))
  return { w, h: 22 + Math.max(1, lines) * 21 }
}

/** نقطة على منحنى بيزييه التكعيبي */
const bez = (t: number, a: number, b: number, c: number, d: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d

function flatten(root: MindNode, kind: MapKind) {
  const items = new Map<string, Item>()
  const n0 = root.children?.length ?? 0
  const split = kind === 'mind' && n0 >= 4
  const walk = (node: MindNode, id: string, depth: number, branch: number, side: 1 | -1, parent?: string) => {
    const m = depth > 0 && kind === 'concept' ? REL.exec(node.label) : null
    const kids = (node.children ?? []).map((_, i) => `${id}.${i}`)
    items.set(id, { id, node, depth, branch, side, label: rtlArrows(m ? m[2].trim() : node.label), rel: m ? m[1].trim() : undefined, kids, parent })
    ;(node.children ?? []).forEach((c, i) => walk(c, `${id}.${i}`, depth + 1, depth === 0 ? i : branch, depth === 0 ? (split && i >= Math.ceil(n0 / 2) ? 1 : -1) : side, id))
  }
  walk(root, '0', 0, 0, -1)
  return items
}

function nodeAt(root: MindNode, id: string): MindNode {
  let n = root
  for (const i of id.split('.').slice(1)) n = n.children?.[Number(i)] ?? n
  return n
}

export function MapCanvas({ root: full, kind = 'mind', title }: { root: MindNode; kind?: MapKind; title?: string }) {
  const [focusId, setFocusId] = useState('0')
  const root = useMemo(() => nodeAt(full, focusId), [full, focusId])
  const items = useMemo(() => flatten(root, kind), [root, kind])
  const total = items.size
  // خريطة كبيرة: تبدأ بالفروع الرئيسية وفروعها الأولى، والباقي يُفتح عند الطلب
  const initCollapsed = useCallback(() => new Set([...items.values()].filter((x) => x.kids.length && x.depth >= (total > 30 ? 1 : 2)).map((x) => x.id)), [items, total])
  const [collapsed, setCollapsed] = useState<Set<string>>(initCollapsed)
  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({})
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [selected, setSelected] = useState<string | null>(null)
  const [list, setList] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const refs = useRef(new Map<string, HTMLDivElement>())
  const fitted = useRef(false)
  const anchor = useRef<{ id: string; sx: number; sy: number } | null>(null)

  useEffect(() => {
    setCollapsed(initCollapsed())
    setSizes({})
    refs.current.clear()
    fitted.current = false
  }, [initCollapsed])

  // ===== التخطيط: أعمدة حسب العمق، وكل فرع في مساحته العمودية =====
  const layout = useMemo(() => {
    const visible: Item[] = []
    const add = (id: string) => {
      const it = items.get(id)!
      visible.push(it)
      if (!collapsed.has(id)) it.kids.forEach(add)
    }
    add('0')
    const sz = (it: Item) => sizes[it.id] ?? estimate(it.label, it.depth)
    const gapX = kind === 'concept' ? 120 : 64
    const gapY = 14
    // عرض كل عمود في كل جناح
    const col: Record<string, number> = {}
    for (const it of visible) if (it.depth) col[`${it.side}:${it.depth}`] = Math.max(col[`${it.side}:${it.depth}`] ?? 0, sz(it).w)
    const r = sz(items.get('0')!)
    const colStart = (side: number, depth: number) => {
      let x = r.w / 2 + gapX
      for (let d = 1; d < depth; d++) x += (col[`${side}:${d}`] ?? 0) + gapX
      return x
    }
    const H = new Map<string, number>()
    const height = (id: string): number => {
      const it = items.get(id)!
      const kids = collapsed.has(id) ? [] : it.kids
      const own = sz(it).h
      const sum = kids.reduce((a, k) => a + height(k), 0) + gapY * Math.max(0, kids.length - 1)
      const h = Math.max(own, sum)
      H.set(id, h)
      return h
    }
    const pos = new Map<string, { x: number; y: number; w: number; h: number }>()
    const place = (id: string, top: number) => {
      const it = items.get(id)!
      const s = sz(it)
      const h = H.get(id)!
      const cy = top + h / 2
      const start = colStart(it.side, it.depth)
      // الجناح الأيمن يبدأ من حافته اليسرى، والأيسر يُحاذى إلى حافته اليمنى (اتجاه القراءة)
      const x = it.side === 1 ? start : -start - s.w
      pos.set(id, { x, y: cy - s.h / 2, w: s.w, h: s.h })
      const kids = collapsed.has(id) ? [] : it.kids
      const sum = kids.reduce((a, k) => a + H.get(k)!, 0) + gapY * Math.max(0, kids.length - 1)
      let t = cy - sum / 2
      for (const k of kids) {
        place(k, t)
        t += H.get(k)! + gapY
      }
    }
    pos.set('0', { x: -r.w / 2, y: -r.h / 2, w: r.w, h: r.h })
    const top = items.get('0')!
    for (const side of [-1, 1] as const) {
      const kids = collapsed.has('0') ? [] : top.kids.filter((k) => items.get(k)!.side === side)
      const hs = kids.map(height)
      const sum = hs.reduce((a, b) => a + b, 0) + gapY * Math.max(0, kids.length - 1)
      let t = -sum / 2
      kids.forEach((k, i) => {
        place(k, t)
        t += hs[i] + gapY
      })
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const p of pos.values()) {
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x + p.w)
      maxY = Math.max(maxY, p.y + p.h)
    }
    const ox = PAD - minX
    const oy = PAD - minY
    for (const p of pos.values()) {
      p.x += ox
      p.y += oy
    }
    // الخطوط والعلاقات
    const edges: { id: string; d: string; branch: number; lx: number; ly: number; rel?: string }[] = []
    const shared: { id: string; x: number; y: number; rel: string; branch: number }[] = []
    for (const it of visible) {
      if (collapsed.has(it.id) || !it.kids.length) continue
      const p = pos.get(it.id)!
      const rels = new Set(it.kids.map((k) => items.get(k)!.rel ?? ''))
      const one = it.kids.length > 1 && rels.size === 1 && [...rels][0] ? [...rels][0] : null
      for (const side of [-1, 1] as const) {
        const kids = it.kids.filter((k) => items.get(k)!.side === side)
        if (!kids.length) continue
        const sx = side === 1 ? p.x + p.w : p.x
        const sy = p.y + p.h / 2
        for (const k of kids) {
          const c = pos.get(k)!
          const ex = side === 1 ? c.x : c.x + c.w
          const ey = c.y + c.h / 2
          const dx = (ex - sx) / 2
          const t = 0.62
          edges.push({
            id: k,
            d: `M${sx},${sy} C${sx + dx},${sy} ${ex - dx},${ey} ${ex},${ey}`,
            branch: items.get(k)!.branch,
            lx: bez(t, sx, sx + dx, ex - dx, ex),
            ly: bez(t, sy, sy, ey, ey),
            rel: one ? undefined : items.get(k)!.rel,
          })
        }
        if (one) shared.push({ id: it.id + side, x: sx + (side * (kind === 'concept' ? 120 : 64)) / 2, y: sy, rel: one, branch: items.get(kids[0])!.branch })
      }
    }
    return { visible, pos, edges, shared, W: maxX - minX + PAD * 2, H: maxY - minY + PAD * 2 }
  }, [items, collapsed, sizes, kind])

  // ===== قياس العقد الفعلي بعد العرض (مرة واحدة لكل تغيير) =====
  useLayoutEffect(() => {
    let changed = false
    const next = { ...sizes }
    for (const [id, el] of refs.current) {
      if (!el.isConnected) continue
      const w = el.offsetWidth
      const h = el.offsetHeight
      const o = sizes[id]
      if (!o || Math.abs(o.w - w) > 1 || Math.abs(o.h - h) > 1) {
        next[id] = { w, h }
        changed = true
      }
    }
    if (changed) setSizes(next)
  })

  const fit = useCallback(() => {
    const el = box.current
    if (!el) return
    const cw = el.clientWidth
    const ch = el.clientHeight
    const { W, H, pos } = layout
    // على الهاتف لا تصغر الخريطة حتى يتعذر القراءة: يكفي التحريك
    const k = Math.max(cw < 520 ? 0.85 : 0.5, Math.min(1.1, (cw - 16) / W, (ch - 16) / H))
    const r = pos.get('0')!
    const oneSided = ![...items.values()].some((x) => x.side === 1)
    // ما لا يتسع: الخريطة ذات الجناح الواحد تبدأ من العنوان على اليمين (اتجاه القراءة)، وذات الجناحين من العنوان في المنتصف
    const x = W * k <= cw ? (cw - W * k) / 2 : oneSided ? cw - (r.x + r.w) * k - 12 : cw / 2 - (r.x + r.w / 2) * k
    const y = H * k <= ch ? (ch - H * k) / 2 : Math.min(12, ch / 2 - (r.y + r.h / 2) * k)
    setView({ x, y, k })
  }, [layout, items])

  // ملاءمة أول مرة بعد القياس، وتثبيت العقدة التي فُتحت أو طُويت في مكانها على الشاشة
  useLayoutEffect(() => {
    const a = anchor.current
    if (a) {
      const p = layout.pos.get(a.id)
      if (p) setView((v) => ({ ...v, x: a.sx - p.x * v.k, y: a.sy - p.y * v.k }))
      anchor.current = null
      return
    }
    if (!fitted.current && Object.keys(sizes).length) {
      fitted.current = true
      fit()
    }
  }, [layout, sizes, fit])

  const toggle = (id: string) => {
    const p = layout.pos.get(id)
    if (p) anchor.current = { id, sx: view.x + p.x * view.k, sy: view.y + p.y * view.k }
    setCollapsed((c) => {
      const n = new Set(c)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }
  const all = (open: boolean) => {
    setCollapsed(open ? new Set() : new Set([...items.values()].filter((x) => x.kids.length && x.depth >= 1).map((x) => x.id)))
    fitted.current = false
  }
  const zoom = (f: number, cx?: number, cy?: number) => {
    const el = box.current
    if (!el) return
    const px = cx ?? el.clientWidth / 2
    const py = cy ?? el.clientHeight / 2
    setView((v) => {
      const k = Math.max(0.3, Math.min(2.5, v.k * f))
      return { k, x: px - (px - v.x) * (k / v.k), y: py - (py - v.y) * (k / v.k) }
    })
  }
  const focusOn = (id: string) => {
    setFocusId(id === '0' ? '0' : `${focusId}${id.slice(1)}`)
    setSelected(null)
  }

  // ===== السحب والتكبير بإصبعين وعجلة الفأرة =====
  const pts = useRef(new Map<number, { x: number; y: number }>())
  const drag = useRef<{ moved: boolean; sx: number; sy: number; vx: number; vy: number; dist?: number; k?: number; mx?: number; my?: number } | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })
  const onDown = (e: React.PointerEvent) => {
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pts.current.size === 1) drag.current = { moved: false, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()]
      const r = box.current!.getBoundingClientRect()
      drag.current = { moved: true, sx: 0, sy: 0, vx: view.x, vy: view.y, dist: Math.hypot(a.x - b.x, a.y - b.y), k: view.k, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top }
      box.current!.setPointerCapture(e.pointerId)
    }
  }
  const onMove = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId) || !drag.current) return
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const d = drag.current
    if (pts.current.size >= 2 && d.dist) {
      const [a, b] = [...pts.current.values()]
      const k = Math.max(0.3, Math.min(2.5, d.k! * (Math.hypot(a.x - b.x, a.y - b.y) / d.dist)))
      setView({ k, x: d.mx! - (d.mx! - d.vx) * (k / d.k!), y: d.my! - (d.my! - d.vy) * (k / d.k!) })
      return
    }
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    if (!d.moved && Math.hypot(dx, dy) > 6) {
      d.moved = true
      box.current!.setPointerCapture(e.pointerId)
    }
    if (d.moved) setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }))
  }
  const onUp = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId)
    if (!pts.current.size) setTimeout(() => (drag.current = null))
  }
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement) !== box.current) return
    const step = 60
    const m: Record<string, () => void> = {
      ArrowLeft: () => setView((v) => ({ ...v, x: v.x + step })),
      ArrowRight: () => setView((v) => ({ ...v, x: v.x - step })),
      ArrowUp: () => setView((v) => ({ ...v, y: v.y + step })),
      ArrowDown: () => setView((v) => ({ ...v, y: v.y - step })),
      '+': () => zoom(1.2),
      '=': () => zoom(1.2),
      '-': () => zoom(1 / 1.2),
      '0': fit,
    }
    if (m[e.key]) {
      e.preventDefault()
      m[e.key]()
    }
  }
  // الهاتف: النافذة تملأ الشاشة أصلاً
  const canFull = typeof document !== 'undefined' && !!document.fullscreenEnabled && window.innerWidth > 700
  const sel = selected ? items.get(selected) : undefined

  if (list)
    return (
      <div className="mindmap-wrap">
        <div className="mm-tools" role="toolbar" aria-label="أدوات الخريطة">
          <button className="btn btn-sm" onClick={() => setList(false)}>
            <Network aria-hidden="true" /> عرض كخريطة
          </button>
        </div>
        <TreeList root={full} />
      </div>
    )

  return (
    <div className="mapc-wrap" ref={wrap} data-kind={kind}>
      <div className="mapc-tools" role="toolbar" aria-label="أدوات الخريطة">
        <button className="icon-btn" onClick={() => zoom(1.2)} aria-label="تكبير" title="تكبير">
          <Plus />
        </button>
        <button className="icon-btn" onClick={() => zoom(1 / 1.2)} aria-label="تصغير" title="تصغير">
          <Minus />
        </button>
        <button className="icon-btn" onClick={fit} aria-label="ملاءمة الشاشة" title="ملاءمة الشاشة">
          <ScanSearch />
        </button>
        <span className="mapc-sep" aria-hidden="true" />
        <button className="icon-btn" onClick={() => all(true)} aria-label="فتح كل الفروع" title="فتح كل الفروع">
          <ChevronsUpDown />
        </button>
        <button className="icon-btn" onClick={() => all(false)} aria-label="طيّ الفروع" title="طيّ الفروع">
          <ChevronsDownUp />
        </button>
        {sel && sel.id !== '0' && sel.kids.length > 0 && (
          <button className="btn btn-sm mapc-focus" onClick={() => focusOn(sel.id)}>
            <Crosshair aria-hidden="true" /> ركّز على «{sel.label.slice(0, 18)}{sel.label.length > 18 ? '…' : ''}»
          </button>
        )}
        {focusId !== '0' && (
          <button className="btn btn-sm" onClick={() => focusOn('0')}>
            <Undo2 aria-hidden="true" /> الخريطة كاملة
          </button>
        )}
        <span className="grow" />
        {canFull && (
          <button className="icon-btn" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void wrap.current?.requestFullscreen().then(() => setTimeout(fit, 120)))} aria-label="ملء الشاشة" title="ملء الشاشة">
            <Expand />
          </button>
        )}
        <button className="icon-btn" onClick={() => setList(true)} aria-label="عرض كقائمة" title="عرض كقائمة">
          <List />
        </button>
      </div>
      <div
        ref={box}
        className="mapc"
        tabIndex={0}
        role="group"
        aria-label={`${title ?? root.label}: خريطة فيها ${num(total)} عنصراً. اسحب للتحريك، واستخدم أزرار التكبير، أو «عرض كقائمة».`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
        onClickCapture={(e) => {
          if (drag.current?.moved) {
            e.stopPropagation()
            e.preventDefault()
          }
        }}
      >
        <div className="mapc-stage" style={{ width: layout.W, height: layout.H, transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          <svg className="mapc-lines" width={layout.W} height={layout.H} aria-hidden="true">
            {layout.edges.map((e) => (
              <path key={e.id} d={e.d} data-b={e.branch % 6} />
            ))}
          </svg>
          {layout.edges.filter((e) => e.rel).map((e) => (
            <span key={'r' + e.id} className="mapc-rel" data-b={e.branch % 6} style={{ left: e.lx, top: e.ly }}>
              {e.rel}
            </span>
          ))}
          {layout.shared.map((s) => (
            <span key={'s' + s.id} className="mapc-rel" data-b={s.branch % 6} style={{ left: s.x, top: s.y }}>
              {s.rel}
            </span>
          ))}
          {layout.visible.map((it) => {
            const p = layout.pos.get(it.id)!
            const closed = collapsed.has(it.id)
            const { cite } = it.node
            return (
              <div
                key={it.id}
                ref={(el) => {
                  if (el) refs.current.set(it.id, el)
                  else refs.current.delete(it.id)
                }}
                className="mapc-node"
                data-depth={Math.min(it.depth, 3)}
                data-b={it.branch % 6}
                data-sel={selected === it.id || undefined}
                style={{ left: p.x, top: p.y, maxWidth: it.depth === 0 ? 250 : MAX_W }}
              >
                {it.kids.length ? (
                  <button
                    className="mapc-label"
                    aria-expanded={!closed}
                    onClick={() => {
                      setSelected(it.id)
                      if (it.depth > 0 || closed) toggle(it.id)
                    }}
                  >
                    <Inline text={it.label} />
                    {closed && <span className="mapc-more">+{num(it.kids.length)}</span>}
                  </button>
                ) : (
                  <span className="mapc-label">
                    <Inline text={it.label} />
                  </span>
                )}
                {cite && (
                  <button className="mapc-cite" onClick={() => openCite(cite)} aria-label={`${cite.bookTitle}، ${pageLabel(cite)}`} title={pageLabel(cite)}>
                    ص {num(cite.page)}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <p className="mapc-hint muted">اضغط فرعاً لفتحه أو طيّه، واسحب لتحريك الخريطة، وكبّر بإصبعين أو بالأزرار.</p>
    </div>
  )
}
