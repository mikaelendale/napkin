// The Understand screen's live console (docs/DESIGN.md "The screen talks"): what the agent is doing, as it does it.
// Read top to bottom: the work log (one row per tool or step, with a quiet dot-matrix loader while it runs), with the
// thinking typing out where it happened (folds to one line once it answers), then the plan landing row by row.
// Pure presentation.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BookOpen, Brain, Check, ShieldCheck, X } from 'lucide-react'
import type { DraftSpec } from '../../../core/designer.js'
import { Engraved, LedLens } from '@/components/brand/materials'
import type { Step, Thought, ToolEntry } from '@/hooks/use-napkin'
import { cn } from '@/lib/utils'
import { draftRows, logRows, parseThought, THOUGHT_CPS, useStreamedLength, useThoughtSegments, type Kind, type ThoughtBlock } from './understand-console-lib'

const secs = (ms: number) => (ms / 1000).toFixed(1)

/* ---------- Dot-matrix loader ---------- */

/**
 * A 3×3 dot matrix whose dots light in a diagonal wave: the "working" mark for a running row. No spin, no glow.
 * Still (all dots half lit) when reduced motion is on.
 */
export function DotLoader({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('inline-grid grid-cols-3 gap-[1.5px]', className)}>
      {Array.from({ length: 9 }, (_, i) => (
        <span
          key={i}
          className="animate-caret-blink size-[2.5px] rounded-full bg-current motion-reduce:animate-none motion-reduce:opacity-60"
          style={{ animationDelay: `${((i % 3) + Math.floor(i / 3)) * 110}ms`, animationDuration: '1.1s' }}
        />
      ))}
    </span>
  )
}

/** The block caret at the end of text that is still being written: solid while it types, blinking while it waits. */
export function Caret({ className, blink = true }: { className?: string; blink?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'ml-0.5 inline-block h-[1.05em] w-[0.5em] translate-y-[0.15em] bg-blue',
        blink && 'animate-caret-blink motion-reduce:animate-none',
        className,
      )}
    />
  )
}

/* ---------- Thinking ---------- */

/** The first `n` characters of a block's parts. */
function firstChars(parts: ThoughtBlock['parts'], n: number): ThoughtBlock['parts'] {
  const out: ThoughtBlock['parts'] = []
  for (const p of parts) {
    if (n <= 0) break
    out.push({ ...p, text: p.text.slice(0, n) })
    n -= p.text.length
  }
  return out
}

/**
 * The thought so far, `n` characters of it. While it types, the blue caret sits at the typing point and the rest of
 * the word being typed is laid out but clear, so a word never jumps to the next line halfway through.
 */
function ThoughtText({ blocks, n, live }: { blocks: ThoughtBlock[]; n: number; live: boolean }) {
  const total = blocks.reduce((sum, b) => sum + b.length, 0)
  const out: ReactNode[] = []
  let left = n
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    if (i > 0 && left <= 0) break
    const take = Math.min(left, b.length)
    left -= take
    const atPoint = take < b.length || left <= 0 || i === blocks.length - 1
    const parts = firstChars(b.parts, take).map((p, j) =>
      p.bold && !b.title ? (
        <span key={j} className="text-screen-fg/90">
          {p.text}
        </span>
      ) : (
        <Fragment key={j}>{p.text}</Fragment>
      ),
    )
    const rest = take < b.length ? (/^\S*/.exec(b.parts.map((p) => p.text).join('').slice(take))?.[0] ?? '') : ''
    out.push(
      <p key={i} className={b.title ? 'pt-1 text-xs font-medium text-screen-fg first:pt-0 xl:text-[13px]' : 'text-[13px] leading-relaxed text-screen-dim xl:text-sm'}>
        {parts}
        {live && atPoint && (
          <>
            <span className="relative">
              <Caret className="absolute top-0 left-0" blink={n >= total} />
            </span>
            <span aria-hidden className="text-transparent">
              {rest}
            </span>
          </>
        )}
      </p>,
    )
    if (atPoint) break
  }
  return <div className="grid gap-2">{out}</div>
}

const ROW = 'grid grid-cols-[2.4rem_1rem_minmax(0,1fr)_auto] gap-x-2.5'

/**
 * One pass of the agent's thinking, as a row of the log. While it thinks the text types out beside the brain mark;
 * once it moves on it folds to "Thought for 4.2 s", with a key to open it again.
 */
