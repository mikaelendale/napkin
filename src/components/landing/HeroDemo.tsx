// The landing's hero: the app itself, replaying. On the paper, a sample drawing, with the agent's blue marks forming
// on it as the model writes them. Beside it, the Napkin device: the screen replays the same saved run (thinking, work
// log, plan forming, the answer typed in) and the lights land on the aluminium as round keys.
// It goes cat → robot → heart while on screen. Picking a drawing replays that one and stops the round.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { DraftSpec } from '../../../core/designer.js'
import { PhotoFrame } from '@/components/app/PhotoFrame'
import { SummaryBlock } from '@/components/app/SummaryBlock'
import { Mascot } from '@/components/brand/Mascot'
import { Device, Engraved, LedLens, Readout, Screen, Sheet } from '@/components/brand/materials'
import { DesignRounds } from '@/components/app/DesignRounds'
import { PlanForming, WorkLog } from '@/components/brand/understand-console'
import { draftRows, planBeats, useReveal } from '@/components/brand/understand-console-lib'
import { describeGroup, lightRows } from '@/lib/edit-spec'
import { SAMPLES } from '@/lib/samples'
import { cn } from '@/lib/utils'
import { overlayFromDraft, useAgentAt, useInView, useReducedMotion, useRun, useRunClock, withoutMissingOptions } from './replay'

const SPEED = 1.5 // the app's own replay speed
const HOLD_MS = 7000 // how long the answer stays up before the next drawing (wall time)

export function HeroDemo({ className }: { className?: string }) {
  const [ref, inView] = useInView<HTMLDivElement>(0.2)
  const reduced = useReducedMotion()
  const [pick, setPick] = useState({ i: 0, round: 0, pinned: false })
  const sample = SAMPLES[pick.i % SAMPLES.length]
  const run = useRun(sample.id)
  const end = run ? run.agentMs + HOLD_MS * SPEED : 1
  const ms = useRunClock(inView && Boolean(run), `${sample.id}-${pick.round}`, SPEED, end)
  const agent = useAgentAt(run, ms)
  const { spec, draft } = agent

  // On to the next drawing once this answer has been up for a while (never under reduced motion, nor once picked).
  if (run && !reduced && !pick.pinned && ms >= end) setPick({ i: pick.i + 1, round: pick.round + 1, pinned: false })

  const overlay = spec ?? overlayFromDraft(draft)
  const key = `${sample.id}-${pick.round}`

  return (
    <div ref={ref} className={cn('grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,1.04fr)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]', className)}>
      <Sheet className="flex min-h-[420px] flex-col p-6 md:min-h-0 md:p-8">
        <div className="flex items-baseline justify-between gap-4">
          <Engraved>Your drawing</Engraved>
          <Engraved className={cn('transition-opacity duration-500 max-sm:hidden', spec ? 'opacity-100' : 'opacity-0')}>Blue marks show what Napkin read</Engraved>
        </div>
        {run ? (
          <PhotoFrame key={key} src={sample.url} spec={overlay} live={!spec && Boolean(draft)} reveal />
        ) : (
          <div className="flex-1" />
        )}
        <Picker current={sample.id} onPick={(i) => setPick((p) => ({ i, round: p.round + 1, pinned: true }))} />
      </Sheet>

      <ReadDevice key={key} runKey={key} label={sample.label} agentMs={run?.agentMs} ms={ms} agent={agent} reduced={reduced} />
    </div>
  )
}

