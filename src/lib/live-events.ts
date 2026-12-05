// The agent's live output as page state: one reducer for live runs, "Change it" runs and replays of saved runs,
// so a replay looks exactly like the run it recorded. Pure (no '@/' imports), so the tests can run it in Node.
import type { DesignEvent, DraftSpec } from '../../core/designer.js'
import { cleanDraft } from '../../core/live.js'

export type Step = { label: string; at: number } // at = ms since the agent started

/** The agent's thinking so far. Times are ms since the agent started; endedAt is set once it starts answering. */
export type Thought = { text: string; startedAt?: number; endedAt?: number }

/** One row of the work log: a tool call or skill load. running until its 'end' event arrives. */
export type ToolEntry = { id: string; name: string; summary: string; at: number; ms?: number; running: boolean; ok?: boolean; detail?: string[] }

/** One recorded event of a run: at = ms since the agent started. Saved with a run so a replay can play it back. */
export type TimedEvent = { at: number; e: DesignEvent }

/** One design round's picture (a 'preview' event): the board the agent drew and looked at. at = ms since the agent started. */
export type DesignRound = { round: number; image: string; note?: string; at: number }

/** The part of the page state the agent's events drive. rounds: the design rounds so far, oldest first. */
export type LiveSlice = { steps: Step[]; thought: Thought; tools: ToolEntry[]; draft?: DraftSpec; rounds?: DesignRound[] }

export const EMPTY_LIVE: LiveSlice = { steps: [], thought: { text: '' }, tools: [], draft: undefined }

/** The model stopped thinking (it called a tool or started writing the plan). */
function closeThought(t: Thought, at: number): Thought {
  return t.text && t.endedAt === undefined ? { ...t, endedAt: at } : t
}

/**
 * Apply one design event. step, thought, tool and draft are handled here; 'done' only clears the draft and settles
 * the log (the caller stores the spec), 'error' changes nothing (the caller decides what failed means).
 */
export function applyDesignEvent<S extends LiveSlice>(s: S, e: DesignEvent, at: number): S {
  switch (e.type) {
    case 'step':
      return { ...s, steps: [...s.steps, { label: e.label, at }] }
    case 'thought': {
      if (!e.text) return s
      const t = s.thought
      // A new thought after a tool call reopens the thinking: the timer runs on from where it started.
      return { ...s, thought: { text: t.text + e.text, startedAt: t.startedAt ?? at, endedAt: undefined } }
    }
    case 'tool': {
      const i = s.tools.findIndex((t) => t.id === e.id)
      const prev = i >= 0 ? s.tools[i] : undefined
      const row: ToolEntry =
        e.phase === 'start'
          ? { id: e.id, name: e.name, summary: e.summary, at: prev?.at ?? at, running: true }
          : {
              id: e.id,
              name: e.name,
              summary: e.summary,
              at: prev?.at ?? at,
              // A row that arrives already finished (the critic's verdict, a review) has no duration to show.
              ...(prev ? { ms: Math.max(0, at - prev.at) } : {}),
              running: false,
              ...(e.ok === undefined ? {} : { ok: e.ok }),
              ...(e.detail?.length ? { detail: e.detail } : {}),
            }
      const tools = i >= 0 ? s.tools.map((t, j) => (j === i ? row : t)) : [...s.tools, row]
      return { ...s, tools, thought: closeThought(s.thought, at) }
    }
    case 'draft': {
      const draft = cleanDraft(e.spec)
      return draft ? { ...s, draft, thought: closeThought(s.thought, at) } : s
    }
    case 'preview': {
      if (!e.image) return s
      // Round 1 starts a new design's rounds (a later run, or a change that redraws); a repeated round replaces its picture.
      const before = e.round <= 1 ? [] : (s.rounds ?? []).filter((r) => r.round !== e.round)
      const round: DesignRound = { round: e.round, image: e.image, ...(e.note ? { note: e.note } : {}), at }
      return { ...s, rounds: [...before, round].sort((a, b) => a.round - b.round) }
    }
    case 'done':
      return {
        ...s,
        draft: undefined,
        thought: closeThought(s.thought, at),
        tools: s.tools.map((t) => (t.running ? { ...t, running: false, ms: Math.max(0, at - t.at) } : t)),
      }
    case 'error':
      return s
  }
}

/** A whole recorded run at once (tests, and a replay that is skipped to its end). */
export const applyAll = <S extends LiveSlice>(s: S, events: TimedEvent[]): S => events.reduce((acc, { at, e }) => applyDesignEvent(acc, e, at), s)

/**
 * A run to save: drafts arrive up to 10 a second, a saved run keeps about one every `everyMs`, and always the last
 * draft before anything else happens, so the replay still shows each landmark and light landing.
 */
export function compactEvents(events: TimedEvent[], everyMs = 250): TimedEvent[] {
  const out: TimedEvent[] = []
  let lastDraftAt = -Infinity
  events.forEach((ev, i) => {
    if (ev.e.type === 'draft') {
      const moreDrafts = events[i + 1]?.e.type === 'draft'
      if (moreDrafts && ev.at - lastDraftAt < everyMs) return
      lastDraftAt = ev.at
    }
    out.push(ev)
  })
  return out
}