function ThoughtRow({ text, at, took, ended, speed, newest }: { text: string; at?: number; took?: number; ended: boolean; speed: number; newest: boolean }) {
  const blocks = useMemo(() => parseThought(text), [text])
  const n = useStreamedLength(
    blocks.reduce((sum, b) => sum + b.length, 0),
    !ended,
    THOUGHT_CPS * speed,
  )
  const [shown, setShown] = useState<boolean>()
  const open = shown ?? !ended
  const boxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    if (!ended) box.scrollTop = box.scrollHeight
    // Fade the top edge only once older lines have scrolled up under it.
    box.dataset.scrolled = String(box.scrollTop > 0)
  }, [n, ended, open])

  return (
    <li className={cn(ROW, 'animate-in fade-in slide-in-from-bottom-1 duration-200 ease-out motion-reduce:animate-none')} aria-label="The agent's thinking">
      <span className="text-right text-screen-dim/70 tabular-nums">{at !== undefined ? secs(at) : ''}</span>
      <span className={cn('grid h-[1.3em] place-items-center', ended ? 'text-screen-dim' : 'text-screen-fg')}>
        <Brain className="size-3.5" strokeWidth={1.75} />
      </span>
      <div className="col-span-2 grid min-w-0 gap-2">
        {/* While it streams the header says "Thinking"; once folded, this line says for how long. */}
        {ended && (
          <div className="flex items-center justify-between gap-3">
            <span className={newest ? 'text-screen-fg' : 'text-screen-dim'}>{took !== undefined ? `Thought for ${secs(took)} s` : 'Thought'}</span>
            <button
              type="button"
              onClick={() => setShown(!open)}
              aria-expanded={open}
              className="key-ink -my-1 rounded-[6px] px-2 py-1 font-mono text-[11px] leading-none text-screen-dim outline-none focus-visible:ring-2 focus-visible:ring-blue/60"
            >
              {open ? 'Hide' : 'Show'}
            </button>
          </div>
        )}
        {open && (
          <div
            ref={boxRef}
            onScroll={(e) => (e.currentTarget.dataset.scrolled = String(e.currentTarget.scrollTop > 0))}
            className={cn(
              'animate-in fade-in max-h-[min(36vh,20rem)] overflow-y-auto font-sans duration-150 motion-reduce:animate-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
              'data-[scrolled=true]:[mask-image:linear-gradient(to_bottom,transparent,black_12px)]',
            )}
          >
            <ThoughtText blocks={blocks} n={n} live={!ended} />
          </div>
        )}
      </div>
    </li>
  )
}

/* ---------- Work log ---------- */

function KindIcon({ kind }: { kind: Kind }) {
  if (kind === 'skill') return <BookOpen className="size-3.5" strokeWidth={1.75} />
  if (kind === 'check') return <ShieldCheck className="size-3.5" strokeWidth={1.75} />
  return <span className="block size-1.5 rounded-full bg-current" />
}

type WorkLogProps = {
  steps: Step[]
  tools: ToolEntry[]
  /** A quiet "still working" row at the end, for gaps where nothing else shows the agent is busy. */
  waiting?: string
  /** The agent's thinking: a row per pass, at the time it began, typing out while `live`. */
  thought?: Thought
  live?: boolean
  /** Replay speed: thoughts type out this much faster. */
  speed?: number
  /** When the agent started (performance.now()), to time a pass of thinking that reopens. */
  startedAt?: number
}

