// The drawing with the agent's landmark boxes on top.
// Boxes are [ymin, xmin, ymax, xmax] in 0 to 1000 on the photo, drawn as percentages of a wrapper that is
// exactly the size of the rendered <img>, so they stay aligned at any width.
// The agent's marks are the blue pen (docs/DESIGN.md): blue boxes and labels on the paper, LED lenses for lights.
// When the agent designed the board, its edge and art are drawn as smooth blue pen lines over the photo: the same
// curves the board is cut and printed with ("the line travels"). While it is still designing, the edge redraws as
// each shape is added.
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { LedLens } from '@/components/brand/materials'
import { cn } from '@/lib/utils'
import type { Pt } from '../../core/outline.js'
import { designedArtLines, designedShape } from '../../core/shape.js'
import { onPhoto } from '../../core/tilt.js'
import type { Box2D, IntentSpec } from '../../core/schema.js'

export type PhotoOverlayProps = {
  src: string // data URL or URL of the photo
  spec?: IntentSpec // boxes to draw; none while the agent is still reading
  reveal?: boolean // fade the boxes in one by one (first time a spec arrives)
  /** The spec is a draft still being written: each new box fades in as it arrives, and the later reveal is skipped. */
  live?: boolean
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

/** SVG path through photo points (0-1000 both ways; the SVG is stretched to the photo). */
function pathOf(pts: Pt[], closed: boolean): string {
  if (pts.length < 2) return ''
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')
  return closed ? `${d}Z` : d
}

/** The designed edge and art as SVG paths: the joined, rounded edge of the parts written so far. */
function designedPaths(spec: IntentSpec | undefined, aspect: number): { outline: string; art: string[] } {
  if (!spec?.design?.parts?.length) return { outline: '', art: [] }
  const edge = designedShape(spec.design, aspect)
  return {
    // Drawn upright, shown turned onto the drawing when it is tilted on the photo.
    outline: edge ? pathOf(onPhoto(edge.photo, spec.design, aspect), true) : '',
    art: designedArtLines(spec.design, aspect).map((line) => pathOf(onPhoto(line, spec.design, aspect), false)),
  }
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export function PhotoOverlay({
  src,
  spec,
  reveal = false,
  live = false,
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
    // Boxes that streamed in live were already seen arriving: don't hide and reveal them again.
    if (live) revealedFor.current = src
    if (!spec || !reveal || live || prefersReducedMotion() || revealedFor.current === src) {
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
  }, [spec, reveal, live, src, total])

  const lightAt = new Map(spec?.lights.map((l) => [l.at, l.color]) ?? [])
  const controlAt = new Map(
    spec?.groups.filter((g) => g.control_at).map((g) => [g.control_at!, g.trigger === 'toggle' ? 'switch' : 'press']) ?? [],
  )
  const powerAt = spec?.power_at
  // The photo's width / height: curves are drawn in square space, like the board's.
  const [aspect, setAspect] = useState(1)
  const designed = useMemo(() => designedPaths(spec, aspect), [spec, aspect])
  const canClick = (id: string) => Boolean(onLandmarkClick) && (isClickable?.(id) ?? true)

  return (
    <div className={cn('relative inline-block max-w-full align-top', className)}>
      <img
        src={src}
        alt="Your drawing"
        draggable={false}
        onLoad={(e) => setAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 1)}
        className="block h-auto max-h-[inherit] w-auto max-w-full rounded-[inherit] select-none"
      />

      {spec && (
        <div className="pointer-events-none absolute inset-0">
          {designed.outline ? (
            /* The board the agent designed: its edge as a blue pen line, its art as thinner lines inside. */
            <svg
              aria-hidden
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              className={cn('absolute inset-0 size-full overflow-visible transition-opacity duration-300', shown >= 1 ? 'opacity-100' : 'opacity-0')}
            >
              <path d={designed.outline} vectorEffect="non-scaling-stroke" className="fill-blue/[0.05] stroke-blue" strokeWidth={2} strokeLinejoin="round" />
              {designed.art.map((d, i) => (
                <path
                  key={i}
                  d={d}
                  vectorEffect="non-scaling-stroke"
                  className="fill-none stroke-blue/70"
                  strokeWidth={1.25}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </svg>
          ) : (
            /* The board outline the agent fitted to the drawing: fainter, no label. */
            <div
              aria-hidden
              className={cn(
                'absolute border-[1.5px] border-dashed border-blue/45 transition-opacity duration-300',
                spec.shape.kind === 'circle' ? 'rounded-[50%]' : 'rounded-lg',
                shown >= 1 ? 'opacity-100' : 'opacity-0',
              )}
              style={boxStyle(spec.shape.box_2d)}
            />
          )}

          {spec.landmarks.map((lm, i) => {
            const visible = shown >= i + 2
            const isSelected = selected === lm.id
            const color = lightAt.get(lm.id)
            const control = controlAt.get(lm.id)
            const power = powerAt === lm.id
            const [ymin, xmin] = lm.box_2d
            const clickable = canClick(lm.id)
            const Box = clickable ? 'button' : 'div'
            return (
              <div
                key={lm.id}
                // Full size over the photo, so the marks' percentages measure against the photo. (Never a transform on
                // a zero-height wrapper: it becomes their containing block and squashes every mark to the top.)
                className={cn(
                  'absolute inset-0 transition-opacity duration-300',
                  visible ? 'opacity-100' : 'opacity-0',
                  live && 'animate-in fade-in duration-200 [animation-fill-mode:both]',
                )}
                // A plan often arrives in one piece: its boxes land one after another, 120 ms apart.
                style={live ? { animationDelay: `${i * 120}ms` } : undefined}
              >
                {(() => {
                  const box = (
                    <Box
                      {...(clickable
                        ? { type: 'button' as const, onClick: () => onLandmarkClick?.(lm.id), 'aria-label': `${lm.label}: change light`, 'aria-pressed': isSelected }
                        : {})}
                      className={cn(
                        'absolute rounded-[6px] border-blue',
                        isSelected ? 'border-2 bg-blue/10' : 'border-[1.5px] bg-blue/[0.04]',
                        clickable &&
                          'pointer-events-auto cursor-pointer outline-none hover:bg-blue/10 focus-visible:ring-2 focus-visible:ring-blue/40 focus-visible:ring-offset-1',
                      )}
                      style={boxStyle(lm.box_2d)}
                    >
                      <span
                        className={cn(
                          'absolute whitespace-nowrap rounded-[4px] px-1.5 py-[3px] font-sans text-[11.5px] leading-none font-medium',
                          isSelected ? 'bg-blue text-white' : 'bg-sheet/90 text-blue',
                          // Above the box, or below it when the box touches the top edge; right-aligned near the right edge.
                          ymin < 60 ? 'top-full mt-1' : 'bottom-full mb-1',
                          xmin > 780 ? 'right-0' : 'left-0',
                        )}
                      >
                        {lm.label}
                        {control && !labelSaysControl(lm.label, control) && <span className="opacity-60"> · {control}</span>}
                        {power && <span className="opacity-60"> · coin cell</span>}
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
                  <span aria-hidden className="absolute -translate-x-1/2 -translate-y-1/2" style={centerStyle(lm.box_2d)}>
                    <LedLens color={color} size={12} className="block" />
                  </span>
                )}
                {control && (
                  <span
                    aria-hidden
                    className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-[3px] border-[1.5px] border-blue bg-sheet/70"
                    style={centerStyle(lm.box_2d)}
                  />
                )}
                {power && (
                  <span aria-hidden className="absolute -translate-x-1/2 -translate-y-1/2" style={centerStyle(lm.box_2d)}>
                    <BatteryGlyph />
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** The drawn battery: the coin cell goes on the back behind it. A small rounded cell in the blue pen. */
function BatteryGlyph() {
  return (
    <svg width="18" height="11" viewBox="0 0 18 11" className="block" fill="none">
      <rect x="0.75" y="0.75" width="14" height="9.5" rx="2.5" className="fill-sheet/70 stroke-blue" strokeWidth="1.5" />
      <rect x="15.5" y="3.5" width="2" height="4" rx="1" className="fill-blue" />
      <path d="M5 5.5h4M7 3.5v4" className="stroke-blue" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** Skip the "· switch" / "· press" suffix when the label already says it ("switch · switch"). */
function labelSaysControl(label: string, control: string): boolean {
  return control === 'switch' ? /\b(switch|lever|toggle)\b/i.test(label) : /\b(button|press)\b/i.test(label)
}
