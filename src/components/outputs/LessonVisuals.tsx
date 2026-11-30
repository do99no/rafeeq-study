import { Fragment, useState } from 'react'
import { ArrowDown, ArrowLeft, ChevronLeft, Eye, ListChecks, RotateCcw } from 'lucide-react'
import { num } from '../../lib/format'
import { citeOf, textWithCites, type LessonPack } from '../../services/study/lessonPack'
import type { Citation } from '../../types'
import { Inline, openCite, pageLabel, RichText } from '../RichText'

/**
 * عروض مرئية لطرق الشرح المحفوظة: تُبنى من النص المحفوظ نفسه دون أي طلب ذكاء اصطناعي.
 * كل عرض يحتفظ بأرقام المقاطع فيظهر رابط الصفحة، وإن لم يتعرف على البنية عرض النص كما هو.
 */

const CITE = /\s*\[(\d+)\]/g
/** نص بلا [n] مع استشهاداته */
function split(p: LessonPack, s: string): { text: string; cites: Citation[] } {
  const ns = [...new Set([...s.matchAll(CITE)].map((m) => Number(m[1])))]
  return { text: s.replace(CITE, '').replace(/\s*(?:->|=>|→)\s*/g, ' ← ').replace(/\s+([.،؛:])/g, '$1').trim(), cites: ns.flatMap((n) => citeOf(p, n) ?? []) }
}
function Cites({ cites }: { cites: Citation[] }) {
  if (!cites.length) return null
  return (
    <span className="vz-cites">
      {cites.map((c) => (
        <button key={c.n} className="mapc-cite" onClick={() => openCite(c)} aria-label={`${c.bookTitle}، ${pageLabel(c)}`} title={pageLabel(c)}>
          ص {num(c.page)}
        </button>
      ))}
    </span>
  )
}
function Rich({ p, text }: { p: LessonPack; text: string }) {
  if (!text.trim()) return null
  const t = textWithCites(p, text)
  return <RichText text={t.text} citations={t.citations} />
}

// ===== تقسيم النص إلى قوائم مرقمة ونصوص بينها =====
type Seg = { list: string[] } | { text: string }
const ITEM = /^\s*(?:>\s*)?(\d{1,2})[.)-]\s+(.+)$/
export function segments(text: string): Seg[] {
  // «1. … 2. … 3. …» في سطر واحد: يُفصل إلى أسطر
  const lines = text.split('\n').flatMap((l) => (ITEM.test(l) && /\s\d{1,2}\.\s/.test(l.replace(ITEM, '$2')) ? l.split(/\s(?=\d{1,2}\.\s)/) : [l]))
  const out: Seg[] = []
  for (const l of lines) {
    const m = ITEM.exec(l)
    const last = out.at(-1)
    if (m) {
      if (last && 'list' in last) last.list.push(m[2])
      else out.push({ list: [m[2]] })
    } else if (last && 'text' in last) last.text += '\n' + l
    else if (last && 'list' in last && /^\s{2,}\S/.test(l)) last.list[last.list.length - 1] += '\n' + l.trim()
    else out.push({ text: l })
  }
  return out.filter((s) => ('list' in s ? s.list.length : s.text.trim()))
}
const hasList = (text: string, min = 3) => segments(text).some((s) => 'list' in s && s.list.length >= min)

/** «**عنوان**: نص» ← العنوان بارزاً */
function Step({ p, s }: { p: LessonPack; s: string }) {
  const { text, cites } = split(p, s)
  const m = /^\*\*([^*]{1,60})\*\*\s*[:：]?\s*(.*)$/s.exec(text)
  return (
    <>
      {m ? (
        <>
          <strong className="vz-step-title">{m[1]}</strong>
          {m[2] && <span className="vz-step-text"><Inline text={m[2]} /></span>}
        </>
      ) : (
        <span className="vz-step-text"><Inline text={text} /></span>
      )}
      <Cites cites={cites} />
    </>
  )
}

// ===== التسلسل: مخطط تدفق بأسهم =====
export function SequenceFlow({ p, text }: { p: LessonPack; text: string }) {
  return (
    <div className="vz">
      {segments(text).map((s, i) =>
        'list' in s ? (
          <ol key={i} className="vz-flow" aria-label="خطوات بالترتيب">
            {s.list.map((x, j) => (
              <Fragment key={j}>
                <li className="vz-flow-step" data-b={j % 6}>
                  <span className="vz-num" aria-hidden="true">{num(j + 1)}</span>
                  <span className="vz-body"><Step p={p} s={x} /></span>
                </li>
                {j < s.list.length - 1 && <li className="vz-arrow" aria-hidden="true"><ArrowDown /></li>}
              </Fragment>
            ))}
          </ol>
        ) : (
          <Rich key={i} p={p} text={s.text} />
        ),
      )}
    </div>
  )
}

