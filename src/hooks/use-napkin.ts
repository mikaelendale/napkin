// The page's flow: Draw -> Understand -> Board. One photo at a time; a new photo cancels the old run.
// Also: confirm-step edits (no AI), "Change it" (typed or spoken edits through the agent, then an automatic rebuild),
// saved runs ("Replay last good run"), and saved-run fallback for samples.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { buildWithRetry } from '../../core/compile.js'
import type { IntentSpec } from '../../core/schema.js'
import { preloadBoardViews } from '@/board/BoardView'
import { buildBoard, isSuperseded, warmUpBuilder, type BuildResult as BoardBuild } from '@/board/build'
import { streamDesign } from '@/lib/design-client'
import { sameSpec } from '@/lib/edit-spec'
import { friendlyError, type Friendly } from '@/lib/errors'
import { revivePhoto, type Photo } from '@/lib/photo'
import { loadLastGoodRun, saveLastGoodRun } from '@/lib/runs-db'
import { loadHeroRun, type SavedRun } from '@/lib/saved-run'
import type { Sample } from '@/lib/samples'

export type Stage = 'draw' | 'understand' | 'board'

export type Step = { label: string; at: number } // at = ms since the agent started

export type Board = {
  circuitJson: unknown[]
  errors: string[]
  stats: { leds: number; groups: number; currentMa: number; widthMm: number; heightMm: number }
  tries: number
  scale: number
  ms: number
  code?: string
}

export type Source = { kind: 'upload' } | { kind: 'sample'; sample: Sample } | { kind: 'replay' }

export type NapkinState = {
  stage: Stage
  photo?: Photo
  source?: Source
  steps: Step[]
  thinking: boolean
  spec?: IntentSpec
  agentMs?: number
  agentError?: Friendly
  building: boolean
  board?: Board
  buildError?: Friendly
  /** Shown quietly when what's on screen is a saved run, not a live one. */
  note?: string
  /** A saved board for this run's plan: Build it shows it straight away while the plan is unchanged. */
  savedBoard?: { spec: IntentSpec; board: Board }
  /** A last good run is saved in this browser. */
  lastGood: boolean
  /** A "Change it" request in flight: the agent is reading it, then the board rebuilds. The old board stays on screen. */
  change?: { text: string; phase: 'agent' | 'build' }
  /** The last change that finished: the header timer shows its own time ("Changed in N s"). */
  lastChange?: { text: string; ms: number }
  /** A change that failed; the old board stays in place. */
  changeError?: Friendly & { text: string }
}

const initial: NapkinState = { stage: 'draw', steps: [], thinking: false, building: false, lastGood: false }

/** Over this, the agent is treated as failed (the plan's limit is 30 s; real runs take 8 to 22 s). */
const AGENT_TIMEOUT_MS = 45_000
const REPLAY_SPEED = 1.5
const FALLBACK_SPEED = 2.5

/** Compile the plan and build it in the browser worker, scaling up if the board is too tight. */
async function buildSpec(spec: IntentSpec, photo: Photo): Promise<Board> {
  const t0 = performance.now()
  let lastThrown: string[] = []
  const result = await buildWithRetry(
    spec,
    async (code) => {
      const r: BoardBuild = await buildBoard(code)
      lastThrown = r.circuitJson.length === 0 ? r.errors : []
      return r
    },
    3,
    { imageAspect: photo.width / photo.height },
  )
  const errors = [...new Set([...lastThrown, ...result.errors.map((e) => e.message)])]
  return {
    circuitJson: result.circuitJson,
    errors,
    stats: result.stats,
    tries: result.tries,
    scale: result.scale,
    ms: Math.round(performance.now() - t0),
    code: result.code,
  }
}

const isGood = (board: Board) => board.errors.length === 0 && board.circuitJson.length > 0

/** Save a run with a clean board as "last good run" (IndexedDB). Resolves true if it was saved. */
async function saveGood(photo: Photo, steps: Step[], spec: IntentSpec, agentMs: number, board: Board): Promise<boolean> {
  if (!isGood(board)) return false
  const { id: _photoId, ...savedPhoto } = photo
  const run: SavedRun = { version: 1, savedAt: new Date().toISOString(), photo: savedPhoto, steps, spec, agentMs, board }
  return saveLastGoodRun(run)
    .then(() => true)
    .catch(() => false) // private mode or storage full: replay just stays unavailable
}

