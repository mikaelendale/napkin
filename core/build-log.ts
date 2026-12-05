// The live build log: turns tscircuit's own build events into a few plain rows ("Routing 6 connections · 67%").
// Pure, used in the browser (worker events) and in Node (CircuitRunner events, for the saved hero runs).
//
// Real events used (measured on the cat badge, 5 Dec): asyncEffect load-lib-footprint, get-supplier-part-numbers,
// board:pre-route-placement-checks, autorouting:start/progress/end, board:drc-checks, analyze-part-orientation and
// check-supplier-footprint-mismatch. board:renderPhaseStarted is not used: it fires ~1,400 times a build.

export type BuildStage = 'code' | 'parts' | 'route' | 'retry' | 'check' | 'done'

/** One row of the live build log. at = ms since the build started; done once the next stage begins or the build ends. */
export type BuildEntry = { id: BuildStage; label: string; at: number; detail?: string; done: boolean }

/** The circuit events the log listens to. Subscribe to exactly these (the worker sends each one across a thread). */
export const CIRCUIT_EVENTS = [
  'asyncEffect:start',
  'autorouting:start',
  'autorouting:progress',
  'autorouting:end',
  'autorouting:error',
] as const
export type CircuitEventName = (typeof CIRCUIT_EVENTS)[number]

const PART_TAG = /^\s*<(battery|switch|pushbutton|led|resistor|capacitor|diode|chip|transistor|inductor|crystal)\b/gm
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** What the builder is doing during an async effect, in plain words, and which row it belongs to. */
const EFFECTS: Record<string, { stage: 'parts' | 'check'; detail: string }> = {
  'load-lib-footprint': { stage: 'parts', detail: 'Fetching footprints' },
  'get-supplier-part-numbers': { stage: 'parts', detail: 'Finding the parts at JLCPCB' },
  'board:pre-route-placement-checks': { stage: 'parts', detail: 'Checking where the parts sit' },
  'board:drc-checks': { stage: 'check', detail: 'Design rules' },
  'analyze-part-orientation': { stage: 'check', detail: 'Part orientation' },
  'check-supplier-footprint-mismatch': { stage: 'check', detail: 'Supplier footprints' },
}

export class BuildLog {
  entries: BuildEntry[] = []
  private readonly t0: number
  private tries = 0
  private finished = false
  private routeStart = 0
  private routeProgress = -1
  /** Routing is running: checks that start meanwhile wait for it, so the rows stay in order. */
  private routing = false
  private pendingCheck?: string
  private readonly now: () => number
  private readonly onChange?: (entries: BuildEntry[]) => void

  constructor(now: () => number, onChange?: (entries: BuildEntry[]) => void) {
    this.now = now
    this.onChange = onChange
    this.t0 = now()
  }

  private at() {
    return Math.max(0, Math.round(this.now() - this.t0))
  }

  private commit(entries: BuildEntry[]) {
    this.entries = entries
    this.onChange?.(entries)
  }

  /** Start a new row; every earlier row is done. */
  private push(entry: Omit<BuildEntry, 'at' | 'done'> & { done?: boolean }) {
    this.commit([...this.entries.map((e) => (e.done ? e : { ...e, done: true })), { ...entry, at: this.at(), done: entry.done ?? false }])
  }

  private update(id: BuildStage, patch: Partial<BuildEntry>) {
    const i = this.entries.findLastIndex((e) => e.id === id)
    if (i < 0) return
    const cur = this.entries[i]
    if ((Object.keys(patch) as (keyof BuildEntry)[]).every((k) => cur[k] === patch[k])) return
    const next = [...this.entries]
    next[i] = { ...next[i], ...patch }
    this.commit(next)
  }

  private has(id: BuildStage) {
    return this.entries.some((e) => e.id === id)
  }

  /** The compiler handed over code for one try (a retry comes after the board was too tight). */
  startTry(code: string) {
    if (this.finished) return
    this.tries += 1
    this.routing = false
    this.pendingCheck = undefined
    const lines = `${code.split('\n').length} lines of tscircuit`
    const parts = (code.match(PART_TAG) ?? []).length
    if (this.tries === 1) {
      this.push({ id: 'code', label: 'Writing the circuit', detail: lines })
    } else {
      // Drop the last try's rows: the retry row says why, and the new try's rows follow it.
      this.commit(this.entries.filter((e) => e.id === 'code' || e.id === 'retry'))
      this.update('code', { detail: lines })
      this.push({ id: 'retry', label: 'Board too tight, trying 15% bigger', done: true })
    }
    this.push({ id: 'parts', label: `Placing ${plural(parts, 'part')}` })
  }

  /** A raw tscircuit event from the worker or CircuitRunner. */
  event(name: string, data: unknown) {
    if (this.finished || this.tries === 0) return
    const d = (data ?? {}) as Record<string, any>
    switch (name) {
      case 'asyncEffect:start': {
        const effect = EFFECTS[String(d.effectName)]
        if (!effect) return
        if (effect.stage === 'parts') {
          if (!this.has('route')) this.update('parts', { detail: effect.detail })
        } else if (this.routing) {
          this.pendingCheck = effect.detail
        } else if (!this.has('check')) {
          this.push({ id: 'check', label: 'Checking the board', detail: effect.detail })
        } else this.update('check', { detail: effect.detail })
        return
      }
      case 'autorouting:start': {
        const n = Number(d.connectionCount ?? d.simpleRouteJson?.connections?.length ?? 0)
        this.routeStart = this.at()
        this.routeProgress = -1
        this.routing = true
        this.update('parts', { detail: undefined })
        this.push({ id: 'route', label: n > 0 ? `Routing ${plural(n, 'connection')}` : 'Routing the traces', detail: '0%' })
        return
      }
      case 'autorouting:progress': {
        const p = Math.round(Math.max(0, Math.min(1, Number(d.progress) || 0)) * 100)
        if (p <= this.routeProgress) return
        this.routeProgress = p
        this.update('route', { detail: `${p}%` })
        return
      }
      case 'autorouting:end':
        this.update('route', { detail: `${((this.at() - this.routeStart) / 1000).toFixed(1)} s`, done: true })
        this.routeDone()
        return
      case 'autorouting:error':
        this.update('route', { detail: "Couldn't route every connection", done: true })
        this.routeDone()
        return
    }
  }

  private routeDone() {
    this.routing = false
    const detail = this.pendingCheck
    this.pendingCheck = undefined
    if (detail && !this.has('check')) this.push({ id: 'check', label: 'Checking the board', detail })
  }

  /** One try built: how many errors the board has. */
  endTry(errors: number) {
    if (this.finished) return
    const label = `Checking: ${plural(errors, 'error')}`
    if (this.has('check')) this.update('check', { label, detail: undefined, done: true })
    else this.push({ id: 'check', label, done: true })
  }

  /** The build is over. size in mm when the board built. */
  finish(size?: { widthMm: number; heightMm: number }) {
    if (this.finished) return
    this.push({
      id: 'done',
      label: size ? 'Board ready' : "The board didn't build",
      detail: size ? `${Math.round(size.widthMm)} × ${Math.round(size.heightMm)} mm` : undefined,
      done: true,
    })
    this.finished = true
  }
}
