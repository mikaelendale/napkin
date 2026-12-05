// Clocks for the Board step's live build: a frame clock, the build timeline (the builder's log, or a stand-in until
// its first row arrives), and the one-time count-up of the readouts when a board arrives.
import { useEffect, useState } from 'react'
import type { BuildEntry, BuildStage, NapkinState } from '@/hooks/use-napkin'
import type { FigStage } from './board-figure'

const reduceMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

export type Clock = { start: number; now: number }

/** While `active`: when it became active and the time now (performance.now()), refreshed about every `ms`. Resets to 0 after. */
export function useClock(active: boolean, ms = 100): Clock {
  const [clock, setClock] = useState<Clock>({ start: 0, now: 0 })
  useEffect(() => {
    if (!active) {
      const raf = requestAnimationFrame(() => setClock((c) => (c.start === 0 && c.now === 0 ? c : { start: 0, now: 0 })))
      return () => cancelAnimationFrame(raf)
    }
    const start = performance.now()
    const tick = () => setClock({ start, now: performance.now() })
    const raf = requestAnimationFrame(tick)
    const id = window.setInterval(tick, ms)
    return () => {
      cancelAnimationFrame(raf)
      window.clearInterval(id)
    }
  }, [active, ms])
  return clock
}

const FIG_STAGE: Record<BuildStage, FigStage> = { code: 'code', parts: 'parts', route: 'route', retry: 'route', check: 'check', done: 'done' }

/**
 * The build's rows and where the figure is. Uses the builder's own log (state.buildLog) when it has one; until the
 * first row arrives, a stand-in timeline with the same stages keeps the screen honest about what the builder does.
 */
export function useBuildTimeline(state: NapkinState, counts: { lines?: number; parts?: number; wires?: number }, clock: Clock) {
  const live = state.building || Boolean(state.restyling) || state.change?.phase === 'build'
  const startedAt = state.buildStartedAt ?? clock.start
  // A replayed log runs its clock faster than the wall clock (state.clockSpeed), so the seconds match the rows.
  // Once the build is over, the time it took (its last row).
  const elapsed = live
    ? clock.now > 0
      ? Math.max(0, clock.now - startedAt) * (state.clockSpeed ?? 1)
      : 0
    : (state.buildLog.at(-1)?.at ?? 0)

  let entries: BuildEntry[] = state.buildLog
  if (live && entries.length === 0) {
    const rows: BuildEntry[] = [
      { id: 'code', label: 'Writing the circuit', detail: counts.lines ? `${counts.lines} lines` : undefined, at: 0, done: false },
      { id: 'parts', label: counts.parts ? `Placing ${counts.parts} parts` : 'Placing the parts', at: 700, done: false },
      { id: 'route', label: counts.wires ? `Routing ${counts.wires} connections` : 'Routing the connections', at: 1500, done: false },
    ]
    entries = rows.filter((r) => r.at <= elapsed).map((r, i, all) => ({ ...r, done: i < all.length - 1 }))
  }
  const current = entries.findLast((e) => !e.done) ?? entries.at(-1)
  const stage: FigStage = current ? FIG_STAGE[current.id] : 'code'
  return { live, entries, current, stage, elapsed }
}

const ORDER: FigStage[] = ['code', 'parts', 'route', 'check', 'done']
/** The least time the figure stays on each stage, so the outline finishes before parts drop and parts before wires. */
const DWELL: Record<FigStage, number> = { code: 950, parts: 800, route: 900, check: 0, done: 0 }

/** The newest row that belongs to `stage` or an earlier one: what the figure is drawing when it runs behind the log. */
export function entryFor(entries: BuildEntry[], stage: FigStage): BuildEntry | undefined {
  return entries.findLast((e) => ORDER.indexOf(FIG_STAGE[e.id]) <= ORDER.indexOf(stage))
}

export type Paced = { stage: FigStage; running: boolean }

/**
 * The build figure's stage: it follows `target` one stage at a time, holding each long enough for its drawing to
 * finish, so a fast build (or a saved log played back in about a second) still reads outline, parts, wires.
 * `run` names one build (undefined when no figure is drawing); a new name starts over from the outline. `running`
 * stays true from then until the figure reaches its finished pose, after the build itself may be over.
 * Under reduced motion it is the target straight away and never runs.
 */
export function usePacedStage(target: FigStage, run: unknown): Paced {
  const [s, setS] = useState({ stage: target, since: 0, running: false, run: undefined as unknown })
  useEffect(() => {
    if (reduceMotion()) return
    const at = (ms: number, next: () => typeof s) => {
      const t = window.setTimeout(() => setS(next()), ms)
      return () => window.clearTimeout(t)
    }
    if (run !== undefined && run !== s.run) return at(0, () => ({ stage: 'code', since: performance.now(), running: true, run }))
    if (!s.running) return
    if (s.stage === 'done') return at(0, () => ({ ...s, running: false }))
    const i = ORDER.indexOf(s.stage)
    if (ORDER.indexOf(target) <= i) return
    return at(Math.max(0, s.since + DWELL[s.stage] - performance.now()), () => ({ ...s, stage: ORDER[i + 1], since: performance.now() }))
  }, [target, run, s])
  if (run !== undefined && run !== s.run && !reduceMotion()) return { stage: 'code', running: true }
  return s.running ? { stage: s.stage, running: true } : { stage: target, running: false }
}

/** 0 to 1 over ~400 ms each time `key` changes (and on mount). 1 straight away under reduced motion. */
export function useArrival(key: unknown): number {
  const [p, setP] = useState(() => (reduceMotion() ? 1 : 0))
  useEffect(() => {
    if (reduceMotion()) return
    const t0 = performance.now()
    let raf = requestAnimationFrame(function tick(t) {
      const x = Math.min(1, Math.max(0, (t - t0) / 420))
      setP(1 - Math.pow(1 - x, 3))
      if (x < 1) raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [key])
  return p
}
