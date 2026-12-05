// The build as a console on the device screen: one row per builder stage (a live dot on the current one, a check on
// finished ones, times on the right), and the real tscircuit code rolling past under "Writing the circuit" until
// routing starts (a cold builder spends seconds fetching footprints right after the code is written).
import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import type { BuildEntry } from '@/hooks/use-napkin'
import { cn } from '@/lib/utils'

const reduceMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

type ConsoleProps = { entries: BuildEntry[]; code?: string; live: boolean; roll?: boolean; className?: string }

/** The builder's rows, newest at the bottom. With `roll`, the code rolls past under "Writing the circuit". */
export function BuildConsole({ entries, code, live, roll, className }: ConsoleProps) {
  return (
    <ol className={cn('grid gap-1 font-mono text-[12px] leading-[18px]', className)} aria-live="polite" aria-relevant="additions">
      {entries.map((e, i) => {
        const current = live && !e.done && i === entries.length - 1
        return (
          <li key={`${e.id}-${i}`} className="animate-in fade-in duration-150">
            <div className="flex items-baseline gap-2.5">
              <span className="flex w-3 shrink-0 justify-center self-center">
                {current ? (
                  <span className="size-1.5 animate-pulse rounded-full bg-blue" aria-label="Working" />
                ) : (
                  <Check className="size-3 text-screen-dim" aria-label="Done" />
                )}
              </span>
              <span className={cn('min-w-0 flex-1 truncate', current ? 'text-screen-fg' : 'text-screen-dim')}>
                {e.label}
                {e.detail && <span className="text-screen-dim"> · {e.detail}</span>}
              </span>
              <span className="shrink-0 text-screen-dim/70 tabular-nums">{(e.at / 1000).toFixed(1)}</span>
            </div>
            {roll && e.id === 'code' && code && <CodeRoll code={code} />}
          </li>
        )
      })}
    </ol>
  )
}

const WINDOW = 6

/** The real tscircuit source scrolling past, a few lines a frame, six lines visible. Still under reduced motion. */
function CodeRoll({ code }: { code: string }) {
  const lines = code.split('\n').filter((l) => l.trim())
  const [top, setTop] = useState(0)
  useEffect(() => {
    if (reduceMotion() || lines.length <= WINDOW) return
    let raf = requestAnimationFrame(function tick() {
      setTop((t) => (t + 1) % lines.length)
      raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [lines.length])
  const shown = Array.from({ length: Math.min(WINDOW, lines.length) }, (_, i) => lines[(top + i) % lines.length])
  return (
    <pre
      aria-hidden
      className="my-1 ml-5 h-[84px] overflow-hidden text-[10.5px] leading-[14px] text-screen-dim [mask-image:linear-gradient(to_bottom,transparent,black_20%,black_80%,transparent)]"
    >
      {shown.map((l, i) => (
        <div key={i} className={cn('truncate', i === WINDOW - 2 && 'text-screen-fg/80')}>
          {l.trim()}
        </div>
      ))}
    </pre>
  )
}