/** The three sample drawings, as on the app's first screen. */
function Picker({ current, onPick }: { current: string; onPick: (i: number) => void }) {
  return (
    <div className="grid gap-2.5">
      <Engraved>Watch it read one of ours</Engraved>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {SAMPLES.map((s, i) => (
          <button
            key={s.id}
            type="button"
            onClick={() => onPick(i)}
            aria-pressed={s.id === current}
            className={cn(
              'flex flex-col items-center gap-1.5 rounded-[6px] border bg-white/60 p-1.5 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue sm:flex-row sm:gap-2.5 sm:p-2 sm:text-left',
              s.id === current ? 'border-ink/45' : 'border-ink/10 hover:border-ink/25',
            )}
          >
            <img src={s.url} alt="" className="size-10 shrink-0 rounded-[3px] bg-white object-cover mix-blend-multiply sm:size-12" />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{s.label}</span>
              <span className="hidden truncate text-xs text-muted-foreground sm:block">{s.note}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

type Agent = ReturnType<typeof useAgentAt>

/** The device: the screen talks (as in the app's Read step), and the lights land on the aluminium below it. */
function ReadDevice({ runKey, label, agentMs, ms, agent, reduced }: { runKey: string; label: string; agentMs?: number; ms: number; agent: Agent; reduced: boolean }) {
  const { steps, thought, tools, draft, thinking, spec } = agent
  const rounds = agent.rounds ?? []
  const drawingRound = thinking && tools.some((t) => (t.name === 'render_board' || t.name === 'build_circuit') && t.running) ? rounds.length + 1 : undefined
  const hasThought = Boolean(thought.text.trim())
  const heard = steps.length > 0 || tools.length > 0 || hasThought || Boolean(draft)
  const thinkingNow = thinking && hasThought && thought.endedAt === undefined
  const runningTool = tools.some((t) => t.running)
  // The same words as the app's screen: say what is happening, and only that.
  const status = !thinking
    ? spec
      ? 'Read your drawing'
      : 'Waiting for a photo'
    : !heard
      ? 'Sending the photo'
      : thinkingNow
        ? 'Thinking'
        : draft
          ? 'Writing the plan'
          : 'Reading your drawing'
  const waiting = thinking && heard && !thinkingNow && !runningTool && !draft ? 'Looking at the drawing' : undefined
  const hasLog = heard || Boolean(waiting)

  // The plan in the log: the draft while the agent writes it, then the finished plan, landing a row at a time.
  const plan: DraftSpec | undefined = thinking ? draft : spec
  const planRows = useMemo(() => (plan ? draftRows(plan) : []), [plan])
  const { shown, settled } = useReveal(planBeats(planRows), thinking, runKey)
  const summary = spec && !thinking && settled
  const shownMs = thinking || agentMs === undefined ? ms : agentMs

  const lightPlan = spec ?? overlayFromDraft(draft)
  const lights = lightPlan ? lightRows(lightPlan) : []

  return (
    <Device className="flex min-h-[600px] flex-col gap-3 md:min-h-0">
      <Screen className="flex min-h-0 flex-1 flex-col gap-3 p-5 md:p-7 md:pb-6">
        <div className="flex shrink-0 items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <Mascot size={30} mood={thinking ? 'reading' : spec ? 'done' : 'idle'} />
            <div className="min-w-0">
              <p className="text-[15px] leading-tight" aria-live="polite">
                {status}
              </p>
              <p className="mt-0.5 truncate text-xs text-screen-dim">A saved run of the {label.toLowerCase()}, replayed</p>
            </div>
          </div>
          <Readout value={(shownMs / 1000).toFixed(1)} unit="s" label="Reading time" size="md" className="shrink-0 items-end" />
        </div>

        <Console>
          {hasLog && <WorkLog steps={steps} tools={tools} thought={thought} live={thinking} speed={SPEED} waiting={waiting} />}
          {(rounds.length > 0 || drawingRound) && <DesignRounds rounds={rounds} drawing={drawingRound} />}
          {plan && <PlanForming plan={plan} shown={shown} live={thinking} />}
        </Console>

        {/* The answer, pinned to the foot of the screen; the log scrolls above it. */}
        {summary && (
          <div className="grid shrink-0 gap-4 border-t border-white/10 pt-5">
            <SummaryBlock spec={withoutMissingOptions(spec)} onScreen typing={!reduced} />
          </div>
        )}
      </Screen>

      {/* The lights, landing on the aluminium as the plan names them: one round key each, as in the app. */}
      <div className="flex min-h-[86px] flex-wrap items-end gap-x-5 gap-y-3 px-1.5 pt-1 pb-0.5">
        {lightPlan &&
          lights.map((r) => {
            const g = lightPlan.groups.find((x) => x.id === r.group)
            return (
              <span key={r.at} className="animate-in fade-in zoom-in-95 flex flex-col items-center gap-2 duration-300 motion-reduce:animate-none">
                <span className="key-alu grid size-12 place-items-center rounded-full">
                  <LedLens color={r.color} size={18} />
                </span>
                <span className="text-center">
                  <span className="block text-xs font-medium first-letter:uppercase">{r.label}</span>
                  {g && <Engraved className="block text-[9.5px]">{describeGroup(lightPlan, g)}</Engraved>}
                </span>
              </span>
            )
          })}
        {lights.length === 0 && <Engraved className="pb-1">The lights land here as Napkin finds them</Engraved>}
      </div>
    </Device>
  )
}

/**
 * The screen's scrolling column (as in the app): pinned to the newest line while the agent writes, unless you scroll
 * up to read. Older lines fade at the top edge.
 */
function Console({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  useEffect(() => {
    const box = boxRef.current
    const inner = innerRef.current
    if (!box || !inner) return
    const ro = new ResizeObserver(() => {
      if (pinned.current) box.scrollTop = box.scrollHeight
    })
    // Both: the log growing, and the box shrinking when the answer pins itself under it.
    ro.observe(inner)
    ro.observe(box)
    return () => ro.disconnect()
  }, [])
  return (
    <div
      ref={boxRef}
      onScroll={(e) => {
        const b = e.currentTarget
        pinned.current = b.scrollTop + b.clientHeight >= b.scrollHeight - 24
      }}
      className={cn(
        '-mx-1 min-h-0 flex-1 overflow-y-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        '[mask-image:linear-gradient(to_bottom,transparent,black_14px,black_calc(100%-6px),transparent)]',
      )}
    >
      <div ref={innerRef} className="flex min-h-full flex-col gap-5 pt-3.5 pb-1.5">
        {children}
      </div>
    </div>
  )
}
