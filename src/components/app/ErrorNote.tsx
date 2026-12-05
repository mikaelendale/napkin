// A failure in plain words, plus one action key. onScreen: white on the black screen with a key set into it;
// default: ink on paper with an aluminium key.
import { RotateCcw, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Friendly } from '@/lib/errors'
import { cn } from '@/lib/utils'

type Props = { error: Friendly; onAction: () => void; onUpload?: () => void; className?: string; onScreen?: boolean }

export function ErrorNote({ error, onAction, onUpload, className, onScreen }: Props) {
  const upload = error.action.startsWith('Upload') && onUpload
  return (
    <div role="alert" className={cn('animate-in fade-in grid justify-items-start gap-3 duration-300', className)}>
      <p className={cn('max-w-[48ch] font-medium text-balance', onScreen ? 'text-[22px] leading-[1.15] tracking-[-0.02em] text-screen-fg md:text-[26px]' : 'text-sm text-ink')}>
        {error.message}
      </p>
      {error.detail && (
        <p className={cn('line-clamp-3 max-w-[60ch] font-mono text-xs break-words', onScreen ? 'text-screen-dim' : 'text-muted-foreground')}>
          {error.detail}
        </p>
      )}
      <Button variant={onScreen ? 'secondary' : 'outline'} size="sm" onClick={upload ? onUpload : onAction}>
        {upload ? <Upload /> : <RotateCcw />} {error.action}
      </Button>
    </div>
  )
}
