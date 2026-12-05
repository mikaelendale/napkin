// The live build figure on the studio sweep: a hairline drawing of the real board (outline, parts, wires) that builds
// itself in step with the builder. Writing the circuit: the outline draws with a blue pen tip, then the printed
// drawing. Placing: the parts drop in, each wired to a label beside the board. Routing: the wires draw in, then one
// blue pulse travels one wire at a time. Words sit in the corners: what this is (top left) and what is happening now
// (bottom left). Reduced motion, or `still`: the finished drawing, nothing moving.
// Grammar (svg-figures "hairline"): one stroke weight, round joins, faces filled with the background, one bright edge.
// Strokes are sized from the measured px-per-mm (--px) rather than non-scaling strokes, because Chrome measures dash
// patterns in screen pixels under vector-effect, which breaks the pathLength-based draw-in.
import { useEffect, useState, type ReactNode } from 'react'
import { useElementSize } from '@/hooks/use-element-size'
import { LED_HEX } from '@/lib/leds'
import { cn } from '@/lib/utils'
import type { LedColor } from '../../../core/schema.js'
import { outlinePath, polyline, type BoardFigure as Fig, type FigLabel, type FigPart } from './board-geometry'

export type FigStage = 'code' | 'parts' | 'route' | 'check' | 'done'
const ORDER: FigStage[] = ['code', 'parts', 'route', 'check', 'done']
const reached = (stage: FigStage, s: FigStage) => ORDER.indexOf(stage) >= ORDER.indexOf(s)

type Props = {
  figure: Fig
  stage: FigStage
  /** Corner hint, top left. */
  hint: string
  /** Corner readout, bottom left: what is happening now. Fixed height. */
  readout?: ReactNode
  /** The finished drawing with no motion (e.g. while the 3D view loads). */
  still?: boolean
  className?: string
}

const LABEL_PX = 11.5
const reduceMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

export function BoardFigureView({ figure, stage, hint, readout, still, className }: Props) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  const calm = still || reduceMotion()
  const layout = fit(figure, size.width, Math.max(0, size.height - 64))
  const showParts = calm || reached(stage, 'parts')
  const showWires = calm || reached(stage, 'route')
  const pulsing = !calm && (stage === 'route' || stage === 'check')

  // One bright edge at a time: the pulse walks the wires in order.
  const [hot, setHot] = useState(0)
  useEffect(() => {
    if (!pulsing || figure.wires.length === 0) return
    const id = window.setInterval(() => setHot((h) => h + 1), 460)
    return () => window.clearInterval(id)
  }, [pulsing, figure.wires.length])

  const back = figure.parts.filter((p) => p.back)
  const front = figure.parts.filter((p) => !p.back)
  const order = new Map(figure.parts.map((p, i) => [p.ref, i]))
  const delay = (p: FigPart) => `${[0, 110, 190, 320, 380, 470, 540, 650, 700, 790, 840, 930][order.get(p.ref)! % 12]}ms`

  return (
    <div ref={ref} className={cn('bfig relative size-full', calm && 'bfig-still', className)} data-stage={stage}>
      <style>{FIGURE_CSS}</style>
      <span className="engraved absolute top-1 left-5">{hint}</span>
      {layout && (
        <svg
          viewBox={layout.viewBox}
          className="absolute inset-x-0 top-8 bottom-10 mx-auto h-[calc(100%-4.5rem)] w-full overflow-visible"
          role="img"
          aria-label={`Drawing of the board being built: ${figure.parts.length} parts, ${figure.wires.length} connections`}
          style={{ ['--px' as string]: layout.px }}
        >
          {/* The board: faint plate, the outline drawn by a pen, then the printed drawing. */}
          <path d={outlinePath(figure.outline)} className="bfig-plate" />
          <path d={outlinePath(figure.outline)} pathLength={1} className="bfig-line bfig-outline" />
          <path d={outlinePath(figure.outline)} pathLength={1} className="bfig-tip" />
          {figure.silk.map((l, i) => (
            <path key={i} d={polyline(l)} pathLength={1} className="bfig-silk" style={{ animationDelay: `${520 + i * 40}ms` }} />
          ))}

          {/* Parts on the back first (dashed, behind), then the front. */}
          {showParts && back.map((p) => <Part key={p.ref} p={p} delay={delay(p)} />)}

          {showWires &&
            figure.wires.map((w, i) => (
              <path key={i} d={w.d} pathLength={1} className="bfig-line bfig-wire" style={{ animationDelay: `${i * 80}ms` }} />
            ))}
          {pulsing && figure.wires.length > 0 && (
            <path key={hot} d={figure.wires[hot % figure.wires.length].d} pathLength={1} className="bfig-pulse" />
          )}

          {showParts && front.map((p) => <Part key={p.ref} p={p} delay={delay(p)} />)}

          {showParts &&
            layout.labels &&
            figure.labels.map((l) => (
              <Callout key={l.ref} l={l} colX={l.side === 'left' ? layout.leftCol : layout.rightCol} font={layout.font} delay={delay(figure.parts[order.get(l.ref)!])} />
            ))}
        </svg>
      )}
      <div className="absolute bottom-1 left-5 h-5 text-sm text-ink/70 tabular-nums">{readout}</div>
    </div>
  )
}

