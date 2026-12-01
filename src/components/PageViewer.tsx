import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, GraduationCap, ChevronRight, Expand, LoaderCircle, Maximize, MessageCircleQuestion, Minus, PanelLeftClose, PanelLeftOpen, Plus, RectangleVertical, Search, StretchHorizontal } from 'lucide-react'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/types/src/display/api'
import { num } from '../lib/format'
import { getPdf } from '../services/books/db'
import { errataOf } from '../data/errata'
import { useDocs } from '../services/books/process'
import { scopeChunks, textSearch } from '../services/rag/search'
import { PASSAGE_ACTIONS, type PassageAction } from '../services/study/prompts'
import { focusOf, queueAsk, startStudy } from '../lib/study'
import { lessonPath } from '../lib/routes'
import { paperOf } from '../services/study/examPapers'
import { go } from '../router'
import type { Task } from '../types'
import type { Hit } from '../services/rag/types'
import { getState, useData } from '../store/store'
import { openPage, type ViewerTarget } from '../store/viewer'
import { Dialog } from './Dialog'
import { Inline } from './RichText'

/**
 * عارض الكتاب: الصفحة تأخذ مساحة الشاشة كلها تقريباً، والبحث والفقرات والتصحيحات في لوحة جانبية تُخفى وتُظهر.
 * page: الصفحة كاملة في المساحة، width: بعرض المساحة، actual: الحجم الطبيعي (١٠٠٪). zoom مضاعف فوق ذلك.
 * الرسم بكثافة شاشة الجهاز (حتى ٣ أضعاف) فتبقى المعادلات والرسوم واضحة، والصفحات المرسومة تُحفظ مؤقتاً، والتالية تُجهَّز مسبقاً.
 */
type Fit = 'page' | 'width' | 'actual'
const FIT_KEY = 'rafeeq-reader-fit'
const PANEL_KEY = 'rafeeq-reader-panel'
const MAX_PX = 4800
const PT = 96 / 72
const store = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* بلا تخزين */ } },
}

/** صفحات مرسومة حديثاً (المفتاح: كتاب، صفحة، عرض بالبكسل) */
const rendered = new Map<string, HTMLCanvasElement>()
const remember = (key: string, c: HTMLCanvasElement) => {
  rendered.delete(key)
  rendered.set(key, c)
  while (rendered.size > 8) rendered.delete(rendered.keys().next().value!)
}

