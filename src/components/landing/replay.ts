// The landing replays the hero samples' saved runs (samples/hero/*.run.json) through the app's own reducer
// (lib/live-events), so the screen shows exactly what the app showed when the run was recorded: the thinking, the
// work log, the plan forming, the answer. Nothing here is scripted by hand.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DraftSpec } from '../../../core/designer.js'
import type { IntentSpec } from '../../../core/schema.js'
import type { Board, BuildEntry, Step, TimedEvent } from '@/hooks/use-napkin'
import { applyDesignEvent, EMPTY_LIVE, type LiveSlice } from '@/lib/live-events'
import { SAMPLES } from '@/lib/samples'

export type HeroRun = { id: string; steps: Step[]; spec: IntentSpec; agentMs: number; events?: TimedEvent[]; board: Board }

const cache = new Map<string, Promise<HeroRun | null>>()

/** A hero sample's saved run, fetched once. */
export function loadRun(id: string): Promise<HeroRun | null> {
  const url = SAMPLES.find((s) => s.id === id)?.runUrl
  if (!url) return Promise.resolve(null)
  let p = cache.get(id)
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<HeroRun>) : null))
      .catch(() => null)
    cache.set(id, p)
  }
  return p
}

export function useRun(id: string): HeroRun | null {
  const [run, setRun] = useState<{ id: string; run: HeroRun | null }>()
  useEffect(() => {
    let live = true
    void loadRun(id).then((r) => live && setRun({ id, run: r }))
    return () => {
      live = false
    }
  }, [id])
  return run?.id === id ? run.run : null
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mq) return
    const on = () => setReduced(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return reduced
}

/** True while the element is on screen (or once it has been, with once). */
export function useInView<T extends Element>(threshold = 0.25, once = false) {
  const ref = useRef<T>(null)
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true)
          if (once) io.disconnect()
        } else if (!once) setInView(false)
      },
      { threshold },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [threshold, once])
  return [ref, inView] as const
}

/**
 * Recorded time, in ms of the run, ticking every 100 ms (the app's own clock rate) while `active`. `restart` starts it
 * over from zero. Pausing (off screen) keeps the time. Reduced motion: the end, straight away.
 */
export function useRunClock(active: boolean, restart: unknown, speed: number, end: number): number {
  const reduced = useReducedMotion()
  const [ms, setMs] = useState(0)
  const at = useRef(0)
  const [lastRestart, setLastRestart] = useState(restart)
  const restarting = lastRestart !== restart
  if (restarting) {
    setLastRestart(restart)
    setMs(0)
  }
  useEffect(() => {
    at.current = 0
  }, [restart])
  useEffect(() => {
    if (reduced || !active) return
    let last = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      at.current = Math.min(end, at.current + Math.min(250, now - last) * speed)
      last = now
      setMs(at.current)
    }, 100)
    return () => window.clearInterval(id)
  }, [active, reduced, speed, end, restart])
  return reduced ? end : restarting ? 0 : ms
}

/** The agent's side of a run at recorded time `ms`: the live slice, whether it is still reading, and the answer. */
export function useAgentAt(run: HeroRun | null, ms: number) {
  const events = run?.events ?? []
  const n = events.filter((e) => e.at <= ms).length
  const stepsOnly = !run?.events?.length
  const live: LiveSlice = useMemo(() => {
    if (!run) return EMPTY_LIVE
    // Runs saved before events were recorded play their steps only.
    if (stepsOnly) return { ...EMPTY_LIVE, steps: run.steps.filter((s) => s.at <= ms) }
    return events.slice(0, n).reduce<LiveSlice>((s, { at, e }) => (e.type === 'error' ? s : applyDesignEvent(s, e, at)), EMPTY_LIVE)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, n, stepsOnly && Math.floor(ms / 100)])
  const thinking = Boolean(run) && ms < (run?.agentMs ?? 0)
  const spec = run && !thinking ? run.spec : undefined
  return { ...live, thinking, spec }
}

/** The builder's side at build time `ms`: its log rows so far (the newest one still running), and the figure stage. */
export function buildAt(board: Board | undefined, ms: number): { entries: BuildEntry[]; done: boolean } {
  const log = board?.log ?? []
  const shown = log.filter((e) => e.at <= ms)
  const done = shown.some((e) => e.id === 'done')
  return { entries: shown.map((e, i) => (i === shown.length - 1 && !done ? { ...e, done: false } : { ...e, done: true })), done }
}

/**
 * The finished part of a draft plan, shaped like a spec for the photo overlay, so each box appears on the drawing as
 * the model writes it (the same rule as the app's own overlay).
 */
export function overlayFromDraft(draft?: DraftSpec): IntentSpec | undefined {
  if (!draft) return undefined
  const full = (b?: number[]) => Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === 'number')
  const landmarks = (draft.landmarks ?? []).filter((l) => l.id && l.label && full(l.box_2d)) as IntentSpec['landmarks']
  if (landmarks.length === 0) return undefined
  const ids = new Set(landmarks.map((l) => l.id))
  return {
    theme: draft.theme ?? '',
    shape: full(draft.shape?.box_2d) && draft.shape?.kind ? (draft.shape as IntentSpec['shape']) : { kind: 'rounded_rect', box_2d: [0, 0, 0, 0] },
    landmarks,
    groups: (draft.groups ?? []).filter((g) => g.id && g.trigger) as IntentSpec['groups'],
    lights: (draft.lights ?? []).filter((l) => l.at && l.color && l.group && ids.has(l.at)) as IntentSpec['lights'],
    notes: [],
    unsupported: [],
    ...(draft.power_at && ids.has(draft.power_at) ? { power_at: draft.power_at } : {}),
  }
}

/** A note without "Pick USB-C power…": that option isn't in the app yet, so the landing leaves it out. */
export const trimNote = (s: string) =>
  s
    .split(/(?<=\.)\s+/)
    .filter((x) => !/^Pick USB-C/i.test(x))
    .join(' ')

/** The agent's notes, trimmed as above. */
export function withoutMissingOptions(spec: IntentSpec): IntentSpec {
  return { ...spec, notes: spec.notes.map(trimNote).filter(Boolean) }
}
