// "Download files": the fabrication zip for the current board (Gerbers, drill, BOM, CPL, source). See src/lib/export.ts.
// The Board step's one blue key.
import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

export type DownloadButtonProps = {
  circuitJson: unknown[] // the built board
  code: string // tscircuit index.tsx source
  name: string // file name stem, e.g. "napkin-cat-badge"
  disabled?: boolean
  className?: string
}

export function DownloadButton({ circuitJson, code, name, disabled, className }: DownloadButtonProps) {
  const [busy, setBusy] = useState(false)

  async function download() {
    setBusy(true)
    try {
      // Loaded on click: the Gerber writer stays out of the first page load.
      const { makeFabZip, safeName } = await import('@/lib/export')
      const file = `${safeName(name)}.zip`
      const blob = await makeFabZip(circuitJson, { code, name })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = file
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      toast.success(`Downloaded ${file}`)
    } catch (err) {
      console.error('Download files failed', err)
      toast.error("Couldn't make the files. Build the board again, then try once more.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button className={className} disabled={disabled || busy || circuitJson.length === 0} onClick={download} aria-busy={busy}>
      {busy ? <Loader2 className="animate-spin" /> : <Download />} {busy ? 'Making the files…' : 'Download files'}
    </Button>
  )
}
