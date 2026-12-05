// "Drawings": every drawing kept in this browser, newest first. Each row is the photo, its name, when you last worked
// on it and its lights; click to reopen it as it was, or delete it (with Undo). A slip of paper over the page, like
// the other popovers.
import { useState } from 'react'
import { History as HistoryIcon, Trash2 } from 'lucide-react'
import { Mascot } from '@/components/brand/Mascot'
import { Engraved, LedLens } from '@/components/brand/materials'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { relativeTime, type SessionMeta } from '@/lib/sessions'
import { cn } from '@/lib/utils'

type Props = {
  sessions: SessionMeta[]
  /** The session on screen. */
  currentId?: string
  onOpen: (id: string) => void
  onDelete: (meta: SessionMeta) => void
  /** Called when the list opens, to refresh it. */
  onShow?: () => void
}

export function History({ sessions, currentId, onOpen, onDelete, onShow }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) onShow?.()
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" aria-label="Your drawings" aria-pressed={open || undefined}>
          <HistoryIcon /> <span className="hidden sm:inline">Drawings</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <div className="flex items-baseline justify-between px-4 pt-4 pb-2.5">
          <Engraved className="text-ink/60">Your drawings</Engraved>
          {sessions.length > 0 && <span className="font-mono text-[11px] text-ink/45 tabular-nums">{sessions.length}</span>}
        </div>

        {sessions.length === 0 ? (
          <div className="grid justify-items-center gap-2 px-6 pt-4 pb-7 text-center">
            <Mascot size={40} />
            <p className="mt-1 text-[15px] font-medium">No drawings yet</p>
            <p className="max-w-[16rem] text-[13px] leading-snug text-ink/55">Read a photo and it stays here, so you can come back to it.</p>
          </div>
        ) : (
          <ul className="grid max-h-[min(26rem,60svh)] gap-0.5 overflow-y-auto overscroll-contain px-1.5 pb-1.5 [scrollbar-width:thin]">
            {sessions.map((s) => (
              <Row
                key={s.id}
                meta={s}
                current={s.id === currentId}
                onOpen={() => {
                  setOpen(false)
                  if (s.id !== currentId) onOpen(s.id)
                }}
                onDelete={() => onDelete(s)}
              />
            ))}
          </ul>
        )}

        <div className="border-t border-ink/10 px-4 py-2.5">
          <Engraved className="text-ink/45">Kept in this browser only</Engraved>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function Row({ meta, current, onOpen, onDelete }: { meta: SessionMeta; current: boolean; onOpen: () => void; onDelete: () => void }) {
  const lights = meta.colors.length
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={onOpen}
        aria-current={current || undefined}
        className={cn(
          'grid w-full grid-cols-[3rem_minmax(0,1fr)] items-center gap-3 rounded-[8px] py-2 pr-11 pl-2 text-left outline-none',
          'transition-colors duration-100 hover:bg-ink/[0.045] focus-visible:ring-2 focus-visible:ring-blue/60 active:bg-ink/[0.07]',
          current && 'bg-ink/[0.06] hover:bg-ink/[0.06]',
        )}
      >
        <span className="relative size-12 overflow-hidden rounded-[5px] bg-paper shadow-[0_0_0_1px_rgb(23_23_23/0.1),0_1px_2px_rgb(23_23_23/0.08)]">
          {meta.thumb && <img src={meta.thumb} alt="" className="size-full object-cover" loading="lazy" />}
        </span>
        <span className="grid min-w-0 gap-1">
          <span className="truncate text-[14px] leading-tight font-medium">{meta.title}</span>
          <span className="flex min-w-0 items-center gap-2 text-xs leading-none text-ink/55">
            {lights > 0 && (
              <span className="flex shrink-0 gap-[3px]" aria-label={`${lights} ${lights === 1 ? 'light' : 'lights'}`}>
                {meta.colors.slice(0, 6).map((c, i) => (
                  <LedLens key={i} color={c} size={8} />
                ))}
              </span>
            )}
            <span className="truncate">
              {current ? 'On screen' : relativeTime(meta.updatedAt)}
              {meta.stage !== 'board' && <span className="text-ink/40"> · not built</span>}
            </span>
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Delete ${meta.title}`}
        className={cn(
          // Centred with a margin, not a translate: the pressed key's 1 px translate would replace it and jump the key away.
          'absolute top-1/2 right-2 -mt-4 grid size-8 place-items-center rounded-[7px] text-ink/45 outline-none',
          'opacity-0 transition-[opacity,background-color,color] duration-100 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
          'hover:bg-ink/[0.07] hover:text-ink focus-visible:ring-2 focus-visible:ring-blue/60 active:translate-y-px',
        )}
      >
        <Trash2 className="size-4" strokeWidth={1.75} />
      </button>
    </li>
  )
}
