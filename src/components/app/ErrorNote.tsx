// A failure in plain words, plus one action.
import { RotateCcw, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Friendly } from '@/lib/errors'
import { cn } from '@/lib/utils'

type Props = { error: Friendly; onAction: () => void; onUpload?: () => void; className?: string }

export function ErrorNote({ error, onAction, onUpload, className }: Props) {
  const upload = error.action.startsWith('Upload') && onUpload
  return (
    <div role="alert" className={cn('animate-in fade-in space-y-2.5 rounded-lg border p-4 duration-300', className)}>
      <p className="text-sm font-medium">{error.message}</p>
      {error.detail && <p className="text-muted-foreground line-clamp-3 text-xs break-words">{error.detail}</p>}
      <Button variant="outline" size="sm" onClick={upload ? onUpload : onAction}>
        {upload ? <Upload /> : <RotateCcw />} {error.action}
      </Button>
    </div>
  )
}