// ===== خطوات الحل التفاعلية: خطوة بعد خطوة، أو كلها =====
/** after: ما يلي الخطوات (النتيجة مثلاً) لا يظهر قبل كشفها كلها */
function StepReveal({ p, list, after }: { p: LessonPack; list: string[]; after?: string }) {
  const [shown, setShown] = useState(1)
  const done = shown >= list.length
  return (
    <div className="vz-reveal">
      <ol className="vz-flow vz-solve">
        {list.slice(0, shown).map((x, j) => (
          <li key={j} className="vz-flow-step vz-in" data-b={j % 6}>
            <span className="vz-num" aria-hidden="true">{num(j + 1)}</span>
            <span className="vz-body"><Step p={p} s={x} /></span>
          </li>
        ))}
      </ol>
      {done && after && <div className="vz-in"><Rich p={p} text={after} /></div>}
      <div className="btn-row vz-reveal-bar">
        <span className="muted" aria-live="polite">الخطوة {num(Math.min(shown, list.length))} من {num(list.length)}</span>
        {!done ? (
          <>
            <button className="btn btn-primary btn-sm" onClick={() => setShown(shown + 1)}>
              الخطوة التالية <ChevronLeft aria-hidden="true" />
            </button>
            <button className="btn btn-sm" onClick={() => setShown(list.length)}>
              <ListChecks aria-hidden="true" /> كل الخطوات
            </button>
          </>
        ) : (
          list.length > 1 && (
            <button className="btn btn-sm" onClick={() => setShown(1)}>
              <RotateCcw aria-hidden="true" /> من البداية
            </button>
          )
        )}
      </div>
    </div>
  )
}
export function SolveSteps({ p, text }: { p: LessonPack; text: string }) {
  return (
    <div className="vz">
      <p className="hint">فكّر في كل خطوة قبل أن تكشف التالية.</p>
      {segments(text).map((s, i, all) => {
        const prev = all[i - 1]
        // النص الذي يلي قائمة خطوات (النتيجة) يُعرض داخلها بعد كشف الخطوات
        if ('text' in s && prev && 'list' in prev && !/^#/.test(s.text.trim())) return null
        const next = all[i + 1]
        return 'list' in s ? <StepReveal key={i} p={p} list={s.list} after={next && 'text' in next && !/^#/.test(next.text.trim()) ? next.text : undefined} /> : <Rich key={i} p={p} text={s.text} />
      })}
    </div>
  )
}

// ===== السبب والنتيجة: سبب ← نتيجة =====
const ARROW = /\s*(?:←|→|⟵|⟶|->|=>|⇐|⇒)\s*/
export function causePairs(text: string) {
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s*/, '').trim())
    .filter((l) => ARROW.test(l))
    .map((l) => {
      const [a, ...b] = l.split(ARROW)
      return { cause: a.replace(/^\*\*(?:السبب|سبب)\*\*\s*[:：]?|^(?:السبب|سبب)\s*[:：]\s*/, '').replace(/^إذا كان(?:ت)?\s+/, '').trim(), effect: b.join(' ← ').replace(/^\*{0,2}(?:النتيجة|نتيجة)\*{0,2}\s*[:：]\s*/, '').trim() }
    })
    .filter((x) => x.cause && x.effect)
}
export function CauseMap({ p, text }: { p: LessonPack; text: string }) {
  const pairs = causePairs(text)
  const rest = text.split('\n').filter((l) => l.trim() && !ARROW.test(l)).join('\n')
  return (
    <div className="vz">
      <div className="vz-cause-head" aria-hidden="true">
        <span>السبب</span>
        <span />
        <span>النتيجة</span>
      </div>
      <ul className="vz-cause">
        {pairs.map((x, i) => {
          const c = split(p, x.cause)
          const e = split(p, x.effect)
          return (
            <li key={i}>
              <span className="vz-c"><span className="sr-only">السبب: </span><Inline text={c.text} /><Cites cites={c.cites} /></span>
              <span className="vz-to" aria-hidden="true"><ArrowLeft /></span>
              <span className="vz-e"><span className="sr-only">النتيجة: </span><Inline text={e.text} /><Cites cites={e.cites} /></span>
            </li>
          )
        })}
      </ul>
      <Rich p={p} text={rest} />
    </div>
  )
}

