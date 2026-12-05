// The three materials from docs/DESIGN.md: paper (Sheet), screen (Device + Screen), studio (Studio).
// Plus the small parts that live on them: engraved labels, dot-matrix readouts and LED lenses.
import type { ComponentProps, ReactNode } from 'react'
import { LED_HEX } from '@/lib/leds'
import { cn } from '@/lib/utils'
import type { LedColor } from '../../../core/schema.js'

/** A sheet of paper lying on the page. Corner ticks like a sketch-page frame. */
export function Sheet({ className, children, ticks = true, ...rest }: ComponentProps<'div'> & { ticks?: boolean }) {
  return (
    <div className={cn('mat-sheet relative', className)} {...rest}>
      {ticks && <CornerTicks />}
      {children}
    </div>
  )
}

function CornerTicks() {
  const tick = 'pointer-events-none absolute size-3 border-ink/25'
  return (
    <>
      <span aria-hidden className={cn(tick, 'top-3 left-3 border-t border-l')} />
      <span aria-hidden className={cn(tick, 'top-3 right-3 border-t border-r')} />
      <span aria-hidden className={cn(tick, 'bottom-3 left-3 border-b border-l')} />
      <span aria-hidden className={cn(tick, 'right-3 bottom-3 border-r border-b')} />
    </>
  )
}

/** The aluminium device body. Holds a Screen and keys. */
export function Device({ className, children, ...rest }: ComponentProps<'div'>) {
  return (
    <div className={cn('mat-alu relative p-3', className)} {...rest}>
      {children}
    </div>
  )
}

/** Black glass set into the device. Corners are concentric with the body (22 − 12 bezel = 10). */
export function Screen({ className, children, ...rest }: ComponentProps<'div'>) {
  return (
    <div className={cn('mat-screen relative overflow-hidden rounded-[10px]', className)} {...rest}>
      {children}
    </div>
  )
}

/** The light grey sweep the 3D board stands in. */
export function Studio({ className, children, ...rest }: ComponentProps<'div'>) {
  return (
    <div className={cn('mat-studio relative overflow-hidden rounded-[10px]', className)} {...rest}>
      {children}
    </div>
  )
}

/** Small caps label, engraved into aluminium (or printed on the screen when `onScreen`). */
export function Engraved({ className, onScreen, ...rest }: ComponentProps<'span'> & { onScreen?: boolean }) {
  return <span className={cn('engraved', onScreen && 'text-screen-dim', className)} {...rest} />
}

/** A dot-matrix number with its unit and a label underneath. Real values only. */
export function Readout({
  value,
  unit,
  label,
  size = 'md',
  className,
}: {
  value: ReactNode
  unit?: string
  label: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}) {
  const text = { sm: 'text-[28px]', md: 'text-[44px]', lg: 'text-[72px]', xl: 'text-[120px]' }[size]
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <div className="flex items-baseline gap-1.5 leading-[0.8]">
        <span className={cn('font-dots font-bold whitespace-nowrap', text)}>
          <DotNumber value={value} />
        </span>
        {unit && <span className="font-mono text-xs text-screen-dim">{unit}</span>}
      </div>
      <Engraved onScreen>{label}</Engraved>
    </div>
  )
}

/**
 * Doto's full stop is a 2×2 dot block that reads as a "+" at display sizes, so a decimal point is drawn as one
 * round dot the size of the font's own dots.
 */
export function DotNumber({ value }: { value: ReactNode }) {
  if (typeof value !== 'string' && typeof value !== 'number') return <>{value}</>
  const parts = String(value).split('.')
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 && (
            <span
              aria-hidden
              className="mx-[0.05em] inline-block size-[0.11em] rounded-full bg-current align-baseline"
            />
          )}
          {i > 0 && <span className="sr-only">.</span>}
          {p}
        </span>
      ))}
    </>
  )
}

/** An LED lens: the light's colour behind a clear dome. `off` shows it dark. */
export function LedLens({ color, size = 14, off, className }: { color: LedColor; size?: number; off?: boolean; className?: string }) {
  const hex = LED_HEX[color]
  return (
    <span
      aria-hidden
      className={cn('inline-block shrink-0 rounded-full', className)}
      style={{
        width: size,
        height: size,
        backgroundColor: hex,
        backgroundImage: off
          ? `radial-gradient(circle at 35% 30%, rgb(255 255 255 / .35), transparent 45%), linear-gradient(rgb(0 0 0 / .45), rgb(0 0 0 / .45))`
          : `radial-gradient(circle at 35% 30%, rgb(255 255 255 / .85), transparent 38%), radial-gradient(circle at 50% 60%, transparent 40%, rgb(0 0 0 / .22) 100%)`,
        boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / .18), 0 1px 0 rgb(255 255 255 / .6)',
      }}
    />
  )
}
