// Draw step, left: the paper sheet. A big invitation, Upload / Use camera, the samples, and the whole sheet takes a
// dropped photo (docs/DESIGN.md, reference: /?dev=look&stage=draw).
import { useState, type DragEvent } from 'react'
import { Camera, History, Upload } from 'lucide-react'
import { Webcam } from '@/components/app/Webcam'
import { Engraved } from '@/components/brand/materials'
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

  const onDragOver = (e: DragEvent) => {
    e.preventDefault()
    if (!over) setOver(true)
  }
  // Leaving for a child element is not leaving the sheet.
  const onDragLeave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const file = e.dataTransfer.files[0]
    if (file) onFile(file)
  }

  return (
    // The negative margin cancels the sheet's padding, so the whole sheet is the drop target.
    <div
      className="relative -m-6 flex min-h-0 flex-1 flex-col p-6 sm:p-8 md:-m-8 md:p-10 lg:p-12"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <Engraved>Your drawing</Engraved>

      <div className="flex flex-1 flex-col justify-center gap-6 py-8 [@media(min-height:800px)]:gap-7">
        <h1 className="max-w-[11ch] text-[52px] leading-[0.95] font-medium tracking-[-0.045em] text-balance sm:text-[64px] lg:text-[88px] [@media(max-height:760px)]:lg:text-[72px]">
          Draw it on a napkin.
        </h1>
        <p className="text-muted-foreground max-w-[44ch] text-base leading-relaxed">
          Sketch a shape and write what should light up, like “eyes glow red, press the nose”. Take a photo, and Napkin turns it into a
          circuit board you can order.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <Button size="lg" onClick={onUpload} className="w-full sm:w-auto">
            <Upload /> Upload photo
          </Button>
          <Button size="lg" variant="outline" onClick={() => setCamera(true)} className="w-full sm:w-auto">
            <Camera /> Use camera
          </Button>
          <span className="text-muted-foreground text-sm">or drop or paste a photo anywhere</span>
        </div>
      </div>

      <div className="@container flex flex-col gap-3">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <Engraved>Or try one of ours</Engraved>
          {onReplay && (
            <Button variant="ghost" size="sm" onClick={onReplay} className="text-ink/60 -my-1 -mr-2">
              <History /> Replay last good run
            </Button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2.5 @md:gap-3">
          {SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSample(s)}
              disabled={Boolean(loading)}
              aria-label={`Try the ${s.label.toLowerCase()} sample: ${s.note}`}
              className={cn(
                'flex flex-col items-start gap-2 rounded-[6px] border border-ink/10 bg-white/60 p-2 text-left transition-colors outline-none @md:flex-row @md:items-center @md:gap-3',
                'hover:border-ink/25 focus-visible:border-blue focus-visible:ring-2 focus-visible:ring-blue/30 disabled:opacity-60',
                loading === s.id && 'border-blue/50 disabled:opacity-100',
              )}
            >
              <img
                src={s.url}
                alt=""
                className="aspect-square w-full shrink-0 rounded-[3px] bg-white object-cover mix-blend-multiply @md:size-14 @md:w-auto"
              />
              <span className="min-w-0 max-w-full">
                <span className="block text-sm font-medium">{loading === s.id ? 'Loading…' : s.label}</span>
                <span className="text-muted-foreground block truncate text-xs">{s.note}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {over && (
        <div
          aria-hidden
          className="animate-in fade-in pointer-events-none absolute inset-3 grid place-items-center rounded-[4px] border-2 border-dashed border-blue/70 bg-sheet/[0.97] duration-150"
        >
          <p className="text-blue text-[28px] font-medium tracking-[-0.02em]">Drop to use this photo</p>
        </div>
      )}
    </div>
  )
}