function Part({ p, delay }: { p: FigPart; delay: string }) {
  // The rotation lives on an outer group: the drop animation's transform would otherwise replace it.
  const rot = p.rot ? `rotate(${-p.rot} ${p.x} ${p.y})` : undefined
  return (
    <g transform={rot}>
      <g className={cn('bfig-part', p.back && 'bfig-back')} style={{ animationDelay: delay }}>
        <Shape p={p} />
      </g>
    </g>
  )
}

function Shape({ p }: { p: FigPart }) {
  switch (p.kind) {
    case 'battery':
      return (
        <>
          <circle cx={p.x} cy={p.y} r={10} />
          <rect x={p.x - 10.6} y={p.y - 3} width={21.2} height={6} rx={1.4} />
        </>
      )
    case 'switch':
      return (
        <>
          <rect x={p.x - 3.35} y={p.y - 1.6} width={6.7} height={3.2} rx={0.9} />
          <rect x={p.x - 0.5} y={p.y - 2.9} width={1.6} height={1.3} rx={0.4} />
        </>
      )
    case 'pushbutton':
      return (
        <>
          <rect x={p.x - 2.55} y={p.y - 2.55} width={5.1} height={5.1} rx={1} />
          <circle cx={p.x} cy={p.y} r={1.4} />
        </>
      )
    case 'led':
      return (
        <>
          <rect x={p.x - 1.5} y={p.y - 0.95} width={3} height={1.9} rx={0.55} />
          <circle cx={p.x} cy={p.y} r={0.55} className="bfig-lens" style={{ fill: LED_HEX[(p.color ?? 'red') as LedColor] }} />
        </>
      )
    case 'resistor':
      return <rect x={p.x - 1.1} y={p.y + 1.4} width={2.2} height={1.2} rx={0.35} />
  }
}

/** A dot on the part, a wire with rounded elbows out to the label column, an end mark, then the words. */
function Callout({ l, colX, font, delay }: { l: FigLabel; colX: number; font: number; delay: string }) {
  const dir = l.side === 'left' ? -1 : 1
  const r = Math.min(1.6, Math.abs(l.y - l.at.y) / 2)
  const sy = Math.sign(l.y - l.at.y)
  const turnX = colX - dir * 3
  const d =
    Math.abs(l.y - l.at.y) < 0.3
      ? `M${l.at.x} ${l.at.y}L${colX} ${l.y}`
      : `M${l.at.x} ${l.at.y}L${turnX - dir * r} ${l.at.y}Q${turnX} ${l.at.y} ${turnX} ${l.at.y + sy * r}L${turnX} ${l.y - sy * r}Q${turnX} ${l.y} ${turnX + dir * r} ${l.y}L${colX} ${l.y}`
  return (
    <g className="bfig-callout" style={{ ['--d' as string]: delay }}>
      <circle cx={l.at.x} cy={l.at.y} r={0.45} className="bfig-dot" />
      <path d={d} pathLength={1} className="bfig-lead" />
      <circle cx={colX} cy={l.y} r={0.45} className="bfig-dot bfig-end" />
      <text
        x={colX + dir * 1.4}
        y={l.y}
        dominantBaseline="central"
        textAnchor={l.side === 'left' ? 'end' : 'start'}
        className="bfig-label"
        style={{ fontSize: font }}
      >
        {l.text}
      </text>
    </g>
  )
}

/** Frame the board with label columns beside it, sized so labels print at about 11.5 px. */
function fit(fig: Fig, w: number, h: number) {
  if (w <= 0 || h <= 0) return undefined
  const bw = fig.box.maxX - fig.box.minX
  const bh = fig.box.maxY - fig.box.minY
  const pad = Math.max(bw, bh) * 0.06
  const chars = Math.max(0, ...fig.labels.map((l) => l.text.length))
  const withLabels = w >= 460 && chars > 0
  let unit = Math.min(w / (bw + 2 * pad), h / (bh + 2 * pad)) // px per mm
  let col = 0
  for (let i = 0; i < 3 && withLabels; i++) {
    col = (chars * 0.56 * LABEL_PX) / unit + 9
    unit = Math.min(w / (bw + 2 * pad + 2 * col), h / (bh + 2 * pad))
  }
  const x0 = fig.box.minX - pad - col
  const y0 = fig.box.minY - pad
  const vw = bw + 2 * pad + 2 * col
  const vh = bh + 2 * pad
  return {
    viewBox: `${r2(x0)} ${r2(y0)} ${r2(vw)} ${r2(vh)}`,
    unit: r2(unit),
    px: Math.round((1 / unit) * 10000) / 10000, // one screen pixel in mm: strokes stay hairline at any size
    font: r2(LABEL_PX / unit),
    labels: withLabels,
    leftCol: r2(fig.box.minX - 4),
    rightCol: r2(fig.box.maxX + 4),
  }
}
const r2 = (v: number) => Math.round(v * 100) / 100

