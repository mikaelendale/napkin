// The 3D tab: the board framed large from the front-top, with a button to turn it over and show the back
// (battery, resistors). Loaded lazily by BoardView: it pulls in three.js and the 3D viewer.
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

function viewFor(side: BoardSide, b: ReturnType<typeof boardSizeMm>) {
  const d = Math.max(b.width, b.height) * FIT
  const z = d * Math.cos(TILT)
  return {
    position: [b.cx, b.cy - d * Math.sin(TILT), side === 'front' ? z : -z] as Vec3,
    target: [b.cx, b.cy - d * LEAD, 0] as Vec3,
    up: [0, 0, 1] as Vec3,
  }
}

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

  // Stable callback: the viewer hands us its camera controller once it exists.
  const onReady = useCallback(
    (c: CameraController | null) => {
      controller.current = c
      if (c) frame(1)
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
    <div className="relative size-full">
      <CadViewer circuitJson={dressed} autoRotateDisabled onCameraControllerReady={onReady} />
      <Button variant="outline" size="sm" className="bg-background/90 absolute right-3 bottom-3" onClick={flip}>
        <FlipVertical2 /> {side === 'front' ? 'Show back' : 'Show front'}
      </Button>
    </div>
  )
}
