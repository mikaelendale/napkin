// Builds tscircuit code into Circuit JSON in a Web Worker (never on the main thread, never on the server).
// The worker is @tscircuit/eval's self-contained entrypoint, served by Vite from node_modules (no CDN).
// Footprints and supplier parts are still fetched over the network during a build.
import { createCircuitWebWorker, type CircuitWebWorker } from '@tscircuit/eval/worker'
import workerUrl from '@tscircuit/eval/worker-entrypoint?url'
import { CIRCUIT_EVENTS } from '../../core/build-log.js'

// biome-ignore lint: circuit JSON is a large union; the viewers take it as-is.
export type CircuitJson = any[]

export type BuildResult = {
  circuitJson: CircuitJson
  /** Messages of `*_error` entries only (plus a thrown error, if the code failed to run). */
  errors: string[]
  /** Count of `*_warning` entries. Expected on every build; not a problem. */
  warnings: number
  ms: number
}

/** Thrown (rejected) when a newer buildBoard call replaced this one before it ran or finished. */
export class BuildSupersededError extends Error {
  constructor() {
    super('build superseded by a newer one')
    this.name = 'BuildSupersededError'
  }
}

export const isSuperseded = (err: unknown) => err instanceof BuildSupersededError

const BUILD_TIMEOUT_MS = 90_000

/** A raw tscircuit build event (see core/build-log.ts for the ones forwarded). */
export type BuildEventListener = (name: string, data: unknown) => void

let workerPromise: Promise<CircuitWebWorker> | null = null
let generation = 0
let queue: Promise<unknown> = Promise.resolve()
/** Who hears the running build's events. One build runs at a time, so one listener. */
let listener: BuildEventListener | undefined

function getWorker(): Promise<CircuitWebWorker> {
  workerPromise ??= createCircuitWebWorker({ webWorkerBlobUrl: workerUrl })
    .then((worker) => {
      // The worker keeps these and attaches them to every circuit it runs, so subscribe once per worker.
      for (const name of CIRCUIT_EVENTS) worker.on(name, (data: unknown) => listener?.(name, data))
      return worker
    })
    .catch((err) => {
      workerPromise = null
      throw err
    })
  return workerPromise
}

async function resetWorker() {
  const old = workerPromise
  workerPromise = null
  try {
    await (await old)?.kill()
  } catch {
    // already dead
  }
}

/** Start the worker early (it parses ~20 MB), e.g. while the agent is still thinking. */
export function warmUpBuilder(): void {
  void getWorker().catch(() => {})
}

function summarize(circuitJson: CircuitJson, ms: number, thrown?: string): BuildResult {
  const errors = circuitJson
    .filter((e) => typeof e?.type === 'string' && e.type.endsWith('_error'))
    .map((e) => String(e.message ?? e.type))
  if (thrown) errors.unshift(thrown)
  const warnings = circuitJson.filter((e) => typeof e?.type === 'string' && e.type.endsWith('_warning')).length
  return { circuitJson, errors, warnings, ms }
}

async function runOnce(code: string, onEvent?: BuildEventListener): Promise<BuildResult> {
  const t0 = performance.now()
  const worker = await getWorker()
  listener = onEvent
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`build timed out after ${BUILD_TIMEOUT_MS / 1000} s`)), BUILD_TIMEOUT_MS)
  })
  try {
    await Promise.race([
      (async () => {
        // mainComponentPath (not entrypoint) makes eval render the module's default export.
        await worker.executeWithFsMap({ fsMap: { 'index.tsx': code }, mainComponentPath: 'index.tsx' })
        await worker.renderUntilSettled()
      })(),
      timeout,
    ])
    const circuitJson = (await worker.getCircuitJson()) as CircuitJson
    return summarize(circuitJson, Math.round(performance.now() - t0))
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('build timed out')) await resetWorker()
    let partial: CircuitJson = []
    try {
      if (workerPromise) partial = (await worker.getCircuitJson()) as CircuitJson
    } catch {
      // nothing usable
    }
    return summarize(partial, Math.round(performance.now() - t0), err instanceof Error ? err.message : String(err))
  } finally {
    clearTimeout(timer)
    listener = undefined
  }
}

/**
 * Build `index.tsx` code (`export default () => (<board>…</board>)`) into Circuit JSON.
 * One worker, one build at a time. Calling again while a build runs supersedes it: the older
 * call rejects with BuildSupersededError and only the newest code is built next.
 * onEvent hears this build's tscircuit events (autorouting progress and so on) while it runs.
 */
export function buildBoard(code: string, onEvent?: BuildEventListener): Promise<BuildResult> {
  const mine = ++generation
  const run = queue.then(async () => {
    if (mine !== generation) throw new BuildSupersededError()
    const result = await runOnce(code, onEvent)
    if (mine !== generation) throw new BuildSupersededError()
    return result
  })
  queue = run.catch(() => {})
  return run
}
