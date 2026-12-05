// The page's flow: Draw -> Understand -> Board. One photo at a time; a new photo cancels the old run.
// Also: confirm-step edits (no AI), "Change it" (typed or spoken edits through the agent, then an automatic rebuild),
// saved runs ("Replay last good run"), and saved-run fallback for samples.
// Stretch: the doodle is traced once per photo (src/lib/trace-photo.ts); the board is cut to its outline and the
// drawing goes on the silkscreen. Two toggles turn each off, and flipping one rebuilds without an AI call.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BuildLog, type BuildEntry } from '../../core/build-log.js'
import { checkDesign } from '../../core/check.js'
import { buildWithRetry } from '../../core/compile.js'
import type { DesignInput, DraftSpec } from '../../core/designer.js'
import type { IntentSpec } from '../../core/schema.js'
import { preloadBoardViews } from '@/board/BoardView'
import { buildBoard, isSuperseded, warmUpBuilder, type BuildResult as BoardBuild } from '@/board/build'
import { streamDesign } from '@/lib/design-client'
import { sameSpec } from '@/lib/edit-spec'
import { friendlyError, type Friendly } from '@/lib/errors'
import { applyAll, applyDesignEvent, compactEvents, EMPTY_LIVE, type DesignRound, type Step, type Thought, type TimedEvent, type ToolEntry } from '@/lib/live-events'
import { askTurn, describeChange, lastFinishedChange, settleTurn, stopRunning, type ChatTurn } from '@/lib/chat'
import type { Session } from '@/lib/sessions'
import { SAMPLES } from '@/lib/samples'
import { revivePhoto, type Photo } from '@/lib/photo'
import { loadLastGoodRun, saveLastGoodRun } from '@/lib/runs-db'
import { loadHeroRun, type SavedRun } from '@/lib/saved-run'
import type { Sample } from '@/lib/samples'
import { photoPixels, traceDrawing, type Drawing } from '@/lib/trace-photo'

export type Stage = 'draw' | 'understand' | 'board'

// The live types live next to the code that fills them (pure modules the tests can load); re-exported here.
export type { Step, Thought, TimedEvent, ToolEntry } from '@/lib/live-events'
export type { BuildEntry, BuildStage } from '../../core/build-log.js'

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
  /** The build log as it happened, so a saved board can replay its build. */
  log?: BuildEntry[]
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
  /** The agent's streamed thinking (empty text until the first thought arrives). */
  thought: Thought
  /** The work log: tool calls and skill loads, in order. */
  tools: ToolEntry[]
  /** The plan while the model is still writing it; cleared when the finished spec arrives. */
  draft?: DraftSpec
  /** The board drafts the agent drew and the critic scored, oldest first. */
  rounds?: DesignRound[]
  /** When the agent started, as performance.now(), for live timers. Undefined when not running. */
  agentStartedAt?: number
  /** The live build: what the builder is doing, in order. Empty when nothing has been built for this plan. */
  buildLog: BuildEntry[]
  /** When the current build started, as performance.now(), for live timers. */
  buildStartedAt?: number
  /** The tscircuit source being built, known as soon as the plan is compiled (before routing finishes). */
  buildCode?: string
  /**
   * How fast the live timers run against the wall clock: missing (1) for live work, more than 1 while a saved run or a
   * saved build log replays. Elapsed ms = (performance.now() - agentStartedAt or buildStartedAt) * (clockSpeed ?? 1).
   */
  clockSpeed?: number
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
  /** The run as a conversation: the photo and Napkin's read, then each "Change it" and its reply. Saved with the session. */
  chat: ChatTurn[]
}

const initial: NapkinState = {
  stage: 'draw',
  steps: [],
  thinking: false,
  thought: { text: '' },
  tools: [],
  buildLog: [],
  building: false,
  lastGood: false,
  look: DEFAULT_LOOK,
  chat: [],
}
/** A clean state for a new run, keeping what belongs to the browser rather than the run. */
const fresh = (s: NapkinState): NapkinState => ({ ...initial, lastGood: s.lastGood, look: s.look })

/**
 * Over this, the agent is treated as failed. The Mastra designer draws up to 3 rounds (typically 25 to 45 s) and the
 * server gives up at 100 s (designers/mastra.ts ROUNDS_DEADLINE_MS), so the page waits a little longer than that.
 */
const AGENT_TIMEOUT_MS = 110_000
const REPLAY_SPEED = 1.5
const FALLBACK_SPEED = 2.5
/** A saved board's build log plays back over about this long before the board shows. */
const LOG_REPLAY_MS = 1200