export default function PageViewer({ target }: { target: ViewerTarget }) {
  const { bookId } = target
  const book = useData().books.find((b) => b.id === bookId)
  const meta = useDocs()[bookId]
  const ltr = /english|الإنجليزية/i.test(`${book?.subject ?? ''} ${book?.title ?? ''}`)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState('')
  const [fetching, setFetching] = useState(false)
  const [page, setPage] = useState(target.page)
  const [field, setField] = useState(String(target.page))
  const [fit, setFit] = useState<Fit>(() => (store.get(FIT_KEY) as Fit) || 'page')
  const [zoom, setZoom] = useState(1)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [base, setBase] = useState<{ w: number; h: number } | null>(null)
  const [busy, setBusy] = useState(true)
  const [tries, setTries] = useState(0)
  const [pinch, setPinch] = useState(1)
  const [panel, setPanel] = useState<boolean>(() => {
    const saved = store.get(PANEL_KEY)
    const wide = typeof window !== 'undefined' && window.innerWidth >= 1000
    return wide && (saved ? saved === '1' : !!target.quote)
  })
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [paras, setParas] = useState<Hit[]>([])
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let close: (() => void) | undefined
    let dead = false
    void (async () => {
      try {
        let blob = await getPdf(bookId, getState().activeId)
        // الكتاب منزّل بفهرسه فقط: يُجلب ملفه الأصلي من المكتبة مرة واحدة
        if (!blob) {
          setFetching(true)
          const ok = bookId.startsWith('ex-') ? await (await import('../services/study/examPapers')).ensurePaperPdf(bookId) : await (await import('../services/books/library')).ensurePdf(bookId)
          if (ok) blob = await getPdf(bookId, getState().activeId)
          if (!dead) setFetching(false)
        }
        if (dead) return
        if (!blob) return setError('تعذّر جلب صفحات هذا الكتاب. تحقق من الاتصال ثم أعد فتحه، أو نزّله من المكتبة.')
        const pdf = await import('../services/books/pdf')
        const o = await pdf.openDoc(blob)
        if (dead) return o.close()
        close = o.close
        setDoc(o.doc)
      } catch {
        if (!dead) setError('تعذّر فتح هذا الملف.')
      }
    })()
    return () => {
      dead = true
      close?.()
    }
  }, [bookId, tries])

  const total = doc?.numPages ?? 0
  const goTo = useCallback(
    (n: number) => {
      const v = Math.min(Math.max(1, Math.round(n) || 1), total || 1)
      setPage(v)
      setField(String(v))
    },
    [total],
  )

  // مساحة العرض الفعلية (تتغير مع حجم النافذة وإظهار اللوحة)
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [error])

  // أبعاد الصفحة الأصلية
  useEffect(() => {
    if (!doc) return
    let dead = false
    void doc.getPage(Math.min(Math.max(1, page), doc.numPages)).then((p) => {
      if (!dead) {
        const v = p.getViewport({ scale: 1 })
        setBase({ w: v.width, h: v.height })
      }
    })
    return () => {
      dead = true
    }
  }, [doc, page])

  // عرض الصفحة على الشاشة بالبكسل المنطقي
  const cssW = (() => {
    if (!base || !size.w) return 0
    const pad = 24
    const natural = base.w * PT
    const w = fit === 'actual' ? natural : fit === 'width' ? Math.min(size.w - pad, natural * 2.2) : Math.min(size.w - pad, ((size.h - pad) * base.w) / base.h)
    return Math.max(120, w * zoom)
  })()
  const cssH = base ? (cssW * base.h) / base.w : 0

  // الرسم: من الذاكرة إن وُجد، وإلا في لوحة خفية ثم يُنسخ (فلا تومض الصفحة)، ثم تُجهَّز التالية
  useEffect(() => {
    if (!doc || !cssW || !canvas.current) return
    let dead = false
    let task: { cancel: () => void } | undefined
    const n = Math.min(Math.max(1, page), doc.numPages)
    const px = Math.min(MAX_PX, Math.round(cssW * Math.min(devicePixelRatio || 1, 3)))
    const paint = (src: HTMLCanvasElement) => {
      const c = canvas.current
      if (!c) return
      c.width = src.width
      c.height = src.height
      c.getContext('2d')!.drawImage(src, 0, 0)
      c.dataset.page = String(n)
    }
    const draw = async (pn: number) => {
      const key = `${bookId}:${pn}:${px}`
      const hit = rendered.get(key)
      if (hit) return hit
      const pdf = await import('../services/books/pdf')
      const p: PDFPageProxy = await doc.getPage(pn)
      const off = document.createElement('canvas')
      const t = await pdf.renderPage(p, off, px)
      task = t
      await t.promise
      remember(key, off)
      return off
    }
    const timer = setTimeout(() => {
      const cached = rendered.get(`${bookId}:${n}:${px}`)
      if (!cached) setBusy(true)
      void draw(n)
        .then((c) => {
          if (dead) return
          paint(c)
          setBusy(false)
          // الصفحة التالية (والسابقة) تُجهَّز في وقت الفراغ
          const idle = (window as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 200))
          idle(() => {
            if (dead) return
            void (async () => {
              for (const q of [n + 1, n - 1]) if (!dead && q >= 1 && q <= doc.numPages) await draw(q).catch(() => {})
            })()
          })
        })
        .catch((e) => {
          if (!dead && e?.name !== 'RenderingCancelledException') setError('تعذّر عرض هذه الصفحة.')
        })
    }, rendered.has(`${bookId}:${n}:${px}`) ? 0 : 90)
    return () => {
      dead = true
      clearTimeout(timer)
      task?.cancel()
    }
  }, [doc, page, cssW, bookId])

  // صفحة جديدة: تبدأ من أعلاها
  useEffect(() => {
    stage.current?.scrollTo({ top: 0, left: ltr ? 0 : stage.current.scrollWidth })
  }, [page, ltr])

  // فقرات الصفحة المقروءة: يختار الطالب واحدة ويطلب شرحها
  useEffect(() => {
    let dead = false
    if (!meta?.chunkCount) return
    void scopeChunks({ bookIds: [bookId], pages: { bookId, from: page, to: page } }).then((h) => !dead && setParas(h.filter((x) => x.text.length > 40)))
    return () => {
      dead = true
    }
  }, [bookId, page, meta?.chunkCount])

  const setFitMode = (f: Fit) => {
    setFit(f)
    setZoom(1)
    store.set(FIT_KEY, f)
  }
  const zoomBy = (f: number) => setZoom((z) => Math.min(5, Math.max(0.4, +(z * f).toFixed(3))))
  const togglePanel = () => {
    setPanel((v) => {
      store.set(PANEL_KEY, v ? '0' : '1')
      return !v
    })
  }
  const next = () => goTo(page + 1)
  const prev = () => goTo(page - 1)

  // لوحة المفاتيح: الأسهم للتنقل (حسب اتجاه الكتاب)، و+ و- للتكبير، و0 للملاءمة
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select')) return
      const k: Record<string, () => void> = {
        ArrowLeft: ltr ? prev : next,
        ArrowRight: ltr ? next : prev,
        PageDown: next,
        PageUp: prev,
        '+': () => zoomBy(1.2),
        '=': () => zoomBy(1.2),
        '-': () => zoomBy(1 / 1.2),
        '0': () => setFitMode('page'),
      }
      if (k[e.key]) {
        e.preventDefault()
        k[e.key]()
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  // أحدث قيم التنقل للمستمعين المثبتين مرة واحدة (لا تُعاد أثناء الإيماءة)
  const nav = useRef({ next, prev, ltr })
  nav.current = { next, prev, ltr }
  // التكبير بإصبعين والسحب للتحريك وقلب الصفحة بالسحب الأفقي، وCtrl مع العجلة للتكبير
  useEffect(() => {
    const el = stage.current
    if (!el) return
    let start: { d: number; x: number; y: number; t: number; sx: number; sy: number } | null = null
    let scale = 1
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const ts = (e: TouchEvent) => {
      if (e.touches.length === 2) start = { d: dist(e.touches), x: 0, y: 0, t: Date.now(), sx: 0, sy: 0 }
      else if (e.touches.length === 1) start = { d: 0, x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), sx: el.scrollLeft, sy: el.scrollTop }
    }
    const tm = (e: TouchEvent) => {
      if (e.touches.length === 2 && start?.d) {
        e.preventDefault()
        scale = Math.min(4, Math.max(0.5, dist(e.touches) / start.d))
        setPinch(scale)
      }
    }
    const te = (e: TouchEvent) => {
      if (start?.d && e.touches.length < 2) {
        const s = scale
        if (s !== 1) setZoom((z) => Math.min(5, Math.max(0.4, z * s)))
        scale = 1
        setPinch(1)
        start = null
        return
      }
      if (start && !start.d && e.changedTouches.length === 1) {
        const dx = e.changedTouches[0].clientX - start.x
        const dy = e.changedTouches[0].clientY - start.y
        const fits = el.scrollWidth <= el.clientWidth + 2
        // سحب أفقي سريع والصفحة غير مكبرة: قلب الصفحة (الكتاب العربي يُقلب يميناً)
        if (fits && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6 && Date.now() - start.t < 700) (dx > 0) !== nav.current.ltr ? nav.current.next() : nav.current.prev()
      }
      start = null
    }
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      zoomBy(Math.exp(-e.deltaY * 0.002))
    }
    // الفأرة: سحب الصفحة المكبرة
    let drag: { x: number; y: number; l: number; t: number } | null = null
    const md = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      if (el.scrollWidth <= el.clientWidth + 2 && el.scrollHeight <= el.clientHeight + 2) return
      drag = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop }
      el.dataset.drag = '1'
    }
    const mm = (e: PointerEvent) => {
      if (!drag) return
      el.scrollLeft = drag.l - (e.clientX - drag.x)
      el.scrollTop = drag.t - (e.clientY - drag.y)
    }
    const mu = () => {
      drag = null
      delete el.dataset.drag
    }
    el.addEventListener('touchstart', ts, { passive: true })
    el.addEventListener('touchmove', tm, { passive: false })
    el.addEventListener('touchend', te)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerdown', md)
    window.addEventListener('pointermove', mm)
    window.addEventListener('pointerup', mu)
    return () => {
      el.removeEventListener('touchstart', ts)
      el.removeEventListener('touchmove', tm)
      el.removeEventListener('touchend', te)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('pointerdown', md)
      window.removeEventListener('pointermove', mm)
      window.removeEventListener('pointerup', mu)
    }
  }, [doc, error])

  const TASK_OF: Record<PassageAction, Task> = { simple: 'answer', detail: 'answer', steps: 'steps', example: 'examples', terms: 'terms', question: 'check' }
  const askAbout = (h: Hit, a: PassageAction) => {
    const ask = { text: `${PASSAGE_ACTIONS[a].ask} (ص ${num(h.page)})`, task: TASK_OF[a], basis: [{ bookId, i: h.i }], quote: h.text }
    const nb = location.hash.match(/^#\/notebooks\/([^/]+)/)?.[1]
    const here = nb && getState().data.notebooks.find((n) => n.id === nb && n.bookIds.includes(bookId))
    openPage(null)
    if (here) (queueAsk(here.id, ask), go(lessonPath(here.id)))
    else startStudy(bookId, undefined, ask)
  }

  // درس هذه الصفحة في المنهج: للانتقال من الكتاب إلى الدرس
  const pageLesson = (() => {
    const at = (meta?.sections ?? []).filter((x) => x.page <= page && page <= x.endPage)
    return at.find((x) => x.level === 2) ?? at[0]
  })()
  const bad = meta?.badPages.includes(page)
  const weak = meta?.weakPages?.includes(page)
  const errata = errataOf(bookId, page)
  const pct = base && cssW ? Math.round((cssW / (base.w * PT)) * 100) : 0
  const canFull = typeof document !== 'undefined' && !!document.fullscreenEnabled
  const notes = !!(target.quote && page === target.page) || errata.length > 0

  return (
    <Dialog variant="reader" title={book?.title ?? paperOf(bookId)?.title ?? 'الكتاب'} onClose={() => openPage(null)}>
      <div className="reader" ref={root} data-panel={panel || undefined}>
        <div className="reader-bar" role="toolbar" aria-label="أدوات القراءة">
          <div className="rb-group">
            <button className="icon-btn" onClick={prev} disabled={page <= 1} aria-label="الصفحة السابقة" title="الصفحة السابقة">
              <ChevronRight />
            </button>
            <label className="reader-page">
              <span className="rb-label">صفحة</span>
              <input inputMode="numeric" value={field} onChange={(e) => setField(e.target.value.replace(/[^\d٠-٩]/g, ''))} onBlur={() => goTo(Number(field.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))))} onKeyDown={(e) => e.key === 'Enter' && goTo(Number(field.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))))} aria-label="انتقل إلى صفحة" />
              {total > 0 && <span className="muted">من {num(total)}</span>}
            </label>
            <button className="icon-btn" onClick={next} disabled={!total || page >= total} aria-label="الصفحة التالية" title="الصفحة التالية">
              <ChevronLeft />
            </button>
          </div>
          <div className="rb-group rb-zoom">
            <button className="icon-btn" onClick={() => zoomBy(1 / 1.2)} aria-label="تصغير" title="تصغير">
              <Minus />
            </button>
            <button className="rb-pct" onClick={() => setFitMode('actual')} title="الحجم الطبيعي" aria-label={`التكبير ${num(pct)}٪، اضغط للحجم الطبيعي`}>
              {num(pct)}٪
            </button>
            <button className="icon-btn" onClick={() => zoomBy(1.2)} aria-label="تكبير" title="تكبير">
              <Plus />
            </button>
          </div>
          <div className="rb-group">
            <button className="icon-btn" aria-pressed={fit === 'page' && zoom === 1} onClick={() => setFitMode('page')} aria-label="الصفحة كاملة" title="الصفحة كاملة">
              <RectangleVertical />
            </button>
            <button className="icon-btn" aria-pressed={fit === 'width' && zoom === 1} onClick={() => setFitMode('width')} aria-label="ملاءمة العرض" title="ملاءمة العرض">
              <StretchHorizontal />
            </button>
            {canFull && (
              <button className="icon-btn rb-full" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void root.current?.requestFullscreen())} aria-label="ملء الشاشة" title="ملء الشاشة">
                <Maximize />
              </button>
            )}
          </div>
          <span className="grow" />
          {pageLesson && (
            <button className="btn btn-sm rb-lesson" onClick={() => (openPage(null), startStudy(bookId, focusOf(bookId, pageLesson)))} title={`ادرس «${pageLesson.title}» في مساحة الدرس`}>
              <GraduationCap aria-hidden="true" />
              <span>ادرس درس هذه الصفحة</span>
            </button>
          )}
          <button className="btn btn-sm rb-panel" aria-pressed={panel} onClick={togglePanel} title={panel ? 'إخفاء اللوحة' : 'البحث والفقرات'}>
            {panel ? <PanelLeftClose aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
            <span>{panel ? 'إخفاء' : 'البحث والفقرات'}</span>
            {!panel && notes && <span className="rb-dot" aria-label="في هذه الصفحة ملاحظة" />}
          </button>
        </div>
        {errata.length > 0 && !panel && (
          <button className="reader-alert" onClick={togglePanel}>
            تصحيح موثّق في هذه الصفحة: في الكتاب «{errata[0].original}»، والصحيح «{errata[0].correct}»
          </button>
        )}
        {fetching && !error && <p className="thinking">يجلب صفحات الكتاب الأصلية إلى هذا الجهاز (مرة واحدة)…</p>}
        <div className="reader-main">
          {error ? (
            <div className="reader-error">
              <p>{error}</p>
              <button className="btn btn-sm" onClick={() => { setError(''); setDoc(null); setTries((t) => t + 1) }}>
                إعادة المحاولة
              </button>
            </div>
          ) : (
            <div className="reader-stage" ref={stage} tabIndex={0} aria-label={`صفحة ${num(page)} من ${num(total)}`} data-zoomed={cssW > size.w - 20 || cssH > size.h - 20 || undefined}>
              {!doc && (
                <div className="reader-loading">
                  <LoaderCircle className="spin" aria-hidden="true" /> جارٍ فتح الكتاب…
                </div>
              )}
              {doc && cssW > 0 && (
                <div className="reader-sheet" style={{ width: cssW, height: cssH, transform: pinch !== 1 ? `scale(${pinch})` : undefined }}>
                  <canvas dir="ltr" ref={canvas} role="img" aria-label={`صفحة ${num(page)}`} style={{ width: cssW, height: cssH }} />
                  {busy && (
                    <span className="reader-busy" aria-hidden="true">
                      <LoaderCircle className="spin" />
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
          {panel && (
            <aside className="reader-side" aria-label="البحث والفقرات">
              {target.quote && page === target.page && (
                <blockquote className="cite-quote">
                  <p>
                    <Inline text={target.quote} />
                  </p>
                </blockquote>
              )}
              {errata.map((e) => (
                <div key={e.page + e.where} className="warn erratum" role="note">
                  <strong>تصحيح موثّق في هذه الصفحة ({e.where}):</strong> في الكتاب «{e.original}»، والصحيح «{e.correct}». <small>{e.proof}</small>
                </div>
              ))}
              {bad && <p className="hint">نص هذه الصفحة غير مفهرس، فلن تظهر في البحث.</p>}
              {weak && <p className="hint">بعض رسوم هذه الصفحة أو معادلاتها أو رموزها لم تُقرأ، فاعتمد على صورتها.</p>}
              {!!meta?.chunkCount && (
                <form
                  className="search"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (query.trim()) void textSearch(query, { bookIds: [bookId] }, 15).then((r) => setHits(r.hits))
                    else setHits(null)
                  }}
                >
                  <Search aria-hidden="true" />
                  <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث داخل الكتاب" aria-label="ابحث داخل الكتاب" />
                </form>
              )}
              {hits && (
                <ul className="reader-hits">
                  {hits.length === 0 && <li className="muted">لا نتائج في النص المفهرس.</li>}
                  {hits.map((h) => (
                    <li key={h.i}>
                      <button onClick={() => { goTo(h.page); setHits(null) }}>
                        <b>ص {num(h.page)}</b> {h.text.slice(0, 110)}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {paras.length > 0 && (
                <section className="page-paras" aria-label="اسأل عن فقرة من هذه الصفحة">
                  <h3>
                    <MessageCircleQuestion aria-hidden="true" /> اسأل رفيق عن فقرة من هذه الصفحة
                  </h3>
                  {paras.map((h) => (
                    <details key={h.i} className="para">
                      <summary>{h.text.slice(0, 140)}{h.text.length > 140 ? '…' : ''}</summary>
                      <p className="para-text">{h.text}</p>
                      <div className="chips">
                        {(Object.keys(PASSAGE_ACTIONS) as PassageAction[]).map((a) => (
                          <button key={a} className="chip" onClick={() => askAbout(h, a)}>
                            {PASSAGE_ACTIONS[a].label}
                          </button>
                        ))}
                      </div>
                    </details>
                  ))}
                  <p className="hint">النص مقروء آلياً من الصفحة وقد تكون بعض رموزه غير دقيقة؛ الصورة هي المرجع.</p>
                </section>
              )}
              <button className="btn btn-sm reader-side-close" onClick={togglePanel}>
                <Expand aria-hidden="true" /> اعرض الصفحة وحدها
              </button>
            </aside>
          )}
        </div>
      </div>
    </Dialog>
  )
}
