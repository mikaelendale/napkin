// The page's flow: Draw -> Understand -> Board. One photo at a time; a new photo cancels the old run.
// Also: confirm-step edits (no AI), "Change it" (typed or spoken edits through the agent, then an automatic rebuild),
// saved runs ("Replay last good run"), and saved-run fallback for samples.
// Stretch: the doodle is traced once per photo (src/lib/trace-photo.ts); the board is cut to its outline and the
// drawing goes on the silkscreen. Two toggles turn each off, and flipping one rebuilds without an AI call.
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
import { photoPixels, traceDrawing, type Drawing } from '@/lib/trace-photo'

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
  /** Whether the board follows the drawing's outline, and if not, one plain sentence why. */
  cut?: { used: boolean; reason?: string }
  /** The toggles this board was built with. Missing on boards saved before the drawing was traced: both off. */
  look?: Look
}

/** Cut the board to the drawing's outline; print the drawing on the silkscreen. */
export type Look = { cutToDrawing: boolean; printDrawing: boolean }
const DEFAULT_LOOK: Look = { cutToDrawing: true, printDrawing: true }
const NO_LOOK: Look = { cutToDrawing: false, printDrawing: false }
const lookOf = (board: Board) => board.look ?? NO_LOOK
const sameLook = (a: Look, b: Look) => a.cutToDrawing === b.cutToDrawing && a.printDrawing === b.printDrawing
const boardKey = (spec: IntentSpec, look: Look) => `${+look.cutToDrawing}${+look.printDrawing}${JSON.stringify(spec)}`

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
  /** The "Cut to drawing" and "Print drawing" toggles. Kept from photo to photo. */
  look: Look
  /** A toggle was flipped and the board is rebuilding (no AI call). The old board stays on screen. */
  restyling?: boolean
}

const initial: NapkinState = { stage: 'draw', steps: [], thinking: false, building: false, lastGood: false, look: DEFAULT_LOOK }
/** A clean state for a new run, keeping what belongs to the browser rather than the run. */
const fresh = (s: NapkinState): NapkinState => ({ ...initial, lastGood: s.lastGood, look: s.look })

/** Over this, the agent is treated as failed (the plan's limit is 30 s; real runs take 8 to 22 s). */
const AGENT_TIMEOUT_MS = 45_000
const REPLAY_SPEED = 1.5
const FALLBACK_SPEED = 2.5

/** Compile the plan and build it in the browser worker, scaling up if the board is too tight. */
async function buildSpec(spec: IntentSpec, photo: Photo, drawing: Drawing | undefined, look: Look): Promise<Board> {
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
    { imageAspect: photo.width / photo.height, drawing, ...look },
  )
  const errors = [...new Set([...lastThrown, ...result.errors.map((e) => e.message)])]
  const cut =
    result.cut ?? (look.cutToDrawing && !drawing ? { used: false, reason: "The drawing couldn't be traced, so the board keeps a plain shape." } : undefined)
  return {
    circuitJson: result.circuitJson,
    errors,
    stats: result.stats,
    tries: result.tries,
    scale: result.scale,
    ms: Math.round(performance.now() - t0),
    code: result.code,
    cut,
    look,
  }
}

const isGood = (board: Board) => board.errors.length === 0 && board.circuitJson.length > 0

