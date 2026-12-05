// The drawing with the agent's landmark boxes on top.
// Boxes are [ymin, xmin, ymax, xmax] in 0 to 1000 on the photo, drawn as percentages of a wrapper that is
// exactly the size of the rendered <img>, so they stay aligned at any width.
// Plan rule: greys only. The one colour is the LED dot.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { LED_HEX } from '@/lib/leds'
import { cn } from '@/lib/utils'
import type { Box2D, IntentSpec } from '../../core/schema.js'

export type PhotoOverlayProps = {
  src: string // data URL or URL of the photo
  spec?: IntentSpec // boxes to draw; none while the agent is still reading
  reveal?: boolean // fade the boxes in one by one (first time a spec arrives)
  selected?: string // landmark id to emphasise
  onLandmarkClick?: (id: string) => void
  /** Which boxes react to clicks (default: all, when onLandmarkClick is set). */
  isClickable?: (id: string) => boolean
  /** A popover anchored to one box: the confirm-step editor. */
  menuFor?: string
  menu?: ReactNode
  onMenuOpenChange?: (open: boolean) => void
  className?: string
}

const REVEAL_STEP_MS = 120

const pct = (v: number) => `${v / 10}%`

function boxStyle([ymin, xmin, ymax, xmax]: Box2D): CSSProperties {
  return { top: pct(ymin), left: pct(xmin), width: pct(Math.max(0, xmax - xmin)), height: pct(Math.max(0, ymax - ymin)) }
}

function centerStyle([ymin, xmin, ymax, xmax]: Box2D): CSSProperties {
  return { top: pct((ymin + ymax) / 2), left: pct((xmin + xmax) / 2) }
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export function PhotoOverlay({
  src,
  spec,
  reveal = false,
  selected,
  onLandmarkClick,
  isClickable,
  menuFor,
  menu,
  onMenuOpenChange,
  className,
}: PhotoOverlayProps) {
  // Shape box first, then landmarks in spec order.
  const total = spec ? spec.landmarks.length + 1 : 0
  const [shown, setShown] = useState(Infinity)
  const revealedFor = useRef<string | null>(null)

  // Layout effect: hide the boxes before the first paint so they don't flash in and then fade.
  useLayoutEffect(() => {
    if (!spec || !reveal || prefersReducedMotion() || revealedFor.current === src) {
      setShown(Infinity)
      return
    }
    // Reveal once per photo: a later edit to the same photo shows its boxes straight away.
    // The photo is marked revealed only when the reveal finishes, so an interrupted run (or React's
    // dev double-run of effects) starts it again instead of skipping it.
    setShown(0)
    let n = 0
    const timer = window.setInterval(() => {
      n += 1
      setShown(n)
      if (n >= total) {
        window.clearInterval(timer)
        revealedFor.current = src
      }
    }, REVEAL_STEP_MS)
    return () => window.clearInterval(timer)
  }, [spec, reveal, src, total])

  const lightAt = new Map(spec?.lights.map((l) => [l.at, l.color]) ?? [])
  const controlAt = new Map(
    spec?.groups.filter((g) => g.control_at).map((g) => [g.control_at!, g.trigger === 'toggle' ? 'switch' : 'press']) ?? [],
  )
  const canClick = (id: string) => Boolean(onLandmarkClick) && (isClickable?.(id) ?? true)

  return (
    <div className={cn('relative inline-block max-w-full align-top', className)}>
      <img
        src={src}
        alt="Your drawing"
        draggable={false}
        className="block h-auto max-h-[inherit] w-auto max-w-full rounded-[inherit] select-none"
      />

      {spec && (
        <div className="pointer-events-none absolute inset-0">
          {/* The board outline the agent fitted to the drawing: fainter, no label. */}
          <div
            aria-hidden
            className={cn(
              'absolute border border-dashed border-foreground/25 transition-opacity duration-300',
              spec.shape.kind === 'circle' ? 'rounded-[50%]' : 'rounded-lg',
              shown >= 1 ? 'opacity-100' : 'opacity-0',
            )}
            style={boxStyle(spec.shape.box_2d)}
          />

          {spec.landmarks.map((lm, i) => {
            const visible = shown >= i + 2
            const isSelected = selected === lm.id
            const color = lightAt.get(lm.id)
            const control = controlAt.get(lm.id)
            const [ymin, xmin] = lm.box_2d
            const clickable = canClick(lm.id)
            const Box = clickable ? 'button' : 'div'
            return (
              <div
                key={lm.id}
                className={cn('transition-opacity duration-300', visible ? 'opacity-100' : 'opacity-0')}
              >
                {(() => {
                  const box = (
                    <Box
                      {...(clickable
                        ? { type: 'button' as const, onClick: () => onLandmarkClick?.(lm.id), 'aria-label': `${lm.label}: change light`, 'aria-pressed': isSelected }
                        : {})}
                      className={cn(
                        'absolute rounded-sm border-foreground/70',
                        isSelected ? 'border-2 border-solid border-foreground' : 'border border-dashed',
                        clickable &&
                          'pointer-events-auto cursor-pointer outline-none hover:border-foreground hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring',
                      )}
                      style={boxStyle(lm.box_2d)}
                    >
                      <span
                        className={cn(
                          'absolute whitespace-nowrap rounded-sm bg-background/85 px-1 py-px font-sans text-[11px] leading-none',
                          isSelected ? 'text-foreground' : 'text-muted-foreground',
                          // Above the box, or below it when the box touches the top edge; right-aligned near the right edge.
                          ymin < 60 ? 'top-full mt-1' : 'bottom-full mb-1',
                          xmin > 780 ? 'right-0' : 'left-0',
                        )}
                      >
                        {lm.label}
                        {control && !labelSaysControl(lm.label, control) && <span className="text-foreground/60"> · {control}</span>}
                      </span>
                    </Box>
                  )
                  if (!menu || menuFor !== lm.id) return box
                  return (
                    <Popover open onOpenChange={onMenuOpenChange}>
                      <PopoverAnchor asChild>{box}</PopoverAnchor>
                      <PopoverContent side="right" align="start" className="w-64 p-3">
                        {menu}
                      </PopoverContent>
                    </Popover>
                  )
                })()}

                {color && (
                  <span
                    aria-hidden
                    className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background"
                    style={{ ...centerStyle(lm.box_2d), backgroundColor: LED_HEX[color] }}
                  />
                )}
                {control && (
                  <span
                    aria-hidden
                    className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-[2px] border-[1.5px] border-foreground bg-background/60"
                    style={centerStyle(lm.box_2d)}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Skip the "· switch" / "· press" suffix when the label already says it ("switch · switch"). */
function labelSaysControl(label: string, control: string): boolean {
  return control === 'switch' ? /\b(switch|lever|toggle)\b/i.test(label) : /\b(button|press)\b/i.test(label)
}
