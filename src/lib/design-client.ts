// Calls /api/design and yields DesignEvents as they stream in (NDJSON).
import type { DesignEvent, DesignInput } from '../../core/designer.js'

export async function* streamDesign(input: DesignInput, signal?: AbortSignal): AsyncIterable<DesignEvent> {
  const res = await fetch('/api/design', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  })
  if (!res.ok || !res.body) throw new Error(`design failed: HTTP ${res.status}`)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += value
    let nl
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (line) yield JSON.parse(line) as DesignEvent
    }
  }
}

/** Resize a photo to <= maxSide px and return a JPEG data URL (keeps requests under Vercel's 4.5 MB body limit). */
export async function photoToDataUrl(file: Blob, maxSide = 1280): Promise<string> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const canvas = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale))
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  return new Promise((resolve) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.readAsDataURL(blob)
  })
}