// ===== المقارنة: جدول على الشاشة العريضة، وبطاقات على الهاتف =====
const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
export function compareTable(text: string) {
  const lines = text.split('\n')
  const i = lines.findIndex((l, k) => l.includes('|') && /^\s*\|?\s*:?-{2,}/.test(lines[k + 1] ?? ''))
  if (i < 0) return null
  const head = cells(lines[i])
  const rows: string[][] = []
  let j = i + 2
  for (; j < lines.length && lines[j].includes('|'); j++) rows.push(cells(lines[j]))
  return { head, rows, before: lines.slice(0, i).join('\n'), after: lines.slice(j).join('\n') }
}
export function CompareView({ p, text }: { p: LessonPack; text: string }) {
  const t = compareTable(text)
  if (!t) return <Rich p={p} text={text} />
  return (
    <div className="vz">
      <Rich p={p} text={t.before} />
      <div className="vz-compare" role="table" aria-label="مقارنة">
        <div className="vz-row vz-row-head" role="row">
          {t.head.map((h, k) => (
            <span key={k} role="columnheader"><Inline text={h} /></span>
          ))}
        </div>
        {t.rows.map((r, k) => (
          <div key={k} className="vz-row" role="row">
            {t.head.map((h, c) => {
              const v = split(p, r[c] ?? '')
              return (
                <span key={c} role={c === 0 ? 'rowheader' : 'cell'} data-label={h.replace(/\*\*/g, '')}>
                  <Inline text={v.text} />
                  <Cites cites={v.cites} />
                </span>
              )
            })}
          </div>
        ))}
      </div>
      <Rich p={p} text={t.after} />
    </div>
  )
}

// ===== أمثلة تُكشف حلولها تدريجياً =====
const SOL = /(?:^|\n)\s*(?:[-*]\s*|[\d٠-٩]{1,2}[.)]\s*)?\**(?:الحل|المعطيات|المعطى|التعويض|الإجابة|الإعراب|الشرح|التوضيح|التطبيق|Answer|Solution)\**\s*[:：]/
export function exampleBlocks(text: string) {
  const lines = text.split('\n').map((l) => l.replace(/^\s*>\s?/, ''))
  const blocks: string[] = []
  for (const l of lines) {
    // «مثال 1:» أو «المثال الأول:» أو «Example 1:»
    if (/^\s*\**\s*(?:(?:ال)?مثال|Example)/.test(l) || !blocks.length) blocks.push(l)
    else blocks[blocks.length - 1] += '\n' + l
  }
  return blocks.map((b) => b.trim()).filter(Boolean)
}
function Example({ p, block, k }: { p: LessonPack; block: string; k: number }) {
  const [open, setOpen] = useState(false)
  const m = SOL.exec(block)
  const cut = m ? m.index : -1
  const head = cut > 10 ? block.slice(0, cut) : block
  const body = cut > 10 ? block.slice(cut) : ''
  return (
    <li className="vz-example">
      <span className="vz-num" aria-hidden="true">{num(k + 1)}</span>
      <div className="vz-body">
        <Rich p={p} text={head.replace(/^\s*\**\s*(?:ال)?مثال(?:\s+(?:[\d٠-٩]+|ال[ء-ي]+))?\s*\**\s*[:：]?\s*/, '')} />
        {body &&
          (open ? (
            <div className="vz-solution vz-in"><Rich p={p} text={body} /></div>
          ) : (
            <button className="btn btn-sm" onClick={() => setOpen(true)}>
              <Eye aria-hidden="true" /> حاول أولاً، ثم اكشف الحل
            </button>
          ))}
      </div>
    </li>
  )
}
export function ExamplesView({ p, text }: { p: LessonPack; text: string }) {
  const blocks = exampleBlocks(text)
  if (blocks.length < 2 && !SOL.test(text)) return <Rich p={p} text={text} />
  return (
    <ol className="vz vz-examples">
      {blocks.map((b, k) => (
        <Example key={k} p={p} block={b} k={k} />
      ))}
    </ol>
  )
}

/** هل يصلح العرض المرئي لهذا النص (وإلا يُعرض النص) */
export const visualOk = {
  sequence: (t: string) => hasList(t, 2),
  solve: (t: string) => hasList(t, 2),
  cause: (t: string) => causePairs(t).length >= 2,
  compare: (t: string) => !!compareTable(t),
  examples: (t: string) => exampleBlocks(t).length >= 1,
}