/** What the agent did, in order: tool calls and steps, its thinking where it happened, and a waiting row. */
export function WorkLog({ steps, tools, waiting, thought, live = false, speed = 1, startedAt }: WorkLogProps) {
  const rows = logRows(steps, tools)
  const segs = useThoughtSegments(thought, startedAt, speed)
  const text = thought?.text ?? ''
  const thinkingNow = live && Boolean(text.trim()) && thought?.endedAt === undefined
  // Rows and passes of thinking by time (a pass that has only just arrived goes last).
  const items = [
    ...rows.map((r) => ({ at: r.at, row: r, seg: -1 })),
    ...segs.map((g, i) => ({ at: g.at ?? Infinity, row: undefined, seg: i })),
  ].sort((a, b) => a.at - b.at || (a.row ? 1 : 0) - (b.row ? 1 : 0))
  const last = items[items.length - 1]
  if (items.length === 0 && !waiting) return null
  const isNewest = (item: (typeof items)[number]) => item === last && !waiting && !thinkingNow

  const row = (r: (typeof rows)[number], newest: boolean) => {
    const failed = r.ok === false
    return (
      <li key={r.key} className={cn(ROW, 'animate-in fade-in slide-in-from-bottom-1 duration-200 ease-out motion-reduce:animate-none')}>
        <span className="text-right text-screen-dim/70 tabular-nums">{secs(r.at)}</span>
        <span className={cn('grid h-[1.3em] place-items-center', failed || r.running ? 'text-screen-fg' : 'text-screen-dim')}>
          <KindIcon kind={r.kind} />
        </span>
        <span className={cn('min-w-0 break-words', r.running || failed || newest ? 'text-screen-fg' : 'text-screen-dim')}>
          {r.label}
          {failed && r.detail && r.detail.length > 0 && (
            <span className="mt-1.5 grid gap-1 text-xs text-screen-dim">
              {r.detail.map((d, j) => (
                <span key={j} className="flex gap-2">
                  <span aria-hidden>–</span>
                  <span className="min-w-0">{d}</span>
                </span>
              ))}
            </span>
          )}
        </span>
        <span className="flex h-[1.3em] items-center justify-end gap-2 text-screen-dim">
          {r.ms !== undefined && !r.running && <span className="text-xs tabular-nums">{secs(r.ms)} s</span>}
          {r.running ? (
            <DotLoader className="text-screen-fg" />
          ) : failed ? (
            <X className="size-3.5 text-screen-fg" strokeWidth={2.25} aria-label="Failed" />
          ) : (
            <Check className="size-3.5" strokeWidth={2} aria-label="Done" />
          )}
        </span>
      </li>
    )
  }

  return (
    <ol className="grid gap-2.5 font-mono text-[13px] leading-snug xl:text-sm" aria-label="What the agent did">
      {items.map((item) => {
        if (item.row) return row(item.row, isNewest(item))
        const g = segs[item.seg]
        const final = item.seg === segs.length - 1
        const ended = !final || !thinkingNow
        const end = final ? thought?.endedAt : g.end
        return (
          <ThoughtRow
            key={`thought${item.seg}`}
            text={text.slice(g.from, final ? undefined : segs[item.seg + 1].from)}
            at={g.at}
            took={end !== undefined && g.at !== undefined ? Math.max(0, end - g.at) : undefined}
            ended={ended}
            speed={speed}
            newest={isNewest(item)}
          />
        )
      })}
      {waiting && (
        <li className={cn(ROW, 'animate-in fade-in text-screen-fg duration-200 motion-reduce:animate-none')}>
          <span />
          <span className="grid h-[1.3em] place-items-center">
            <DotLoader />
          </span>
          <span>{waiting}</span>
          <span />
        </li>
      )}
    </ol>
  )
}

/* ---------- The plan forming ---------- */

/**
 * The plan as it lands: the theme, then a row per landmark, then each light's colour and what lights it (`shown`
 * says which have landed; see useReveal). Stays in the log once the plan is done, as "The plan".
 */
export function PlanForming({ plan, shown, live }: { plan: DraftSpec; shown: ReadonlySet<string>; live: boolean }) {
  const rows = draftRows(plan).filter((r) => shown.has(`r:${r.id}`))
  return (
    <section className="animate-in fade-in grid gap-3 border-t border-white/10 pt-5 duration-200 motion-reduce:animate-none" aria-label="The plan">
      <Engraved onScreen className="flex items-center gap-2">
        {live ? 'Writing the plan' : 'The plan'}
        {live && <DotLoader className="text-screen-dim" />}
      </Engraved>
      {plan.theme && <p className="text-[15px] text-screen-fg first-letter:uppercase xl:text-base">{plan.theme}</p>}
      {rows.length > 0 && (
        <ul className="grid gap-2 text-sm xl:text-[15px]">
          {rows.map((r) => {
            const lit = shown.has(`d:${r.id}`)
            const detail = [r.color, r.how, r.control].filter(Boolean).join(' · ')
            return (
              <li key={r.id} className="animate-in fade-in slide-in-from-bottom-1 flex items-center gap-2.5 duration-200 ease-out motion-reduce:animate-none">
                {lit && r.color ? (
                  <LedLens color={r.color} size={11} className="animate-in fade-in zoom-in-50 duration-200 ease-out motion-reduce:animate-none" />
                ) : (
                  <span aria-hidden className="size-[11px] shrink-0 rounded-full border border-screen-dim/60" />
                )}
                <span className="text-screen-fg first-letter:uppercase">{r.label}</span>
                {lit && detail && (
                  <span className="animate-in fade-in min-w-0 truncate text-screen-dim duration-200 motion-reduce:animate-none">{detail}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/* ---------- Typing ---------- */

/** Text typed in place: the untyped rest is laid out but clear, so lines never re-wrap as it types. */
export function Typed({ text, shown, children }: { text: string; shown: number; children?: ReactNode }) {
  const done = shown >= text.length
  return (
    <>
      <span aria-hidden={!done}>{text.slice(0, shown)}</span>
      {!done && (
        <>
          <span className="relative">
            <Caret className="absolute top-0 left-0" blink={false} />
          </span>
          <span aria-hidden className="text-transparent">
            {text.slice(shown)}
          </span>
          <span className="sr-only">{text}</span>
        </>
      )}
      {children}
    </>
  )
}
