// The page's flow: Draw -> Understand -> Board. One photo at a time; a new photo cancels the old run.
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { buildWithRetry } from '../../core/compile.js'
import type { IntentSpec } from '../../core/schema.js'
import { preloadBoardViews } from '@/board/BoardView'
import { buildBoard, isSuperseded, warmUpBuilder, type BuildResult as BoardBuild } from '@/board/build'
import { streamDesign } from '@/lib/design-client'
import type { Photo } from '@/lib/photo'

export type Stage = 'draw' | 'understand' | 'board'

export type Step = { label: string; at: number } // at = ms since the agent started

export type Board = {
  circuitJson: unknown[]
  errors: string[]
  stats: { leds: number; groups: number; currentMa: number; widthMm: number; heightMm: number }
  tries: number
  scale: number
  ms: number
}

export type NapkinState = {
  stage: Stage
  photo?: Photo
  steps: Step[]
  thinking: boolean
  spec?: IntentSpec
  agentMs?: number
  agentError?: string
  building: boolean
  board?: Board
  buildError?: string
}

const initial: NapkinState = { stage: 'draw', steps: [], thinking: false, building: false }

export function useNapkin() {
  const [state, setState] = useState<NapkinState>(initial)
  const abortRef = useRef<AbortController | null>(null)
  const runRef = useRef(0)
  // Callbacks read the latest state here, so they don't re-create on every streamed step.
  const stateRef = useRef(state)
  useLayoutEffect(() => {
    stateRef.current = state
  })

  const patch = useCallback((p: Partial<NapkinState>) => setState((s) => ({ ...s, ...p })), [])

  const design = useCallback(
    async (photo: Photo) => {
      abortRef.current?.abort()
      const ac = new AbortController()
      abortRef.current = ac
      const run = ++runRef.current
      const live = () => run === runRef.current
      const t0 = performance.now()
      setState({ ...initial, stage: 'understand', photo, thinking: true })
      try {
        for await (const e of streamDesign({ image: photo.src }, ac.signal)) {
          if (!live()) return
          const at = Math.round(performance.now() - t0)
          if (e.type === 'step') setState((s) => ({ ...s, steps: [...s.steps, { label: e.label, at }] }))
          else if (e.type === 'done') setState((s) => ({ ...s, spec: e.spec, agentMs: at, thinking: false }))
          else if (e.type === 'error') setState((s) => ({ ...s, agentError: e.message, thinking: false }))
        }
        if (live()) setState((s) => (s.thinking ? { ...s, thinking: false, agentError: s.spec ? undefined : 'The agent stopped without a design.' } : s))
      } catch (err) {
        if (!live() || ac.signal.aborted) return
        patch({ thinking: false, agentError: err instanceof Error ? err.message : String(err) })
      }
    },
    [patch],
  )

  /** A photo was chosen (upload or sample): warm the builder and the viewers, then ask the agent. */
  const choosePhoto = useCallback(
    (photo: Photo) => {
      warmUpBuilder()
      preloadBoardViews()
      void design(photo)
    },
    [design],
  )

  const retry = useCallback(() => {
    const photo = stateRef.current.photo
    if (photo) void design(photo)
  }, [design])

  const buildIt = useCallback(async () => {
    const { spec, photo } = stateRef.current
    if (!spec || !photo) return
    const run = runRef.current
    patch({ stage: 'board', building: true, buildError: undefined })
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
      if (run !== runRef.current) return
      const errors = [...new Set([...lastThrown, ...result.errors.map((e) => e.message)])]
      patch({
        building: false,
        board: {
          circuitJson: result.circuitJson,
          errors,
          stats: result.stats,
          tries: result.tries,
          scale: result.scale,
          ms: Math.round(performance.now() - t0),
        },
      })
    } catch (err) {
      if (isSuperseded(err) || run !== runRef.current) return
      patch({ building: false, buildError: err instanceof Error ? err.message : String(err) })
    }
  }, [patch])

  const reset = useCallback(() => {
    abortRef.current?.abort()
    runRef.current++
    setState(initial)
  }, [])

  return { state, choosePhoto, retry, buildIt, reset }
}
