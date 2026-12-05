// The run as a conversation: the photo is the first ask and Napkin's read is its reply; each "Change it" request is
// another ask, answered by the agent's thinking, its work log and what changed on the board. Saved with the session,
// so a reload brings the whole thread back. Pure (type-only '@/' imports), so the tests can load it in Node.
import type { IntentSpec, LedColor } from '../../core/schema.js'
import { placesPhrase } from '../../core/summary.js'
import type { LiveSlice, Step, Thought, TimedEvent, ToolEntry } from './live-events.js'

/** What went wrong, in plain words: the same shape as errors.ts's Friendly (kept local so Node can load this file). */
type Friendly = { message: string; action: string; detail?: string }

export type ChatAsk = { kind: 'photo' } | { kind: 'change'; text: string }

export type ChatReply = {
  /** running while the agent reads (and, for a change, while the board rebuilds). */
  status: 'running' | 'done' | 'failed'
  /** What the agent showed while it worked, kept once the turn settles (the running turn reads the live state). */
  thought: Thought
  tools: ToolEntry[]
  steps: Step[]
  agentMs?: number
  buildMs?: number
  /** The plan after this turn, for its one-line summary and its LED colours. */
  spec?: IntentSpec
  /** A change's effect on the lights, in plain words ("The eyes: red to green"). */
  changes?: string[]
  error?: Friendly
  /** The first read's events with their times (compacted), so a rebuilt board can still be saved as a replayable run. */
  events?: TimedEvent[]
}

export type ChatTurn = { id: string; at: number; ask: ChatAsk; reply: ChatReply }

let seq = 0
const turnId = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`

/** A new ask, its reply running. `at` is the wall-clock time (epoch ms). */
export function askTurn(ask: ChatAsk, at = Date.now()): ChatTurn {
  return { id: turnId(), at, ask, reply: { status: 'running', thought: { text: '' }, tools: [], steps: [] } }
}

/**
 * Settle the running turn (the last one): keep what the agent showed (`live`) and how it ended. A thread whose last
 * turn isn't running comes back unchanged.
 */
export function settleTurn(chat: ChatTurn[], live: LiveSlice, end: Omit<Partial<ChatReply>, 'status'> & { status: 'done' | 'failed' }): ChatTurn[] {
  const last = chat.at(-1)
  if (!last || last.reply.status !== 'running') return chat
  const reply: ChatReply = {
    ...last.reply,
    thought: live.thought,
    tools: live.tools.map((t) => (t.running ? { ...t, running: false } : t)),
    steps: live.steps,
    ...end,
  }
  return [...chat.slice(0, -1), { ...last, reply }]
}

/** A thread saved while a turn was running (the page closed): that turn stopped. */
export function stopRunning(chat: ChatTurn[], message: string): ChatTurn[] {
  return chat.map((t) =>
    t.reply.status === 'running' ? { ...t, reply: { ...t.reply, status: 'failed', error: { message, action: 'Try again' } } } : t,
  )
}

const label = (spec: IntentSpec, at: string) => spec.landmarks.find((l) => l.id === at)?.label?.trim() || at

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * What a change did to the lights, one plain line each: colour changes (grouped by from and to), lights added and
 * removed, and how they switch on. Empty when the lights are the same.
 */
export function describeChange(before: IntentSpec, after: IntentSpec): string[] {
  const out: string[] = []
  const was = new Map(before.lights.map((l) => [l.at, l]))
  const now = new Map(after.lights.map((l) => [l.at, l]))

  const recoloured = new Map<string, string[]>() // "red>green" -> labels
  for (const [at, light] of now) {
    const old = was.get(at)
    if (old && old.color !== light.color) {
      const key = `${old.color}>${light.color}`
      recoloured.set(key, [...(recoloured.get(key) ?? []), label(after, at)])
    }
  }
  for (const [key, labels] of recoloured) {
    const [from, to] = key.split('>')
    out.push(`${cap(placesPhrase(labels))}: ${from} to ${to}`)
  }

  const added = [...now.values()].filter((l) => !was.has(l.at))
  const byColor = new Map<LedColor, string[]>()
  for (const l of added) byColor.set(l.color, [...(byColor.get(l.color) ?? []), label(after, l.at)])
  for (const [color, labels] of byColor) {
    const n = labels.length === 1 ? (/^[aeiou]/.test(color) ? 'an' : 'a') : String(labels.length)
    out.push(`Added ${n} ${color} light${labels.length === 1 ? '' : 's'} on ${placesPhrase(labels)}`)
  }

  const removed = [...was.values()].filter((l) => !now.has(l.at)).map((l) => label(before, l.at))
  if (removed.length) out.push(`Removed the light${removed.length === 1 ? '' : 's'} on ${placesPhrase(removed)}`)

  const triggers = (s: IntentSpec) =>
    s.groups
      .map((g) => `${g.trigger}:${g.control_at ?? ''}`)
      .sort()
      .join('|')
  const regrouped = [...now].some(([at, l]) => was.has(at) && was.get(at)!.group !== l.group)
  if (triggers(before) !== triggers(after) || regrouped) out.push('Changed how the lights switch on')

  return out
}

/** The newest change that finished, for the header timer ("Changed in N s"). */
export function lastFinishedChange(chat: ChatTurn[]): { text: string; ms: number } | undefined {
  const last = chat.at(-1)
  if (!last || last.ask.kind !== 'change' || last.reply.status !== 'done') return undefined
  return { text: last.ask.text, ms: (last.reply.agentMs ?? 0) + (last.reply.buildMs ?? 0) }
}
