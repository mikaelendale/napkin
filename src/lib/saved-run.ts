// A finished run (photo, agent steps, plan, board) that can be replayed without calling Gemini or building again.
import type { IntentSpec } from '../../core/schema.js'
import type { Board, Step, TimedEvent } from '@/hooks/use-napkin'
import type { Photo } from './photo'
import type { Sample } from './samples'
import type { Drawing } from './trace-photo'

export type SavedRun = {
  version: 1
  savedAt: string
  photo: Omit<Photo, 'id'>
  steps: Step[]
  spec: IntentSpec
  agentMs: number
  board: Board
  /** The traced doodle the board was cut to and printed with. Missing on runs saved before tracing. */
  drawing?: Drawing
  /** Every agent event with its time (ms since the agent started), so a replay shows the thinking, the work log and
   * the plan forming. Missing on runs saved before events were recorded: those replay their steps only. */
  events?: TimedEvent[]
}

/** The file samples/hero/make-runs.ts writes next to each hero photo. */
type HeroRunFile = {
  version: 1
  id: string
  photoBytes: number
  savedAt: string
  steps: Step[]
  spec: IntentSpec
  agentMs: number
  board: Board
  drawing?: Drawing
  events?: TimedEvent[]
}

/**
 * The saved run for a hero sample, matched to the photo on screen. Undefined when there is none, or when the
 * photo was swapped after the run was saved (its boxes would land in the wrong places).
 */
export async function loadHeroRun(sample: Sample, photo: Photo): Promise<SavedRun | undefined> {
  if (!sample.runUrl) return undefined
  try {
    const res = await fetch(sample.runUrl)
    if (!res.ok) return undefined
    const run = (await res.json()) as HeroRunFile
    if (photo.bytes !== undefined && run.photoBytes !== photo.bytes) return undefined
    const { id: _id, ...rest } = photo
    return {
      version: 1,
      savedAt: run.savedAt,
      photo: rest,
      steps: run.steps,
      spec: run.spec,
      agentMs: run.agentMs,
      board: run.board,
      drawing: run.drawing,
      ...(run.events?.length ? { events: run.events } : {}),
    }
  } catch {
    return undefined
  }
}
