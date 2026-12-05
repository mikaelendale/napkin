// The conversation on the device screen: your drawing and each "Change it" you asked for, and under each one what
// Napkin did (its thinking, folded to "Thought for 4.2 s", and its work log) and what came of it. The newest turn
// streams live while it runs. Saved with the session, so it is all still here after a reload.
// Scrolls inside its own box and stays pinned to the newest line unless you scroll up to read.
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'
import { summarize } from '../../../core/summary.js'
import { LedLens } from '@/components/brand/materials'
import { WorkLog } from '@/components/brand/understand-console'
import type { NapkinState } from '@/hooks/use-napkin'
import type { ChatTurn } from '@/lib/chat'
import { cn } from '@/lib/utils'

type Props = {
  /** The page state: its chat, and for the running turn the live thought, work log and change phase. */
  state: Pick<NapkinState, 'chat' | 'photo' | 'thought' | 'tools' | 'steps' | 'change' | 'clockSpeed'>
  className?: string
}

const secs = (ms: number) => (ms / 1000).toFixed(1)
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** A change's own first step only repeats what you typed: the ask above already says it. */
const ownSteps = (turn: ChatTurn, steps: NapkinState['steps']) =>
  turn.ask.kind === 'change' ? steps.filter((s) => !s.label.startsWith('Change: ')) : steps

export function ChatThread({ state, className }: Props) {
  const { chat } = state
  const boxRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLOListElement>(null)
  const pinned = useRef(true)
  const lastTop = useRef(0)
  const has = chat.length > 0

  // Pinned to the bottom: whenever the thread grows (a new row, a thought typing out, a fold opening), follow it,
  // unless you have scrolled up to read.
  useLayoutEffect(() => {
    const box = boxRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [has])
  useEffect(() => {
    const box = boxRef.current
    const inner = innerRef.current
    if (!box || !inner) return
    const follow = () => {
      if (pinned.current) box.scrollTop = box.scrollHeight
    }
    const ro = new ResizeObserver(follow)
    ro.observe(inner)
    return () => ro.disconnect()
  }, [has])

  if (!has) return null

  return (
    <div
      ref={boxRef}
      onScroll={(e) => {
        // Only you scrolling up lets go of the bottom (growth between a follow and its scroll event must not);
        // scrolling back down to the end pins it again.
        const b = e.currentTarget
        if (b.scrollTop < lastTop.current - 2) pinned.current = false
        if (b.scrollHeight - b.scrollTop - b.clientHeight < 28) pinned.current = true
        lastTop.current = b.scrollTop
        b.dataset.scrolled = String(b.scrollTop > 0)
      }}
      className={cn(
        'min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        'data-[scrolled=true]:[mask-image:linear-gradient(to_bottom,transparent,black_14px)]',
        className,
      )}
    >
      <ol ref={innerRef} className="grid gap-6 pb-1" aria-label="Your conversation with Napkin">
        {chat.map((turn, i) => (
          <Turn key={turn.id} turn={turn} state={state} newest={i === chat.length - 1} />
        ))}
      </ol>
    </div>
  )
}

function Turn({ turn, state, newest }: { turn: ChatTurn; state: Props['state']; newest: boolean }) {
  const running = turn.reply.status === 'running'
  // The running turn reads the live state; a settled one, what it kept.
  const work = running ? { thought: state.thought, tools: state.tools, steps: state.steps } : turn.reply
  const phase = state.change?.phase
  // A quiet "still working" row while nothing else in the log is moving (no tool running, no thought typing).
  const busy = work.tools.some((t) => t.running) || (Boolean(work.thought.text) && work.thought.endedAt === undefined)
  const waiting =
    running && (!busy || phase === 'build')
      ? turn.ask.kind === 'photo'
        ? 'Reading your drawing'
        : phase === 'build'
          ? 'Rebuilding the board'
          : 'Reading your change'
      : undefined

  return (
    <li className={cn('grid gap-3', newest && 'animate-in fade-in slide-in-from-bottom-1 duration-300 ease-out motion-reduce:animate-none')}>
      <Ask turn={turn} photoSrc={state.photo?.src} />
      <div className="grid gap-3">
        <WorkLog
          steps={ownSteps(turn, work.steps)}
          tools={work.tools}
          thought={work.thought}
          waiting={waiting}
          live={running}
          speed={running ? (state.clockSpeed ?? 1) : 1}
        />
        {!running && <Outcome turn={turn} />}
      </div>
    </li>
  )
}

/** What you asked: your drawing (a small print of it) or the change, in your words. Right-aligned, like a message sent. */
function Ask({ turn, photoSrc }: { turn: ChatTurn; photoSrc?: string }) {
  return (
    <div className="flex items-end justify-end gap-2.5">
      <time dateTime={new Date(turn.at).toISOString()} className="engraved pb-2 text-screen-dim/60 tabular-nums">
        {clock(turn.at)}
      </time>
      {turn.ask.kind === 'photo' ? (
        <div className="flex max-w-[80%] items-center gap-2.5 rounded-[10px] bg-white/[0.07] py-1.5 pr-3.5 pl-1.5 text-sm text-screen-fg">
          {photoSrc && <img src={photoSrc} alt="" className="size-9 rounded-[6px] bg-sheet object-cover" />}
          Your drawing
        </div>
      ) : (
        <p className="max-w-[80%] rounded-[10px] bg-white/[0.07] px-3.5 py-2 text-sm leading-snug break-words text-screen-fg">{turn.ask.text}</p>
      )}
    </div>
  )
}

/** How the turn ended: the plan in a sentence, what a change did to the lights, or what went wrong. */
function Outcome({ turn }: { turn: ChatTurn }) {
  const { reply } = turn
  if (reply.status === 'failed') {
    return (
      <p className="flex items-start gap-2.5 text-sm leading-snug text-screen-fg">
        <X className="mt-0.5 size-4 shrink-0 text-screen-dim" strokeWidth={2.25} aria-label="Failed" />
        <span className="min-w-0">
          {reply.error?.message ?? "This one didn't finish."}
          {turn.ask.kind === 'change' && <span className="text-screen-dim"> The board is as it was.</span>}
        </span>
      </p>
    )
  }
  const spec = reply.spec
  const lights = spec?.lights ?? []
  const lines = turn.ask.kind === 'change' ? (reply.changes?.length ? reply.changes : ['Nothing on the lights changed.']) : spec ? [summarize(spec).headline] : []
  const timing =
    turn.ask.kind === 'change'
      ? `Changed in ${secs((reply.agentMs ?? 0) + (reply.buildMs ?? 0))} s`
      : reply.agentMs !== undefined
        ? `Read in ${secs(reply.agentMs)} s`
        : undefined
  return (
    <div className="grid gap-1.5">
      <div className="flex items-start gap-2.5 text-sm leading-snug font-medium text-screen-fg">
        {lights.length > 0 && (
          <span className="mt-[3px] flex shrink-0 gap-1">
            {lights.map((l, i) => (
              <LedLens key={i} color={l.color} size={11} />
            ))}
          </span>
        )}
        <span className="grid min-w-0 gap-0.5">
          {lines.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </span>
      </div>
      {timing && (
        <p className="flex items-center gap-1.5 font-mono text-[11.5px] text-screen-dim">
          <Check className="size-3" /> {timing}
        </p>
      )}
    </div>
  )
}
