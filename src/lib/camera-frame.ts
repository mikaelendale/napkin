// Pure camera helpers: the dashed card frame, mapping it to video pixels under object-fit: cover, and plain error cases.
// No DOM types here, so Node tests can import it (tests/camera.test.ts).

export type Size = { width: number; height: number }
export type Rect = { x: number; y: number; width: number; height: number }

/** A5 card: 210 x 148 mm. */
export const CARD_ASPECT = 210 / 148

/**
 * The dashed frame: the largest rect of the card's aspect that fits inside the container minus a margin
 * on every side, centred. `landscape` picks 210 x 148 (wide) or 148 x 210 (tall).
 */
export function frameRect(container: Size, landscape: boolean, margin = 24): Rect {
  const aspect = landscape ? CARD_ASPECT : 1 / CARD_ASPECT
  const maxW = Math.max(0, container.width - 2 * margin)
  const maxH = Math.max(0, container.height - 2 * margin)
  let width = maxW
  let height = width / aspect
  if (height > maxH) {
    height = maxH
    width = height * aspect
  }
  return { x: (container.width - width) / 2, y: (container.height - height) / 2, width, height }
}

/**
 * Map a rect drawn over the displayed video to video pixels.
 * The video fills `display` with object-fit: cover (scaled up by max ratio, centred, overflow cropped).
 * If the preview is mirrored (CSS scaleX(-1)), the rect the user sees maps to the other side of the
 * unmirrored frame, so the captured crop matches what was inside the dashed frame, read the right way round.
 */
export function coverCrop(display: Size, video: Size, rect: Rect, mirrored: boolean): Rect {
  const scale = Math.max(display.width / video.width, display.height / video.height)
  const offX = (display.width - video.width * scale) / 2
  const offY = (display.height - video.height * scale) / 2
  const left = mirrored ? display.width - rect.x - rect.width : rect.x
  let x = (left - offX) / scale
  let y = (rect.y - offY) / scale
  let width = rect.width / scale
  let height = rect.height / scale
  // Clamp to the video (a frame never leaves the display, but rounding can).
  const x2 = Math.min(video.width, x + width)
  const y2 = Math.min(video.height, y + height)
  x = Math.max(0, x)
  y = Math.max(0, y)
  width = Math.max(0, x2 - x)
  height = Math.max(0, y2 - y)
  return { x, y, width, height }
}

/** Scale a size down so its longer side is at most `max` (never up). */
export function fitWithin(size: Size, max = 1280): Size {
  const k = Math.min(1, max / Math.max(size.width, size.height))
  return { width: Math.max(1, Math.round(size.width * k)), height: Math.max(1, Math.round(size.height * k)) }
}

/**
 * Whether to mirror the preview by default. A laptop webcam faces you, so a selfie mirror makes moving the
 * card feel natural. A phone or rear camera looks away from you, so its preview stays as the camera sees it.
 */
export function defaultMirror(label: string): boolean {
  return !/phone|back|rear|environment|world/i.test(label)
}

export type CameraError = 'none' | 'denied' | 'busy' | 'failed' | 'unsupported'

/** Map a getUserMedia failure to one of a few plain cases. */
export function cameraErrorKind(err: unknown): CameraError {
  const name = err instanceof Error || (typeof err === 'object' && err && 'name' in err) ? String((err as { name: string }).name) : ''
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'none'
  if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') return 'busy'
  if (name === 'NotSupportedError') return 'unsupported' // insecure page (http on a LAN address) or no media support
  return 'failed'
}