export function useNapkin() {
  const [state, setState] = useState<NapkinState>(initial)
  const abortRef = useRef<AbortController | null>(null)
  const timersRef = useRef<number[]>([])
  const runRef = useRef(0)
  // Callbacks read the latest state here, so they don't re-create on every streamed step.
  const stateRef = useRef(state)
  useLayoutEffect(() => {
    stateRef.current = state
  })

  const patch = useCallback((p: Partial<NapkinState>) => setState((s) => ({ ...s, ...p })), [])

  useEffect(() => {
    void loadLastGoodRun().then((run) => run && patch({ lastGood: true }))
  }, [patch])

  /** Stop whatever is running (stream, replay timers) and start a new run id. */
  const newRun = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    for (const t of timersRef.current) window.clearTimeout(t)
    timersRef.current = []
    return ++runRef.current
  }, [])

  /** Play a saved run: steps at their original times (sped up), boxes reveal, then Build it shows the saved board. */
  const replay = useCallback(
    (run: SavedRun, opts: { note: string; speed?: number; photo?: Photo }) => {
      const id = newRun()
      const live = () => id === runRef.current
      const speed = opts.speed ?? REPLAY_SPEED
      const photo = opts.photo ?? revivePhoto(run.photo)
      setState((s) => ({
        ...initial,
        lastGood: s.lastGood,
        stage: 'understand',
        photo,
        source: { kind: 'replay' },
        thinking: true,
        note: opts.note,
        savedBoard: { spec: run.spec, board: run.board },
      }))
      const later = (ms: number, fn: () => void) =>
        timersRef.current.push(window.setTimeout(() => live() && fn(), Math.round(ms / speed)))
      for (const step of run.steps) later(step.at, () => setState((s) => ({ ...s, steps: [...s.steps, step] })))
      later(run.agentMs, () => setState((s) => ({ ...s, spec: run.spec, agentMs: run.agentMs, thinking: false })))
    },
    [newRun],
  )

  const design = useCallback(
    async (photo: Photo, source: Source) => {
      const id = newRun()
      const ac = new AbortController()
      abortRef.current = ac
      const live = () => id === runRef.current
      let timedOut = false
      const timer = window.setTimeout(() => {
        timedOut = true
        ac.abort()
      }, AGENT_TIMEOUT_MS)
      const t0 = performance.now()
      setState((s) => ({ ...initial, lastGood: s.lastGood, stage: 'understand', photo, source, thinking: true }))

      let failure: unknown
      let gotSpec = false
      try {
        for await (const e of streamDesign({ image: photo.src }, ac.signal)) {
          if (!live()) return
          const at = Math.round(performance.now() - t0)
          if (e.type === 'step') setState((s) => ({ ...s, steps: [...s.steps, { label: e.label, at }] }))
          else if (e.type === 'done') {
            gotSpec = true
            setState((s) => ({ ...s, spec: e.spec, agentMs: at, thinking: false }))
          } else if (e.type === 'error') failure = e.message
        }
        if (!gotSpec && failure === undefined) failure = 'The agent stopped without a design.'
      } catch (err) {
        if (!live() || (ac.signal.aborted && !timedOut)) return
        failure = timedOut ? 'The agent took too long.' : err
      } finally {
        window.clearTimeout(timer)
      }
      if (gotSpec || failure === undefined || !live()) return

      // A sample that fails live (Gemini down, rate limit, slow) falls back to its saved run.
      if (source.kind === 'sample') {
        const run = await loadHeroRun(source.sample, photo)
        if (run && live()) {
          replay(run, { note: 'Showing a saved run.', speed: FALLBACK_SPEED, photo })
          return
        }
      }
      if (live()) patch({ thinking: false, agentError: friendlyError(failure, 'agent') })
    },
    [newRun, patch, replay],
  )

  /** A photo was chosen (upload or sample): warm the builder and the viewers, then ask the agent. */
  const choosePhoto = useCallback(
    (photo: Photo, source: Source) => {
      warmUpBuilder()
      preloadBoardViews()
      void design(photo, source)
    },
    [design],
  )

  const retry = useCallback(() => {
    const { photo, source } = stateRef.current
    if (photo) void design(photo, source?.kind === 'replay' ? { kind: 'upload' } : (source ?? { kind: 'upload' }))
  }, [design])

  /** Confirm-step edit: change the plan locally, no AI call. */
  const editSpec = useCallback((fn: (spec: IntentSpec) => IntentSpec) => {
    setState((s) => (s.spec ? { ...s, spec: fn(s.spec) } : s))
  }, [])

  const buildIt = useCallback(async () => {
    const { spec, photo, savedBoard, steps, agentMs } = stateRef.current
    if (!spec || !photo) return
    const id = runRef.current

    if (savedBoard && sameSpec(savedBoard.spec, spec)) {
      warmUpBuilder()
      patch({ stage: 'board', building: false, buildError: undefined, board: savedBoard.board })
      return
    }

    patch({ stage: 'board', building: true, buildError: undefined, board: undefined, lastChange: undefined, changeError: undefined })
    try {
      const board = await buildSpec(spec, photo)
      if (id !== runRef.current) return
      patch({ building: false, board, savedBoard: { spec, board } })
      void saveGood(photo, steps, spec, agentMs ?? 0, board).then((ok) => ok && patch({ lastGood: true }))
    } catch (err) {
      if (isSuperseded(err) || id !== runRef.current) return
      patch({ building: false, buildError: friendlyError(err, 'build') })
    }
  }, [patch])

  /**
   * "Change it": send the current plan and the request (typed or transcribed) through the same agent, then rebuild
   * the board automatically. The old board stays visible until the new one is ready; a failure leaves it in place.
   */
  const changeIt = useCallback(
    async (text: string) => {
      const request = text.trim()
      const { spec, photo, board, agentMs: prevAgentMs } = stateRef.current
      if (!request || !spec || !photo || !board) return
      const id = newRun()
      const ac = new AbortController()
      abortRef.current = ac
      const live = () => id === runRef.current
      let timedOut = false
      const timer = window.setTimeout(() => {
        timedOut = true
        ac.abort()
      }, AGENT_TIMEOUT_MS)
      const t0 = performance.now()
      const first: Step = { label: `Change: "${request}"`, at: 0 }
      setState((s) => ({
        ...s,
        stage: 'board',
        steps: [first],
        thinking: true,
        note: undefined,
        buildError: undefined,
        changeError: undefined,
        change: { text: request, phase: 'agent' },
      }))

      let next: IntentSpec | undefined
      let agentAt = 0
      let failure: unknown
      try {
        for await (const e of streamDesign({ current: spec, text: request }, ac.signal)) {
          if (!live()) return
          const at = Math.round(performance.now() - t0)
          if (e.type === 'step') setState((s) => ({ ...s, steps: [...s.steps, { label: e.label, at }] }))
          else if (e.type === 'done') {
            next = e.spec
            agentAt = at
          } else if (e.type === 'error') failure = e.message
        }
        if (!next && failure === undefined) failure = 'The agent stopped without a design.'
      } catch (err) {
        if (!live() || (ac.signal.aborted && !timedOut)) return
        failure = timedOut ? 'The agent took too long.' : err
      } finally {
        window.clearTimeout(timer)
      }
      if (!live()) return
      if (!next) {
        patch({ thinking: false, change: undefined, changeError: { ...friendlyError(failure, 'agent'), text: request } })
        return
      }

      const spec2 = next
      setState((s) => ({ ...s, spec: spec2, agentMs: agentAt, thinking: false, change: { text: request, phase: 'build' } }))
      try {
        const board2 = await buildSpec(spec2, photo)
        if (!live()) return
        if (!isGood(board2) && board2.circuitJson.length === 0) throw new Error(board2.errors[0] ?? "The board didn't build.")
        const steps = stateRef.current.steps
        setState((s) => ({
          ...s,
          board: board2,
          savedBoard: { spec: spec2, board: board2 },
          change: undefined,
          lastChange: { text: request, ms: agentAt + board2.ms },
        }))
        void saveGood(photo, steps, spec2, agentAt, board2).then((ok) => ok && patch({ lastGood: true }))
      } catch (err) {
        if (isSuperseded(err) || !live()) return
        // The plan changed but the board didn't build: put the old plan back with the old board, and say so.
        setState((s) => ({
          ...s,
          spec,
          agentMs: prevAgentMs,
          change: undefined,
          changeError: { ...friendlyError(err, 'build'), text: request },
        }))
      }
    },
    [newRun, patch],
  )

  /** Replays the last good run saved in this browser. Resolves false if there is none. */
  const replayLastGood = useCallback(async () => {
    const run = await loadLastGoodRun()
    if (!run) {
      patch({ lastGood: false })
      return false
    }
    warmUpBuilder()
    preloadBoardViews()
    replay(run, { note: 'Replay of your last good run.' })
    return true
  }, [patch, replay])

  const reset = useCallback(() => {
    newRun()
    setState((s) => ({ ...initial, lastGood: s.lastGood }))
  }, [newRun])

  return { state, choosePhoto, retry, buildIt, editSpec, changeIt, replayLastGood, reset }
}
