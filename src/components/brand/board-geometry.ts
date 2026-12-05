// Geometry for the live build figure, read straight from the compiled tscircuit code (core/compile.ts toTscircuit):
// the board outline, every part's position and side, the printed drawing, and the connections. Reading the code the
// builder is building means the figure is the real board, not a guess at it. Pure, no React.
import type { IntentSpec } from '../../../core/schema.js'

export type Pt = { x: number; y: number } // mm, SVG orientation (y down)
export type PartKind = 'battery' | 'switch' | 'pushbutton' | 'led' | 'resistor'
export type FigPart = { ref: string; kind: PartKind; x: number; y: number; rot: number; back: boolean; color?: string; label?: string }
export type FigWire = { a: Pt; b: Pt; d: string }
export type FigLabel = { ref: string; text: string; at: Pt; side: 'left' | 'right'; y: number }
export type BoardFigure = {
  outline: Pt[]
  silk: Pt[][]
  parts: FigPart[]
  wires: FigWire[]
  labels: FigLabel[]
  box: { minX: number; minY: number; maxX: number; maxY: number }
}

const num = String.raw`(-?\d+(?:\.\d+)?)`
const PT = new RegExp(String.raw`\{\s*x:\s*${num},\s*y:\s*${num}\s*\}`, 'g')
const PART = new RegExp(
  String.raw`<(battery|switch|pushbutton|led|resistor) name="([^"]+)" pcbX=\{${num}\} pcbY=\{${num}\}(?: pcbRotation=\{${num}\})?( layer="bottom")?[^\n]*?(?:color="(\w+)")?[^\n]*?\/>`,
  'g',
)
const TRACE = /<trace from="([^"]+)" to="([^"]+)" \/>/g

const points = (s: string): Pt[] => [...s.matchAll(PT)].map((m) => ({ x: +m[1], y: -+m[2] }))

/** "LED · left eye", "Button · nose", "Coin cell · back". Matches compile.ts's numbering: LED{i+1} = spec.lights[i]; SW{n} = the n-th group that needs a control. */
function labelsFor(spec: IntentSpec | undefined): Map<string, string> {
  const out = new Map<string, string>([
    ['BAT1', 'Coin cell · back'],
    ['SW_PWR', 'Power switch · back'],
  ])
  if (!spec) return out
  const landmark = new Map(spec.landmarks.map((l) => [l.id, l.label]))
  spec.lights.forEach((l, i) => out.set(`LED${i + 1}`, `LED · ${landmark.get(l.at) ?? l.at}`))
  let sw = 0
  for (const g of spec.groups) {
    if (g.trigger === 'always' || !spec.lights.some((l) => l.group === g.id)) continue
    const where = g.control_at ? (landmark.get(g.control_at) ?? g.control_at) : 'board'
    out.set(`SW${++sw}`, `${g.trigger === 'press' ? 'Button' : 'Switch'} · ${where}`)
  }
  return out
}

/** A wire from a to b: across, one rounded elbow, then down (or straight when they line up). */
function elbow(a: Pt, b: Pt): string {
  const dx = b.x - a.x
  const dy = b.y - a.y
  if (Math.abs(dx) < 0.6 || Math.abs(dy) < 0.6) return `M${f(a.x)} ${f(a.y)}L${f(b.x)} ${f(b.y)}`
  const r = Math.min(2.4, Math.abs(dx) / 2, Math.abs(dy) / 2)
  const sx = Math.sign(dx)
  const sy = Math.sign(dy)
  return `M${f(a.x)} ${f(a.y)}L${f(b.x - sx * r)} ${f(a.y)}Q${f(b.x)} ${f(a.y)} ${f(b.x)} ${f(a.y + sy * r)}L${f(b.x)} ${f(b.y)}`
}
const f = (v: number) => (Math.round(v * 100) / 100).toString()
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

export function parseBoardCode(code: string | undefined, spec?: IntentSpec): BoardFigure | undefined {
  if (!code) return undefined
  const boardLine = /<board outline=\{\[(.*?)\]\}/.exec(code)
  if (!boardLine) return undefined
  const outline = points(boardLine[1])
  if (outline.length < 3) return undefined

  const names = labelsFor(spec)
  const parts: FigPart[] = [...code.matchAll(PART)].map((m) => ({
    kind: m[1] as PartKind,
    ref: m[2],
    x: +m[3],
    y: -+m[4],
    rot: m[5] ? +m[5] : 0,
    back: Boolean(m[6]),
    color: m[7],
    label: names.get(m[2]),
  }))
  const at = new Map(parts.map((p) => [p.ref, p]))

  const silk = [...code.matchAll(/<silkscreenpath route=\{\[(.*?)\]\}/g)].map((m) => points(m[1])).filter((l) => l.length > 1)

  // Connections: part to part directly, and each net drawn as the shortest tree over the parts on it.
  const pairs: [Pt, Pt][] = []
  const nets = new Map<string, Set<string>>()
  const refOf = (sel: string) => /^\.(\w+)/.exec(sel)?.[1]
  for (const m of code.matchAll(TRACE)) {
    const [from, to] = [m[1], m[2]]
    const a = refOf(from)
    if (!a || !at.has(a)) continue
    if (to.startsWith('net.')) {
      const set = nets.get(to) ?? new Set<string>()
      set.add(a)
      nets.set(to, set)
    } else {
      const b = refOf(to)
      if (b && at.has(b)) pairs.push([at.get(a)!, at.get(b)!])
    }
  }
  for (const members of nets.values()) {
    const pts = [...members].map((r) => at.get(r)!)
    const inTree = [pts[0]]
    const rest = pts.slice(1)
    while (rest.length) {
      let best = 0
      let from = inTree[0]
      let d = Infinity
      rest.forEach((p, i) =>
        inTree.forEach((q) => {
          const dd = dist(p, q)
          if (dd < d) [d, best, from] = [dd, i, q]
        }),
      )
      const [p] = rest.splice(best, 1)
      pairs.push([from, p])
      inTree.push(p)
    }
  }
  const seen = new Set<string>()
  const wires: FigWire[] = []
  for (const [a, b] of pairs) {
    if (dist(a, b) < 0.8) continue // a resistor right behind its LED
    const key = [f(a.x), f(a.y), f(b.x), f(b.y)].join()
    if (seen.has(key)) continue
    seen.add(key)
    wires.push({ a, b, d: elbow(a, b) })
  }

  const xs = outline.map((p) => p.x)
  const ys = outline.map((p) => p.y)
  const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }

  // Labels in two columns beside the board, sorted by height, never overlapping.
  const cx = (box.minX + box.maxX) / 2
  const labelled = parts.filter((p) => p.label)
  const labels: FigLabel[] = []
  for (const side of ['left', 'right'] as const) {
    const col = labelled.filter((p) => (side === 'left' ? p.x < cx : p.x >= cx) || (p.x === cx && side === 'right')).sort((a, b) => a.y - b.y)
    const gap = Math.max(4.2, (box.maxY - box.minY) / 9)
    let last = -Infinity
    for (const p of col) {
      const y = Math.max(p.y, last + gap)
      last = y
      labels.push({ ref: p.ref, text: p.label!, at: { x: p.x, y: p.y }, side, y })
    }
    // Pull a column back up if pushing apart ran it past the board's bottom.
    const over = last - (box.maxY + 2)
    if (over > 0) for (const l of labels.filter((l) => l.side === side)) l.y -= over
  }
  return { outline, silk, parts, wires, labels, box }
}

/** Closed outline as a path. */
export function outlinePath(pts: Pt[]): string {
  return `M${pts.map((p) => `${f(p.x)} ${f(p.y)}`).join('L')}Z`
}

export function polyline(pts: Pt[]): string {
  return `M${pts.map((p) => `${f(p.x)} ${f(p.y)}`).join('L')}`
}
