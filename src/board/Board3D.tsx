// The 3D tab: the board framed large from the front-top, standing on the studio sweep (the viewer's canvas is
// transparent), with a key to turn it over and show the back (battery, resistors). Loaded lazily by BoardView: it
// pulls in three.js and the 3D viewer.
import { CadViewer } from '@tscircuit/3d-viewer'
import { FlipVertical2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { CircuitJson } from './build'
import { boardSizeMm, dressForViewer } from './dress'

export type BoardSide = 'front' | 'back'
type Vec3 = readonly [number, number, number]
type CameraController = { animateTo: (c: { position: Vec3; target?: Vec3; up?: Vec3; durationMs?: number }) => void }

/**
 * Camera tilt from straight above, and distance as a multiple of the board's longer side (fills ~80% of the view).
 * The viewer frames a tilted camera a little past its target, so the target sits LEAD × distance toward the camera
 * (measured 5 Dec: at 28° the board is centred with the target 0.15 × distance nearer).
 */
const TILT = (28 * Math.PI) / 180
const FIT = 0.8
const LEAD = 0.15
const MIN_FRAME_MM = 30

function viewFor(side: BoardSide, b: ReturnType<typeof boardSizeMm>) {
  // A small board (a drawn circuit can be 13 mm across) is framed as if 30 mm, so tall parts stay in view.
  const d = Math.max(b.width, b.height, MIN_FRAME_MM) * FIT
  const z = d * Math.cos(TILT)
  return {
    position: [b.cx, b.cy - d * Math.sin(TILT), side === 'front' ? z : -z] as Vec3,
    target: [b.cx, b.cy - d * LEAD, 0] as Vec3,
    up: [0, 0, 1] as Vec3,
  }
}

/**
 * The viewer draws its own chrome over the board: an orientation cube (a 120 px canvas in a z-index 95 box), a
 * version label, and its own loading lines ("Loading Manifold module...", "Loading 3D renderer..."). None belongs in
 * the studio, where the finished build figure stands in while it loads, so all are hidden by what they are.
 */
const VIEWER_CHROME = `
.napkin-3d div[style*="z-index: 95"] { display: none !important; }
.napkin-3d div[style*="-webkit-text-stroke"] { display: none !important; }
.napkin-3d div[style="padding: 1em;"], .napkin-3d div[role="status"]:not([class]) { visibility: hidden !important; }
`

type Props = { circuitJson: CircuitJson; side?: BoardSide; onSideChange?: (side: BoardSide) => void }

export default function Board3D({ circuitJson, side: sideProp, onSideChange }: Props) {
  const dressed = useMemo(() => dressForViewer(circuitJson), [circuitJson])
  const box = useMemo(() => boardSizeMm(circuitJson), [circuitJson])
  const [localSide, setLocalSide] = useState<BoardSide>('front')
  const side = sideProp ?? localSide

  const controller = useRef<CameraController | null>(null)
  const latest = useRef({ side, box })
  latest.current = { side, box }

  const frame = useCallback((durationMs: number) => {
    const { side, box } = latest.current
    controller.current?.animateTo({ ...viewFor(side, box), durationMs })
  }, [])

  // Stable callback: the viewer hands us its camera controller once it exists. Once the board is framed, the root
  // says so (data-framed), which is when the build figure under it may fade out (BoardView's Handoff).
  const [framed, setFramed] = useState(false)
  const onReady = useCallback(
    (c: CameraController | null) => {
      controller.current = c
      if (!c) return
      frame(1)
      requestAnimationFrame(() => setFramed(true))
    },
    [frame],
  )

  // Turn over smoothly when the side changes; reframe when a different board arrives.
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true
      return
    }
    frame(700)
  }, [side, box, frame])

  const flip = () => {
    const next: BoardSide = side === 'front' ? 'back' : 'front'
    setLocalSide(next)
    onSideChange?.(next)
  }

  return (
    <div className="napkin-3d relative size-full" data-framed={framed ? '' : undefined}>
      <style>{VIEWER_CHROME}</style>
      {/* A soft floor shadow under the board, so it stands on the sweep instead of floating. */}
      <div
        aria-hidden
        className="pointer-events-none absolute top-[64%] left-1/2 h-[24%] w-[58%] -translate-x-1/2 rounded-[50%] bg-ink/30 blur-[36px]"
      />
      <CadViewer circuitJson={dressed} autoRotateDisabled onCameraControllerReady={onReady} />
      <Button variant="outline" size="sm" className="absolute right-4 bottom-3" onClick={flip}>
        <FlipVertical2 /> {side === 'front' ? 'Show back' : 'Show front'}
      </Button>
    </div>
  )
}
