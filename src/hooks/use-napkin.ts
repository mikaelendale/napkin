// The page's flow: Draw -> Understand -> Board. One photo at a time; a new photo cancels the old run.
// Also: confirm-step edits (no AI), saved runs ("Replay last good run"), and saved-run fallback for samples.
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
}

const initial: NapkinState = { stage: 'draw', steps: [], thinking: false, building: false, lastGood: false }

/** Over this, the agent is treated as failed (the plan's limit is 30 s; real runs take 8 to 22 s). */
const AGENT_TIMEOUT_MS = 45_000
const REPLAY_SPEED = 1.5
const FALLBACK_SPEED = 2.5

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

    patch({ stage: 'board', building: true, buildError: undefined, board: undefined })
    const t0 = performance.now()
    let lastThrown: string[] = []
    try {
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
      if (id !== runRef.current) return
      const errors = [...new Set([...lastThrown, ...result.errors.map((e) => e.message)])]
      const board: Board = {
        circuitJson: result.circuitJson,
        errors,
        stats: result.stats,
        tries: result.tries,
        scale: result.scale,
        ms: Math.round(performance.now() - t0),
        code: result.code,
      }
      patch({ building: false, board, savedBoard: { spec, board } })

      if (errors.length === 0 && result.circuitJson.length > 0) {
        const { id: _photoId, ...savedPhoto } = photo
        const run: SavedRun = {
          version: 1,
          savedAt: new Date().toISOString(),
          photo: savedPhoto,
          steps,
          spec,
          agentMs: agentMs ?? 0,
          board,
        }
        saveLastGoodRun(run)
          .then(() => patch({ lastGood: true }))
          .catch(() => {}) // private mode or storage full: replay just stays unavailable
      }
    } catch (err) {
      if (isSuperseded(err) || id !== runRef.current) return
      patch({ building: false, buildError: friendlyError(err, 'build') })
    }
  }, [patch])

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

  return { state, choosePhoto, retry, buildIt, editSpec, replayLastGood, reset }
}
