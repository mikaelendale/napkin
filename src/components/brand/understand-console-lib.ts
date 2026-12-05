// Helpers for the Understand screen's live console (understand-console.tsx): row building, typing and pacing.
import { useEffect, useState } from 'react'
import type { DraftSpec } from '../../../core/designer.js'
import type { Group, IntentSpec, LedColor } from '../../../core/schema.js'
import type { Step, Thought, ToolEntry } from '@/hooks/use-napkin'
import { describeGroup } from '@/lib/edit-spec'

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

export type Kind = 'skill' | 'check' | 'step'
export type Row = { key: string; kind: Kind; label: string; at: number; ms?: number; running: boolean; ok?: boolean; detail?: string[] }

const kindOf = (name: string): Kind =>
  /check/i.test(name) ? 'check' : /skill|load|reading-doodles|edit-requests|design-review/i.test(name) ? 'skill' : 'step'

/**
 * Tools and steps in one list, by time. A step that only echoes a tool ("Loaded reading-doodles" next to the
 * reading-doodles skill, "check_design: ok" or "Checking the revised design" next to the check) is left out, so each
 * piece of work shows once.
 */
export function logRows(steps: Step[], tools: ToolEntry[]): Row[] {
  const echoes = (s: Step) =>
    tools.some(
      (t) =>
        // Near the row's start or its end: a round's label lands when its render (and the critic) finishes.
        (Math.abs(t.at - s.at) < 1500 || (t.ms !== undefined && Math.abs(t.at + t.ms - s.at) < 1500)) &&
        (t.summary === s.label ||
          s.label.toLowerCase().includes(t.name.toLowerCase()) ||
          // "Checking the revised design" beside the check that does it
          (kindOf(t.name) === 'check' && /^checking\b/i.test(s.label)) ||
          // "Round 2: Board 46 x 50 mm…" and "Accepted round 2" beside the render and accept rows that say the same
          ((t.name === 'render_board' || t.name === 'build_circuit') && /^round \d+:/i.test(s.label)) ||
          (t.name === 'accept_design' && /^accepted round \d+/i.test(s.label))),
    )
  const rows: Row[] = [
    ...tools.map((t) => ({ key: `t${t.id}`, kind: kindOf(t.name), label: t.summary, at: t.at, ms: t.ms, running: t.running, ok: t.ok, detail: t.detail })),
    ...steps.filter((s) => !echoes(s)).map((s, i) => ({ key: `s${i}`, kind: 'step' as const, label: s.label, at: s.at, running: false, ok: true })),
  ]
  return rows.sort((a, b) => a.at - b.at)
}

export type DraftRow = { id: string; label: string; color?: LedColor; how?: string; control?: string }

/** One row per landmark the draft has so far: its light (colour, how it lights) or the control it is. */
export function draftRows(draft: DraftSpec): DraftRow[] {
  const landmarks = (draft.landmarks ?? []).filter((l): l is typeof l & { id: string } => Boolean(l.id))
  const asSpec = { landmarks: landmarks.map((l) => ({ id: l.id, label: l.label ?? l.id })) } as unknown as IntentSpec
  const groups = (draft.groups ?? []).filter((g): g is Group => Boolean(g.id && g.trigger))
  return landmarks.map((l) => {
    const light = draft.lights?.find((x) => x.at === l.id)
    const group = light?.group ? groups.find((g) => g.id === light.group) : undefined
    const controls = groups.find((g) => g.control_at === l.id)
    return {
      id: l.id,
      label: l.label ?? l.id,
      color: light?.color,
      how: group ? describeGroup(asSpec, group) : undefined,
      control: controls ? (controls.trigger === 'toggle' ? 'the switch' : 'the button') : undefined,
    }
  })
}

const MS_PER_CHAR = 16 // about a character a frame

/**
 * How many characters of `text` to show: about one more each frame while `enabled`, once, then all of it for good (an
 * edit after that shows straight away). All of it at once with reduced motion.
 */
