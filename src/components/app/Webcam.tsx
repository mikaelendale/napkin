// Live webcam capture for the Draw step: a viewfinder on black screen glass. Hold the card inside the frame, press
// Take photo (or Space).
// The preview can be mirrored like a selfie; the captured photo never is, so handwriting reads the right way round.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, FlipHorizontal2, RectangleHorizontal, RectangleVertical } from 'lucide-react'
import { Engraved } from '@/components/brand/materials'
import { Button } from '@/components/ui/button'
import { useElementSize } from '@/hooks/use-element-size'
import { useCamera } from '@/hooks/use-camera'
import { coverCrop, defaultMirror, fitWithin, frameRect, type CameraError } from '@/lib/camera-frame'
import { cn } from '@/lib/utils'

export type WebcamProps = {
  onCapture: (dataUrl: string) => void // JPEG data URL, <= 1280 px, same as an uploaded photo
  onCancel: () => void
}

const ERRORS: Record<CameraError, { title: string; body: string; retry: boolean }> = {
  none: { title: 'No camera found.', body: 'Plug one in, or upload a photo instead.', retry: true },
  denied: { title: 'Camera access is blocked.', body: "Allow the camera in your browser's address bar, then try again.", retry: true },
  busy: { title: 'The camera is in use by another app.', body: 'Close the other app, then try again.', retry: true },
  failed: { title: "The camera didn't start.", body: 'Try again, or upload a photo instead.', retry: true },
  unsupported: { title: "This browser can't use the camera here.", body: 'Upload a photo instead.', retry: false },
}

const MIRROR_KEY = 'napkin.camera.mirror.'

function savedMirror(deviceId: string | undefined, label: string): boolean {
  try {
    const v = deviceId ? localStorage.getItem(MIRROR_KEY + deviceId) : null
    if (v === '1' || v === '0') return v === '1'
  } catch {
    // ignore
  }
  return defaultMirror(label)
}