/** Save a run with a clean board as "last good run" (IndexedDB). Resolves true if it was saved. */
async function saveGood(
  photo: Photo,
  steps: Step[],
  spec: IntentSpec,
  agentMs: number,
  board: Board,
  drawing: Drawing | undefined,
): Promise<boolean> {
  if (!isGood(board)) return false
  const { id: _photoId, ...savedPhoto } = photo
  const run: SavedRun = { version: 1, savedAt: new Date().toISOString(), photo: savedPhoto, steps, spec, agentMs, board, drawing }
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
  // The traced drawing for the photo on screen: traced once, as soon as the agent has fitted its shape box.
  const drawingRef = useRef<{ photo: Photo; drawing: Promise<Drawing | undefined> } | null>(null)
  // Boards already built for this photo, by plan and toggles, so flipping a toggle back is instant.
  const boardsRef = useRef(new Map<string, Board>())

  const patch = useCallback((p: Partial<NapkinState>) => setState((s) => ({ ...s, ...p })), [])

  /** The drawing for this photo. Traces it the first time; "Change it" and the toggles reuse it. Undefined if tracing failed. */
  const drawingFor = useCallback((photo: Photo, spec: IntentSpec): Promise<Drawing | undefined> => {
    const cur = drawingRef.current
    if (cur?.photo === photo) return cur.drawing
    const drawing = traceDrawing(photo, spec).catch(() => undefined)
    drawingRef.current = { photo, drawing }
    return drawing
  }, [])

  const remember = useCallback((spec: IntentSpec, board: Board) => {
    const boards = boardsRef.current
    boards.set(boardKey(spec, lookOf(board)), board)
    while (boards.size > 8) boards.delete(boards.keys().next().value!)
  }, [])

  /** A new photo (or a replayed one): forget the old photo's drawing and boards. */
  const forgetPhoto = useCallback((photo?: Photo, drawing?: Drawing) => {
    drawingRef.current = photo && drawing ? { photo, drawing: Promise.resolve(drawing) } : null
    boardsRef.current.clear()
  }, [])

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
      forgetPhoto(photo, run.drawing)
      remember(run.spec, run.board)
      setState((s) => ({
        ...fresh(s),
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
    [newRun, forgetPhoto, remember],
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
      forgetPhoto()
      setState((s) => ({ ...fresh(s), stage: 'understand', photo, source, thinking: true }))

      let failure: unknown
      let gotSpec = false
      try {
        for await (const e of streamDesign({ image: photo.src }, ac.signal)) {
          if (!live()) return
          const at = Math.round(performance.now() - t0)
          if (e.type === 'step') setState((s) => ({ ...s, steps: [...s.steps, { label: e.label, at }] }))
          else if (e.type === 'done') {
            gotSpec = true
            void drawingFor(photo, e.spec) // trace while the plan is on screen, so Build it doesn't wait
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
    [newRun, patch, replay, forgetPhoto, drawingFor],
  )

  /** A photo was chosen (upload or sample): warm the builder and the viewers, then ask the agent. */
  const choosePhoto = useCallback(
    (photo: Photo, source: Source) => {
      warmUpBuilder()
      preloadBoardViews()
      void photoPixels(photo) // decode once now; it's traced when the plan arrives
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
    const { spec, photo, savedBoard, steps, agentMs, look } = stateRef.current
    if (!spec || !photo) return
    const id = runRef.current

    if (savedBoard && sameSpec(savedBoard.spec, spec) && sameLook(lookOf(savedBoard.board), look)) {
      warmUpBuilder()
      patch({ stage: 'board', building: false, buildError: undefined, board: savedBoard.board })
      return
    }

    patch({ stage: 'board', building: true, buildError: undefined, board: undefined, lastChange: undefined, changeError: undefined })
    try {
      const drawing = await drawingFor(photo, spec)
      const board = await buildSpec(spec, photo, drawing, look)
      if (id !== runRef.current) return
      remember(spec, board)
      patch({ building: false, board, savedBoard: { spec, board } })
      void saveGood(photo, steps, spec, agentMs ?? 0, board, drawing).then((ok) => ok && patch({ lastGood: true }))
    } catch (err) {
      if (isSuperseded(err) || id !== runRef.current) return
      patch({ building: false, buildError: friendlyError(err, 'build') })
    }
  }, [patch, drawingFor, remember])

  /**
   * Flip "Cut to drawing" or "Print drawing". On the board stage this rebuilds the same plan with the same traced
   * drawing, no AI call; the old board stays on screen until the new one is ready. A failed rebuild flips it back.
   */
  const setLook = useCallback(
    async (change: Partial<Look>) => {
      const s = stateRef.current
      const look = { ...s.look, ...change }
      if (sameLook(look, s.look)) return
      const { spec, photo, board: prev } = s
      if (s.stage !== 'board' || !spec || !photo || !prev || s.building || s.change || s.buildError) {
        patch({ look })
        return
      }
      const known = boardsRef.current.get(boardKey(spec, look))
      if (known) {
        patch({ look, board: known, savedBoard: { spec, board: known }, restyling: false })
        return
      }
      const id = newRun()
      patch({ look, restyling: true, changeError: undefined })
      try {
        const drawing = await drawingFor(photo, spec)
        const board = await buildSpec(spec, photo, drawing, look)
        if (id !== runRef.current) return
        if (board.circuitJson.length === 0) throw new Error(board.errors[0] ?? "The board didn't build.")
        remember(spec, board)
        patch({ board, savedBoard: { spec, board }, restyling: false })
        void saveGood(photo, s.steps, spec, s.agentMs ?? 0, board, drawing).then((ok) => ok && patch({ lastGood: true }))
      } catch (err) {
        if (isSuperseded(err) || id !== runRef.current) return
        patch({ look: lookOf(prev), restyling: false })
      }
    },
    [newRun, patch, drawingFor, remember],
  )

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
        restyling: false,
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
        const drawing = await drawingFor(photo, spec) // the same traced drawing, even if the plan moved the shape box
        const board2 = await buildSpec(spec2, photo, drawing, stateRef.current.look)
        if (!live()) return
        if (!isGood(board2) && board2.circuitJson.length === 0) throw new Error(board2.errors[0] ?? "The board didn't build.")
        remember(spec2, board2)
        const steps = stateRef.current.steps
        setState((s) => ({
          ...s,
          board: board2,
          savedBoard: { spec: spec2, board: board2 },
          change: undefined,
          lastChange: { text: request, ms: agentAt + board2.ms },
        }))
        void saveGood(photo, steps, spec2, agentAt, board2, drawing).then((ok) => ok && patch({ lastGood: true }))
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
    [newRun, patch, drawingFor, remember],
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
    forgetPhoto()
    setState((s) => fresh(s))
  }, [newRun, forgetPhoto])

  return { state, choosePhoto, retry, buildIt, editSpec, changeIt, setLook, replayLastGood, reset }
}