// Scoped to .bfig. Stroke widths are screen pixels (non-scaling). Pen tip and pulse are the only blue.
const FIGURE_CSS = `
.bfig svg * { stroke-linecap: round; stroke-linejoin: round; }
.bfig .bfig-plate { fill: rgb(252 252 250 / 0.6); stroke: none; animation: bfig-fade 0.4s ease-out both; animation-delay: 0.85s; }
.bfig .bfig-line { fill: none; stroke: rgb(23 23 23 / 0.78); stroke-width: calc(var(--px) * 1.25); }
.bfig .bfig-outline { stroke-dasharray: 1; stroke-dashoffset: 1; animation: bfig-draw 0.95s cubic-bezier(0.65, 0, 0.35, 1) forwards; }
.bfig .bfig-tip { fill: none; stroke: var(--blue); stroke-width: calc(var(--px) * 2.25); stroke-dasharray: 0.045 2; stroke-dashoffset: 0.045; animation: bfig-tip 0.95s cubic-bezier(0.65, 0, 0.35, 1) forwards; }
.bfig .bfig-silk { fill: none; stroke: rgb(23 23 23 / 0.32); stroke-width: var(--px); stroke-dasharray: 1; stroke-dashoffset: 1; animation: bfig-draw 0.6s ease-out forwards; }
.bfig .bfig-part { fill: #f7f7f4; stroke: rgb(23 23 23 / 0.75); stroke-width: calc(var(--px) * 1.1); transform-box: fill-box; transform-origin: center; animation: bfig-drop 0.42s cubic-bezier(0.16, 1, 0.3, 1) both, bfig-land 0.5s ease-out both; }
.bfig .bfig-part.bfig-back { fill: none; stroke: rgb(23 23 23 / 0.36); }
.bfig .bfig-back * { stroke-dasharray: calc(var(--px) * 3) calc(var(--px) * 3); }
.bfig .bfig-lens { stroke: rgb(0 0 0 / 0.2); stroke-width: calc(var(--px) * 0.5); }
.bfig .bfig-wire { stroke: rgb(23 23 23 / 0.55); stroke-width: calc(var(--px) * 1.1); stroke-dasharray: 1; stroke-dashoffset: 1; animation: bfig-draw 0.5s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
.bfig .bfig-pulse { fill: none; stroke: var(--blue); stroke-width: calc(var(--px) * 2.25); stroke-dasharray: 0.16 2; stroke-dashoffset: 0.16; animation: bfig-pulse 0.46s linear forwards; }
.bfig .bfig-callout .bfig-lead { fill: none; stroke: rgb(23 23 23 / 0.4); stroke-width: var(--px); stroke-dasharray: 1; stroke-dashoffset: 1; animation: bfig-draw 0.38s ease-out forwards; animation-delay: calc(var(--d) + 320ms); }
.bfig .bfig-dot { fill: rgb(23 23 23 / 0.7); stroke: none; animation: bfig-fade 0.13s ease-out both; animation-delay: calc(var(--d) + 300ms); }
.bfig .bfig-end { animation-delay: calc(var(--d) + 680ms); }
.bfig .bfig-label { fill: rgb(23 23 23 / 0.78); stroke: none; font-family: var(--font-sans); font-weight: 500; animation: bfig-fade 0.2s ease-out both; animation-delay: calc(var(--d) + 700ms); }
.bfig-still *, .bfig-still .bfig-part { animation: none !important; }
.bfig-still .bfig-outline, .bfig-still .bfig-silk, .bfig-still .bfig-wire, .bfig-still .bfig-lead { stroke-dashoffset: 0; }
.bfig-still .bfig-tip { display: none; }
@media (prefers-reduced-motion: reduce) {
  .bfig *, .bfig .bfig-part { animation: none !important; }
  .bfig .bfig-outline, .bfig .bfig-silk, .bfig .bfig-wire, .bfig .bfig-lead { stroke-dashoffset: 0; }
  .bfig .bfig-tip, .bfig .bfig-pulse { display: none; }
}
@keyframes bfig-draw { to { stroke-dashoffset: 0; } }
@keyframes bfig-tip { 0% { stroke-dashoffset: 0.05; opacity: 1; } 92% { opacity: 1; } 100% { stroke-dashoffset: -0.95; opacity: 0; } }
@keyframes bfig-pulse { to { stroke-dashoffset: -1; } }
@keyframes bfig-drop { from { opacity: 0; transform: translateY(-2.5px) scale(0.92); } to { opacity: 1; transform: none; } }
@keyframes bfig-land { from { stroke: var(--blue); } 40% { stroke: var(--blue); } }
@keyframes bfig-fade { from { opacity: 0; } to { opacity: 1; } }
`