/** Hears a build as it happens: the log rows, and the code as soon as it is compiled. */
type BuildWatch = { onLog?: (entries: BuildEntry[]) => void; onCode?: (code: string) => void }

/** Compile the plan and build it in the browser worker, scaling up if the board is too tight. */
async function buildSpec(spec: IntentSpec, photo: Photo, drawing: Drawing | undefined, look: Look, watch: BuildWatch = {}): Promise<Board> {
  const t0 = performance.now()
  const log = new BuildLog(() => performance.now(), watch.onLog)
  if (spec.circuit) return buildCircuitSpec(spec.circuit.code, look, log, t0, watch)
  let lastThrown: string[] = []
  const result = await buildWithRetry(
    spec,
    async (code) => {
      log.startTry(code)
      watch.onCode?.(code)
      const r: BoardBuild = await buildBoard(code, (name, data) => log.event(name, data))
      lastThrown = r.circuitJson.length === 0 ? r.errors : []
      log.endTry(r.errors.length)
      return r
    },
    3,
    { imageAspect: photo.width / photo.height, drawing, ...look },
  )
  const errors = [...new Set([...lastThrown, ...result.errors.map((e) => e.message)])]
  const cut =
    result.cut ?? (look.cutToDrawing && !drawing ? { used: false, reason: "The drawing couldn't be traced, so the board keeps a plain shape." } : undefined)
  log.finish(result.circuitJson.length > 0 ? result.stats : undefined)
  return {
    circuitJson: result.circuitJson,
    errors,
    stats: result.stats,
    tries: result.tries,
    scale: result.scale,
    ms: Math.round(performance.now() - t0),
    code: result.code,
    cut,
    log: log.entries,
    look,
  }
}

/**
 * A drawn circuit: the agent's own tscircuit code, already built and checked on the server, built once more here
 * for the 3D board and the factory files. No template, so no retries and no drawing toggles.
 */
