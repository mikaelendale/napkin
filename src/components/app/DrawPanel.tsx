// Draw state, left card: drop or upload a photo, hold a card up to the camera, or pick a sample.
import { useState } from 'react'
import { Camera, History, ImageUp } from 'lucide-react'
import { Webcam } from '@/components/app/Webcam'
import { Button } from '@/components/ui/button'
import { SAMPLES, type Sample } from '@/lib/samples'
import { cn } from '@/lib/utils'

type Props = {
  onUpload: () => void
  onFile: (file: File) => void
  onSample: (sample: Sample) => void
  loading?: string // sample id being loaded
  onReplay?: () => void // shown when a last good run is saved
}

export function DrawPanel({ onUpload, onFile, onSample, loading, onReplay }: Props) {
  const [over, setOver] = useState(false)
  const [camera, setCamera] = useState(false)

  async function onCapture(dataUrl: string) {
    // The camera stays open until the photo is accepted (the Draw step then unmounts and stops it),
    // so a photo the app rejects can be retaken straight away.
    const blob = await (await fetch(dataUrl)).blob()
    onFile(new File([blob], 'camera.jpg', { type: 'image/jpeg' }))
  }

  if (camera) return <Webcam onCapture={(url) => void onCapture(url)} onCancel={() => setCamera(false)} />

  return (
    <div className="flex h-full min-h-0 flex-col gap-5">
      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col items-center justify-center gap-4 rounded-lg border-2 border-dashed p-6 text-center transition-colors',
          over ? 'border-foreground/40 bg-muted' : 'border-border',
        )}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          const file = e.dataTransfer.files[0]
          if (file) onFile(file)
        }}
      >
        <ImageUp className="text-muted-foreground size-9" strokeWidth={1.5} />
        <div className="space-y-1">
          <p className="text-base font-medium">Drop a photo of your drawing</p>
          <p className="text-muted-foreground text-sm">Hold the card flat, in good light, filling the frame.</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="lg" onClick={onUpload}>
            Upload photo
          </Button>
          <Button size="lg" variant="outline" onClick={() => setCamera(true)}>
            <Camera /> Use camera
          </Button>
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground text-sm">Or try a sample</p>
          {onReplay && (
            <Button variant="ghost" size="sm" onClick={onReplay} className="text-muted-foreground -my-1">
              <History /> Replay last good run
            </Button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-3">
          {SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSample(s)}
              disabled={Boolean(loading)}
              className="group hover:bg-muted focus-visible:ring-ring/50 flex items-center gap-3 rounded-lg border p-2 text-left transition-colors outline-none focus-visible:ring-[3px] disabled:opacity-60"
            >
              <img src={s.url} alt="" className="size-14 shrink-0 rounded-md border bg-white object-contain" />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{loading === s.id ? 'Loading…' : s.label}</span>
                <span className="text-muted-foreground block truncate text-xs">{s.note}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