export function useTypewriter(text: string, wanted: boolean): number {
  const enabled = wanted && !prefersReducedMotion()
  const [typed, setTyped] = useState({ n: 0, finished: !enabled })
  useEffect(() => {
    if (!enabled || typed.finished) return
    let raf = 0
    const start = performance.now()
    const step = () => {
      // By elapsed time, not frame count, so a busy frame catches up instead of slowing the typing down.
      const n = Math.floor((performance.now() - start) / MS_PER_CHAR) + 1
      const finished = n >= text.length
      setTyped({ n, finished })
      if (!finished) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
    // Typing runs once; later text changes (edits) show in full.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled])
  return typed.finished || !enabled ? text.length : Math.min(typed.n, text.length)
}

/* ---------- Thought text, typed out ---------- */

export type ThoughtBlock = { title: boolean; parts: { text: string; bold: boolean }[]; length: number }

/** Gemini's thought summaries: paragraphs, with **bold** titles on their own line. Lengths count only what shows. */
export function parseThought(text: string): ThoughtBlock[] {
  return text
    .split(/\n+/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => {
      const title = /^\*\*(.+?)\*\*:?$/.exec(b)
      const parts = title
        ? [{ text: title[1], bold: true }]
        : b
            .split(/(\*\*[^*]+\*\*)/)
            .filter(Boolean)
            .map((p) => (p.startsWith('**') && p.endsWith('**') ? { text: p.slice(2, -2), bold: true } : { text: p, bold: false }))
      return { title: Boolean(title), parts, length: parts.reduce((n, p) => n + p.text.length, 0) }
    })
}

/** How fast thoughts type out, in characters a second (times the replay's speed). */
export const THOUGHT_CPS = 60
/** When a new piece arrives before the last one has finished typing, the rest of the last one runs out this fast. */
const CATCH_UP_MS = 220

/**
 * How many characters of a growing text to show, typing it out at `cps` by elapsed time. Each time the text grows
 * (a new piece arrives), the piece before runs out quickly and the new one types on from there. All of it at once when
 * not `live` (finished, folded, reopened) or with reduced motion.
 */
export function useStreamedLength(length: number, live: boolean, cps: number): number {
  const animate = live && !prefersReducedMotion()
  // from: where typing stood when this piece arrived; until: the end of the piece before (run out first).
  const [s, setS] = useState({ length, from: animate ? 0 : length, until: 0, n: animate ? 0 : length })
  let cur = s
  if (s.length !== length) {
    const shown = Math.min(s.n, length)
    cur = { length, from: shown, until: Math.min(s.length, length), n: shown }
    setS(cur)
  }
  const { from, until } = cur
  useEffect(() => {
    if (!animate) return
    const start = performance.now()
    const catchUp = from < until ? CATCH_UP_MS : 0
    let raf = 0
    const tick = () => {
      const t = performance.now() - start
      const at = t < catchUp ? from + ((until - from) * t) / catchUp : Math.max(from, until) + ((t - catchUp) * cps) / 1000
      const n = Math.min(length, Math.floor(at))
      setS((p) => (p.length === length && p.n !== n ? { ...p, n } : p))
      if (n < length) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [animate, length, from, until, cps])
  return animate ? Math.min(cur.n, length) : length
}

/* ---------- The plan, row by row ---------- */

export type Beat = { key: string; kind: 'row' | 'detail' | 'end' }
const END: Beat = { key: '$end', kind: 'end' }

/** The plan lands in two passes: each landmark's row, then each light's colour and what lights it. */
export function planBeats(rows: DraftRow[]): Beat[] {
  return [
    ...rows.map((r) => ({ key: `r:${r.id}`, kind: 'row' as const })),
    ...rows.filter((r) => r.color || r.how || r.control).map((r) => ({ key: `d:${r.id}`, kind: 'detail' as const })),
  ]
}

const BEAT_MS = 120
const GAP_MS = 260 // a breath between the rows and their colours

/**
 * Which beats show. Beats that arrive while the agent works come in one at a time, BEAT_MS apart (a longer gap where
 * rows give way to colours), in the given order, so a later draft carries on where the list stopped. Beats first seen
 * when it isn't working (a finished plan, an edit) show at once. `run` changes for each new run, which starts over.
 */
export function useReveal(plan: Beat[], live: boolean, run: unknown): { shown: ReadonlySet<string>; settled: boolean } {
  const animate = live && !prefersReducedMotion()
  // A last, silent beat: a breath after the plan has landed before what comes next (the summary).
  const beats: Beat[] = plan.length > 0 ? [...plan, END] : plan
  const [s, setS] = useState(() => ({ run, queued: [] as string[], shown: [] as string[], last: undefined as Beat['kind'] | undefined }))
  let cur = s.run === run ? s : { run, queued: [], shown: [], last: undefined }
  const fresh = beats.filter((b) => !cur.queued.includes(b.key) && !cur.shown.includes(b.key)).map((b) => b.key)
  if (fresh.length > 0) cur = animate ? { ...cur, queued: [...cur.queued, ...fresh] } : { ...cur, shown: [...cur.shown, ...fresh] }
  if (cur !== s) setS(cur)

  const next = beats.find((b) => !cur.shown.includes(b.key))
  const nextKey = next?.key
  const delay = !next || cur.last === undefined ? 0 : next.kind === cur.last ? BEAT_MS : GAP_MS
  useEffect(() => {
    if (!nextKey) return
    const kind: Beat['kind'] = nextKey === END.key ? 'end' : nextKey.startsWith('r:') ? 'row' : 'detail'
    const timer = window.setTimeout(() => setS((p) => (p.shown.includes(nextKey) ? p : { ...p, shown: [...p.shown, nextKey], last: kind })), delay)
    return () => window.clearTimeout(timer)
  }, [nextKey, delay])

  return { shown: new Set(cur.shown), settled: !next }
}

/* ---------- Thinking, pass by pass ---------- */

/** One pass of thinking: where its text starts in the thought, and when it began and ended (run ms). */
export type ThoughtSeg = { from: number; at?: number; end?: number }

/**
 * The thinking as separate passes. The page state keeps one thought that a later pass reopens (after a failed check,
 * say); on screen each pass is its own row at the time it began, so new thinking shows where the log is, not up
 * where the first pass was. A reopening pass is timed by the agent's clock as it arrives:
 * (now - startedAt) x speed. Opened on a finished run, the whole thought is one pass.
 */
export function useThoughtSegments(thought: Thought | undefined, startedAt: number | undefined, speed: number): ThoughtSeg[] {
  const text = thought?.text ?? ''
  const open = Boolean(text.trim()) && thought?.endedAt === undefined
  const [s, setS] = useState({ segs: [] as ThoughtSeg[], len: 0, open: false })
  let cur = text.length < s.len ? { segs: [], len: 0, open: false } : s
  if (text.trim() && cur.segs.length === 0) {
    cur = { segs: [{ from: 0, at: thought?.startedAt ?? 0, end: open ? undefined : thought?.endedAt }], len: text.length, open }
  } else if (text.length !== cur.len || open !== cur.open) {
    let segs = cur.segs
    if (open && !cur.open && text.length > cur.len) segs = [...segs, { from: cur.len }]
    if (!open && cur.open) segs = segs.map((g, i) => (i === segs.length - 1 ? { ...g, end: thought?.endedAt } : g))
    cur = { segs, len: text.length, open }
  }
  if (cur !== s) setS(cur)

  const pending = cur.segs.findIndex((g) => g.at === undefined)
  const fallback = pending > 0 ? (cur.segs[pending - 1].end ?? 0) : 0
  useEffect(() => {
    if (pending < 0) return
    const frame = requestAnimationFrame(() => {
      const at = startedAt !== undefined ? Math.max(0, performance.now() - startedAt) * speed : fallback
      setS((p) => ({ ...p, segs: p.segs.map((g, i) => (i === pending && g.at === undefined ? { ...g, at } : g)) }))
    })
    return () => cancelAnimationFrame(frame)
  }, [pending, startedAt, speed, fallback])
  return cur.segs
}