export function Webcam({ onCapture, onCancel }: WebcamProps) {
  const cam = useCamera()
  const videoRef = useRef<HTMLVideoElement>(null)
  const [previewRef, display] = useElementSize<HTMLDivElement>()
  const [readyStream, setReadyStream] = useState<MediaStream>()
  const [landscape, setLandscape] = useState(true)
  const [mirrorChoice, setMirrorChoice] = useState<{ device?: string; on: boolean }>()
  const [flash, setFlash] = useState(0)

  const ready = Boolean(cam.stream) && readyStream === cam.stream
  const label = cam.devices.find((d) => d.id === cam.deviceId)?.label ?? ''
  const mirrored = mirrorChoice && mirrorChoice.device === cam.deviceId ? mirrorChoice.on : savedMirror(cam.deviceId, label)

  // Attach the stream to the video element.
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.srcObject = cam.stream ?? null
    if (cam.stream) void v.play().catch(() => undefined)
  }, [cam.stream])

  const frame = display.width > 0 ? frameRect(display, landscape, Math.max(16, Math.min(display.width, display.height) * 0.06)) : undefined

  const capture = useCallback(() => {
    const v = videoRef.current
    if (!v || !ready || !frame || !v.videoWidth) return
    const crop = coverCrop(display, { width: v.videoWidth, height: v.videoHeight }, frame, mirrored)
    if (crop.width < 8 || crop.height < 8) return
    const out = fitWithin(crop, 1280)
    const canvas = document.createElement('canvas')
    canvas.width = out.width
    canvas.height = out.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(v, crop.x, crop.y, crop.width, crop.height, 0, 0, out.width, out.height)
    setFlash((n) => n + 1)
    onCapture(canvas.toDataURL('image/jpeg', 0.92))
  }, [display, frame, mirrored, onCapture, ready])

  // Space captures, Escape cancels. Buttons and the picker keep their own keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && t.closest('button, select, input, textarea, [contenteditable]')) return
      if (e.code === 'Space') {
        e.preventDefault()
        capture()
      } else if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [capture, onCancel])

  function toggleMirror() {
    const on = !mirrored
    setMirrorChoice({ device: cam.deviceId, on })
    try {
      if (cam.deviceId) localStorage.setItem(MIRROR_KEY + cam.deviceId, on ? '1' : '0')
    } catch {
      // ignore
    }
  }

  const err = cam.error ? ERRORS[cam.error] : undefined

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Engraved>Camera</Engraved>
        <Engraved className="hidden sm:inline">Space takes the photo · Esc cancels</Engraved>
      </div>

      {/* The viewfinder: black screen glass, the live picture, and a frame with corner marks for the card. */}
      <div
        ref={previewRef}
        className="mat-screen relative min-h-[320px] flex-1 overflow-hidden rounded-[10px] md:min-h-0"
        aria-label="Camera preview"
      >
        <video
          ref={videoRef}
          muted
          playsInline
          onLoadedMetadata={() => setReadyStream(cam.stream)}
          onPlaying={() => setReadyStream(cam.stream)}
          className={cn('absolute inset-0 size-full object-cover transition-opacity duration-300', ready ? 'opacity-100' : 'opacity-0')}
          style={{ transform: mirrored ? 'scaleX(-1)' : undefined }}
        />

        {frame && !err && (
          <div
            className="pointer-events-none absolute rounded-[6px]"
            style={{
              left: frame.x,
              top: frame.y,
              width: frame.width,
              height: frame.height,
              // A faint edge plus a dimmed room outside the frame, so the card's place reads on any background.
              boxShadow: 'inset 0 0 0 1px rgb(255 255 255 / 0.35), 0 0 0 9999px rgb(0 0 0 / 0.5)',
            }}
          >
            <FrameCorners />
          </div>
        )}

        {!err && (
          <p className="pointer-events-none absolute inset-x-0 top-3 text-center font-mono text-xs tracking-[0.04em] text-screen-fg/90">
            {ready ? 'Hold the card inside the frame' : 'Starting camera…'}
          </p>
        )}

        {err && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <CameraOff className="size-8 text-screen-dim" strokeWidth={1.5} />
            <div className="space-y-1.5">
              <p className="text-[17px] font-medium text-screen-fg">{err.title}</p>
              <p className="text-sm text-screen-dim">{err.body}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {err.retry && (
                <Button size="sm" variant="secondary" onClick={cam.retry}>
                  Try again
                </Button>
              )}
              <Button size="sm" variant="ghost" className="text-screen-fg hover:bg-white/10 active:bg-white/15" onClick={onCancel}>
                Upload a photo instead
              </Button>
            </div>
          </div>
        )}

        {flash > 0 && (
          <div key={flash} className="animate-out fade-out fill-mode-forwards pointer-events-none absolute inset-0 bg-white duration-300" />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" onClick={capture} disabled={!ready || Boolean(err)}>
          <Camera /> Take photo
        </Button>
        <Button size="lg" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <div className="ml-auto flex items-center gap-1.5">
          {cam.devices.length > 1 && (
            <select
              aria-label="Camera"
              value={cam.deviceId ?? ''}
              onChange={(e) => cam.choose(e.target.value)}
              className="key-alu h-8 max-w-48 truncate rounded-[8px] px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-blue/40"
            >
              {cam.devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          )}
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => setLandscape((l) => !l)}
            aria-label={landscape ? 'Tall card' : 'Wide card'}
            title={landscape ? 'Tall card' : 'Wide card'}
          >
            {landscape ? <RectangleVertical /> : <RectangleHorizontal />}
          </Button>
          <Button variant="outline" size="icon-sm" onClick={toggleMirror} aria-label="Mirror preview" aria-pressed={mirrored} title="Mirror preview">
            <FlipHorizontal2 />
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Viewfinder corner marks around the card frame. */
function FrameCorners() {
  const corner = 'absolute size-6 border-white'
  return (
    <>
      <span aria-hidden className={cn(corner, '-top-px -left-px rounded-tl-[6px] border-t-[2.5px] border-l-[2.5px]')} />
      <span aria-hidden className={cn(corner, '-top-px -right-px rounded-tr-[6px] border-t-[2.5px] border-r-[2.5px]')} />
      <span aria-hidden className={cn(corner, '-bottom-px -left-px rounded-bl-[6px] border-b-[2.5px] border-l-[2.5px]')} />
      <span aria-hidden className={cn(corner, '-right-px -bottom-px rounded-br-[6px] border-r-[2.5px] border-b-[2.5px]')} />
    </>
  )
}