async function buildCircuitSpec(code: string, look: Look, log: BuildLog, t0: number, watch: BuildWatch): Promise<Board> {
  log.startTry(code)
  watch.onCode?.(code)
  const r: BoardBuild = await buildBoard(code, (name, data) => log.event(name, data))
  log.endTry(r.errors.length)
  const cj = r.circuitJson as { type?: string; ftype?: string; width?: number; height?: number }[]
  const pcb = cj.find((e) => e.type === 'pcb_board')
  const stats = {
    leds: cj.filter((e) => e.type === 'source_component' && e.ftype === 'simple_led').length,
    groups: 0,
    currentMa: 0,
    widthMm: Number(pcb?.width ?? 0),
    heightMm: Number(pcb?.height ?? 0),
  }
  log.finish(cj.length > 0 ? stats : undefined)
  return { circuitJson: r.circuitJson, errors: r.errors, stats, tries: 1, scale: 1, ms: Math.round(performance.now() - t0), code, log: log.entries, look }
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
  events: TimedEvent[],
): Promise<boolean> {
  if (!isGood(board)) return false
  const { id: _photoId, ...savedPhoto } = photo
  const run: SavedRun = {
    version: 1,
    savedAt: new Date().toISOString(),
    photo: savedPhoto,
    steps,
    spec,
    agentMs,
    board,
    drawing,
    ...(events.length ? { events: compactEvents(events) } : {}),
  }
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
  // The agent's events for the plan on screen, with times, so a saved run can replay them.
  const eventsRef = useRef<TimedEvent[]>([])

  const patch = useCallback((p: Partial<NapkinState>) => setState((s) => ({ ...s, ...p })), [])

  /** A real build is starting: a fresh log, filled from the build's own events while run `id` is current. */
  const watchBuild = useCallback(
    (id: number): BuildWatch => {
      patch({ buildLog: [], buildStartedAt: performance.now(), buildCode: undefined, clockSpeed: undefined })
      return {
        onLog: (buildLog) => id === runRef.current && patch({ buildLog }),
        onCode: (buildCode) => id === runRef.current && patch({ buildCode }),
      }
    },
    [patch],
  )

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

  /**
   * Play a saved build log over about LOG_REPLAY_MS (its rows at their original times, sped up), then call done.
   * The timers belong to run `id`, so a new run cancels the playback. A board saved without a log is done at once.
   */
  const playLog = useCallback(
    (board: Board, id: number, done: () => void) => {
      const log = board.log ?? []
      const end = log.at(-1)?.at ?? 0
      if (log.length === 0) {
        done()
        return
      }
      const speed = Math.max(1, end / LOG_REPLAY_MS)
      patch({ buildLog: [], buildStartedAt: performance.now(), buildCode: board.code, clockSpeed: speed })
      const later = (ms: number, fn: () => void) =>
        timersRef.current.push(window.setTimeout(() => id === runRef.current && fn(), Math.round(ms / speed)))
      log.forEach((row, i) =>
        later(row.at, () =>
          patch({
            // The newest row is running again; a route row's final time only shows once it is done.
            buildLog: log
              .slice(0, i + 1)
              .map((e, j) => (j < i || e.id === 'done' || e.id === 'retry' ? e : { ...e, done: false, ...(e.id === 'route' ? { detail: undefined } : {}) })),
          }),
        ),
      )
      later(end + 150 * speed, done)
    },
    [patch],
  )

  /** Play a saved run: its events at their original times (sped up), so it looks like the live run; then Build it
   * shows the saved board. Runs saved before events were recorded play their steps only. */
  const replay = useCallback(
    (run: SavedRun, opts: { note: string; speed?: number; photo?: Photo }) => {
      const id = newRun()
      const live = () => id === runRef.current
      const speed = opts.speed ?? REPLAY_SPEED
      const photo = opts.photo ?? revivePhoto(run.photo)
      forgetPhoto(photo, run.drawing)
      remember(run.spec, run.board)
      eventsRef.current = run.events ?? []
      setState((s) => ({
        ...fresh(s),
        stage: 'understand',
        photo,
        source: { kind: 'replay' },
        thinking: true,
        note: opts.note,
        savedBoard: { spec: run.spec, board: run.board },
        agentStartedAt: performance.now(),
        clockSpeed: speed,
        chat: [askTurn({ kind: 'photo' })],
      }))
      const later = (ms: number, fn: () => void) =>
        timersRef.current.push(window.setTimeout(() => live() && fn(), Math.round(ms / speed)))
      if (run.events?.length) {
        for (const { at, e } of run.events) {
          if (e.type !== 'done' && e.type !== 'error') later(at, () => setState((s) => applyDesignEvent(s, e, at)))
        }
      } else {
        for (const step of run.steps) later(step.at, () => setState((s) => ({ ...s, steps: [...s.steps, step] })))
      }
      const done = { type: 'done', spec: run.spec, ms: run.agentMs } as const
      later(run.agentMs, () =>
        setState((s) => {
          const next = { ...applyDesignEvent(s, done, run.agentMs), spec: run.spec, agentMs: run.agentMs, thinking: false }
          const end = { status: 'done', agentMs: run.agentMs, spec: run.spec, events: run.events } as const
          return { ...next, chat: settleTurn(next.chat, next, end) }
        }),
      )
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
      const events: TimedEvent[] = []
      eventsRef.current = events
      setState((s) => ({ ...fresh(s), stage: 'understand', photo, source, thinking: true, agentStartedAt: t0, chat: [askTurn({ kind: 'photo' })] }))

      let failure: unknown
      let gotSpec = false
      // The plan is checked here too, against the photo's own proportions (as the server checks it). If it still
      // breaks a rule, the agent gets the problems and fixes them in the same run: nothing is left for the user to fix.
      const imageAspect = photo.width && photo.height ? photo.width / photo.height : undefined
      let input: DesignInput = { image: photo.src }
      try {
        for (let attempt = 0; attempt < 2 && !gotSpec; attempt++) {
          let broken: { spec: IntentSpec; errors: string[] } | undefined
          for await (const e of streamDesign(input, ac.signal)) {
            if (!live()) return
            const at = Math.round(performance.now() - t0)
            if (e.type === 'error') {
              failure = e.message
              continue
            }
            if (e.type === 'done' && attempt === 0) {
              const check = checkDesign(e.spec, { imageAspect })
              if (!check.ok) {
                broken = { spec: e.spec, errors: check.errors }
                const step = { type: 'step', label: `The plan broke ${check.errors.length === 1 ? 'a rule' : `${check.errors.length} rules`}: fixing it` } as const
                events.push({ at, e: step })
                setState((s) => applyDesignEvent(s, step, at))
                continue
              }
            }
            events.push({ at, e })
            if (e.type === 'done') {
              gotSpec = true
              void drawingFor(photo, e.spec) // trace while the plan is on screen, so Build it doesn't wait
              const end = { status: 'done', agentMs: at, spec: e.spec, events: compactEvents(events) } as const
              setState((s) => {
                const next = { ...applyDesignEvent(s, e, at), spec: e.spec, agentMs: at, thinking: false }
                return { ...next, chat: settleTurn(next.chat, next, end) }
              })
            } else setState((s) => applyDesignEvent(s, e, at))
          }
          if (!broken) break
          failure = undefined
          input = { image: photo.src, current: broken.spec, text: `Fix these problems and keep everything else as it is: ${broken.errors.join(' ')}` }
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
      if (live()) {
        const agentError = friendlyError(failure, 'agent')
        setState((s) => ({ ...s, thinking: false, draft: undefined, agentError, chat: settleTurn(s.chat, s, { status: 'failed', error: agentError }) }))
      }
    },
    [newRun, replay, forgetPhoto, drawingFor],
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
      // A saved board: its build log plays back quickly, then the board shows.
      warmUpBuilder()
      const board = savedBoard.board
      patch({ stage: 'board', building: true, buildError: undefined, board: undefined, lastChange: undefined, changeError: undefined })
      playLog(board, id, () => patch({ building: false, board }))
      return
    }

    patch({ stage: 'board', building: true, buildError: undefined, board: undefined, lastChange: undefined, changeError: undefined })
    try {
      const watch = watchBuild(id)
      const drawing = await drawingFor(photo, spec)
      const board = await buildSpec(spec, photo, drawing, look, watch)
      if (id !== runRef.current) return
      remember(spec, board)
      patch({ building: false, board, savedBoard: { spec, board } })
      void saveGood(photo, steps, spec, agentMs ?? 0, board, drawing, eventsRef.current).then((ok) => ok && patch({ lastGood: true }))
    } catch (err) {
      if (isSuperseded(err) || id !== runRef.current) return
      patch({ building: false, buildError: friendlyError(err, 'build') })
    }
  }, [patch, drawingFor, remember, playLog, watchBuild])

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
      const id = newRun()
      if (known) {
        // Built before for this photo: replay its build log, then swap the board in.
        patch({ look, restyling: true, changeError: undefined })
        playLog(known, id, () => patch({ board: known, savedBoard: { spec, board: known }, restyling: false }))
        return
      }
      patch({ look, restyling: true, changeError: undefined })
      try {
        const watch = watchBuild(id)
        const drawing = await drawingFor(photo, spec)
        const board = await buildSpec(spec, photo, drawing, look, watch)
        if (id !== runRef.current) return
        if (board.circuitJson.length === 0) throw new Error(board.errors[0] ?? "The board didn't build.")
        remember(spec, board)
        patch({ board, savedBoard: { spec, board }, restyling: false })
        void saveGood(photo, s.steps, spec, s.agentMs ?? 0, board, drawing, eventsRef.current).then((ok) => ok && patch({ lastGood: true }))
      } catch (err) {
        if (isSuperseded(err) || id !== runRef.current) return
        patch({ look: lookOf(prev), restyling: false })
      }
    },
    [newRun, patch, drawingFor, remember, playLog, watchBuild],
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
      const events: TimedEvent[] = [{ at: 0, e: { type: 'step', label: first.label } }]
      setState((s) => ({
        ...s,
        stage: 'board',
        steps: [first],
        thought: { text: '' },
        tools: [],
        draft: undefined,
        rounds: undefined,
        agentStartedAt: t0,
        clockSpeed: undefined,
        thinking: true,
        note: undefined,
        buildError: undefined,
        changeError: undefined,
        restyling: false,
        change: { text: request, phase: 'agent' },
        chat: [...stopRunning(s.chat, 'Stopped for the next change.'), askTurn({ kind: 'change', text: request })],
      }))

      let next: IntentSpec | undefined
      let agentAt = 0
      let failure: unknown
      try {
        for await (const e of streamDesign({ current: spec, text: request }, ac.signal)) {
          if (!live()) return
          const at = Math.round(performance.now() - t0)
          if (e.type === 'error') {
            failure = e.message
            continue
          }
          events.push({ at, e })
          if (e.type === 'done') {
            next = e.spec
            agentAt = at
          }
          setState((s) => applyDesignEvent(s, e, at))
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
        const error = friendlyError(failure, 'agent')
        setState((s) => ({
          ...s,
          thinking: false,
          draft: undefined,
          change: undefined,
          changeError: { ...error, text: request },
          chat: settleTurn(s.chat, s, { status: 'failed', error, agentMs: Math.round(performance.now() - t0) }),
        }))
        return
      }

      const spec2 = next
      setState((s) => ({ ...s, spec: spec2, agentMs: agentAt, thinking: false, change: { text: request, phase: 'build' } }))
      try {
        const watch = watchBuild(id)
        const drawing = await drawingFor(photo, spec) // the same traced drawing, even if the plan moved the shape box
        const board2 = await buildSpec(spec2, photo, drawing, stateRef.current.look, watch)
        if (!live()) return
        if (!isGood(board2) && board2.circuitJson.length === 0) throw new Error(board2.errors[0] ?? "The board didn't build.")
        remember(spec2, board2)
        eventsRef.current = events
        const steps = stateRef.current.steps
        setState((s) => ({
          ...s,
          board: board2,
          savedBoard: { spec: spec2, board: board2 },
          change: undefined,
          lastChange: { text: request, ms: agentAt + board2.ms },
          chat: settleTurn(s.chat, s, {
            status: 'done',
            agentMs: agentAt,
            buildMs: board2.ms,
            spec: spec2,
            changes: describeChange(spec, spec2),
          }),
        }))
        void saveGood(photo, steps, spec2, agentAt, board2, drawing, events).then((ok) => ok && patch({ lastGood: true }))
      } catch (err) {
        if (isSuperseded(err) || !live()) return
        // The plan changed but the board didn't build: put the old plan back with the old board, and say so.
        setState((s) => ({
          ...s,
          spec,
          agentMs: prevAgentMs,
          change: undefined,
          changeError: { ...friendlyError(err, 'build'), text: request },
          chat: settleTurn(s.chat, s, { status: 'failed', agentMs: agentAt, error: friendlyError(err, 'build') }),
        }))
      }
    },
    [newRun, patch, drawingFor, remember, watchBuild],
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

  /**
   * Put a saved session back on screen as it was, at once (no replay): the photo and its marks, the plan with the
   * user's edits, the board, the look and the conversation. A read that was running when the page closed shows as
   * stopped, with Retry. A board that was still building is left out (the caller rebuilds it). Returns the photo on
   * screen (it gets a fresh id), so the caller can tell this session's photo from the next one.
   */
  const restore = useCallback(
    (saved: Session<Board, Drawing>): Photo => {
      newRun()
      const photo = revivePhoto(saved.photo)
      forgetPhoto(photo, saved.drawing)
      if (saved.spec && saved.board) remember(saved.spec, saved.board)
      eventsRef.current = saved.events ?? []
      const stopped = 'This stopped when the page closed.'
      const chat = stopRunning(saved.chat, stopped)
      const last = chat.at(-1)
      // The console shows the newest turn's work: a change's on the board, the read's on the photo.
      const shown = last ? last.reply : saved.events ? applyAll(EMPTY_LIVE, saved.events) : EMPTY_LIVE
      const stage: Stage = !saved.spec || saved.stage === 'draw' ? 'understand' : saved.stage
      const sample = saved.source.kind === 'sample' ? SAMPLES.find((x) => x.id === (saved.source as { sampleId: string }).sampleId) : undefined
      const source: Source = sample ? { kind: 'sample', sample } : saved.source.kind === 'replay' ? { kind: 'replay' } : { kind: 'upload' }
      const failedChange = last?.ask.kind === 'change' && last.reply.status === 'failed' && last.reply.error ? last : undefined
      setState((s) => ({
        ...fresh(s),
        stage,
        photo,
        source,
        steps: shown.steps,
        thought: shown.thought,
        tools: shown.tools,
        spec: saved.spec,
        agentMs: saved.agentMs,
        board: stage === 'board' ? saved.board : undefined,
        savedBoard: saved.spec && saved.board ? { spec: saved.spec, board: saved.board } : undefined,
        look: saved.look,
        chat,
        agentError: saved.spec ? undefined : (chat[0]?.reply.error ?? { message: stopped, action: 'Try again' }),
        lastChange: lastFinishedChange(chat),
        changeError: failedChange?.ask.kind === 'change' ? { ...failedChange.reply.error!, text: failedChange.ask.text } : undefined,
      }))
      return photo
    },
    [newRun, forgetPhoto, remember],
  )

  /** The traced drawing for the photo on screen, once it has been traced (for saving the session). */
  const drawingNow = useCallback(async (): Promise<Drawing | undefined> => {
    const cur = drawingRef.current
    return cur && cur.photo === stateRef.current.photo ? cur.drawing : undefined
  }, [])

  return { state, choosePhoto, retry, buildIt, editSpec, changeIt, setLook, replayLastGood, reset, restore, drawingNow }
}
