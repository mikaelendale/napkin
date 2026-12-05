// Live agent output: read a plan that is still being written. Pure, used by the designers and the browser.
import type { DraftSpec } from './designer.js'
import { ART_KINDS, COLORS, SHAPE_KINDS, SHAPES, TRIGGERS, type ArtPart, type ShapePart } from './schema.js'

/**
 * Parse JSON that may stop anywhere (a streamed answer). Unclosed strings, arrays and objects are closed; a half-written
 * number, key or literal at the end is dropped rather than guessed. Returns undefined when nothing parses yet.
 */
export function parsePartialJson(text: string): unknown {
  const start = text.indexOf('{')
  if (start < 0) return undefined
  let s = text.slice(start)
  for (let attempt = 0; attempt < 8 && s.length > 0; attempt++) {
    const closed = closeJson(s)
    if (closed !== undefined) {
      try {
        return JSON.parse(closed)
      } catch {
        // fall through: trim back to the last complete item and try again
      }
    }
    const cut = Math.max(s.lastIndexOf(','), s.lastIndexOf('{', s.length - 2), s.lastIndexOf('[', s.length - 2))
    if (cut <= 0) return undefined
    s = s.slice(0, s[cut] === ',' ? cut : cut + 1)
  }
  return undefined
}

/** Close whatever is open at the end of s. Undefined if the brackets don't balance. */
function closeJson(s: string): string | undefined {
  const stack: string[] = []
  let inString = false
  let escaped = false
  for (const ch of s) {
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') stack.push('}')
    else if (ch === '[') stack.push(']')
    else if (ch === '}' || ch === ']') {
      if (stack.pop() !== ch) return undefined
    }
  }
  let out = s
  if (inString) {
    if (escaped) out = out.slice(0, -1)
    out += '"'
  } else {
    // A number or literal cut short ("45" of 452, "tr" of true) would be read as a wrong value: drop it.
    out = out.replace(/[-+\d.eE]+$|\b(t|tr|tru|f|fa|fal|fals|n|nu|nul)$/, '')
  }
  out = out.replace(/[\s,:]+$/, '')
  // A key with no value yet: drop it ({"a": 1, "b"  ->  {"a": 1).
  out = out.replace(/([{,])\s*"(?:[^"\\]|\\.)*"$/, (_, open: string) => (open === '{' ? '{' : ''))
  out = out.replace(/,\s*$/, '')
  return out + stack.reverse().join('')
}

const isBox = (v: unknown): v is [number, number, number, number] =>
  Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1000)
const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
const str = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : undefined)

/**
 * The usable part of a plan in progress: only landmarks with an id and a full box, only known shapes, colours and
 * triggers. Undefined when there is nothing worth showing yet.
 */
export function cleanDraft(value: unknown): DraftSpec | undefined {
  const v = obj(value)
  if (!v) return undefined
  const d: DraftSpec = {}
  const theme = str(v.theme)
  if (theme) d.theme = theme

  const shape = obj(v.shape)
  if (shape) {
    const kind = (SHAPES as readonly string[]).includes(shape.kind as string) ? (shape.kind as NonNullable<DraftSpec['shape']>['kind']) : undefined
    if (kind || isBox(shape.box_2d)) d.shape = { ...(kind ? { kind } : {}), ...(isBox(shape.box_2d) ? { box_2d: shape.box_2d } : {}) }
  }

  if (Array.isArray(v.landmarks)) {
    d.landmarks = v.landmarks.flatMap((l) => {
      const o = obj(l)
      const id = str(o?.id)
      return o && id && isBox(o.box_2d) ? [{ id, label: str(o.label) ?? id.replace(/_/g, ' '), box_2d: o.box_2d }] : []
    })
  }
  if (Array.isArray(v.groups)) {
    d.groups = v.groups.flatMap((g) => {
      const o = obj(g)
      const id = str(o?.id)
      if (!o || !id) return []
      const trigger = (TRIGGERS as readonly string[]).includes(o.trigger as string) ? (o.trigger as (typeof TRIGGERS)[number]) : undefined
      return [{ id, ...(trigger ? { trigger } : {}), ...(str(o.control_at) ? { control_at: str(o.control_at) } : {}) }]
    })
  }
  if (Array.isArray(v.lights)) {
    d.lights = v.lights.flatMap((l) => {
      const o = obj(l)
      const at = str(o?.at)
      if (!o || !at) return []
      const color = (COLORS as readonly string[]).includes(o.color as string) ? (o.color as (typeof COLORS)[number]) : undefined
      return [{ at, ...(color ? { color } : {}), ...(str(o.group) ? { group: str(o.group) } : {}) }]
    })
  }
  const powerAt = str(v.power_at)
  if (powerAt) d.power_at = powerAt
  const design = cleanDesign(obj(v.design))
  if (design) d.design = design
  if (Array.isArray(v.notes)) d.notes = v.notes.filter((n): n is string => typeof n === 'string' && n.length > 0)
  if (Array.isArray(v.unsupported)) {
    d.unsupported = v.unsupported.flatMap((u) => {
      const o = obj(u)
      return o && str(o.ask) ? [{ ask: str(o.ask), ...(str(o.reason) ? { reason: str(o.reason) } : {}) }] : []
    })
  }
  const useful = d.shape || d.design || d.landmarks?.length || d.lights?.length || d.groups?.length
  return useful ? d : undefined
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
/** Only finished [y, x] pairs, so a half-written number never jumps a line. */
const pairs = (a: unknown): number[][] =>
  Array.isArray(a) ? a.filter((p): p is number[] => Array.isArray(p) && p.length === 2 && p.every((n) => num(n) && n >= 0 && n <= 1000)) : []

/** The designed board so far: parts and art that can be drawn already (a box, or enough points). */
function cleanDesign(v: Record<string, unknown> | undefined): DraftSpec['design'] | undefined {
  if (!v || !Array.isArray(v.parts)) return undefined
  const parts = v.parts.flatMap((raw): ShapePart[] => {
    const o = obj(raw)
    const kind = (SHAPE_KINDS as readonly string[]).includes(o?.kind as string) ? (o!.kind as ShapePart['kind']) : undefined
    if (!o || !kind) return []
    if (kind === 'ellipse' || kind === 'rect')
      return isBox(o.box) ? [{ kind, box: o.box, ...(num(o.round) ? { round: Math.min(1, Math.max(0, o.round)) } : {}) }] : []
    const points = pairs(o.points)
    return points.length >= 3 ? [{ kind, points }] : []
  })
  if (!parts.length) return undefined
  const art = Array.isArray(v.art)
    ? v.art.flatMap((raw): ArtPart[] => {
        const o = obj(raw)
        const kind = (ART_KINDS as readonly string[]).includes(o?.kind as string) ? (o!.kind as ArtPart['kind']) : undefined
        if (!o || !kind) return []
        const extra = {
          ...(o.mirror === true ? { mirror: true } : {}),
          ...(num(o.round) ? { round: Math.min(1, Math.max(0, o.round)) } : {}),
          ...(o.closed === true ? { closed: true } : {}),
          ...(o.smooth === false ? { smooth: false } : {}),
        }
        if (kind === 'line' || kind === 'polyline') {
          const points = pairs(o.points)
          return points.length >= 2 ? [{ kind, points, ...extra }] : []
        }
        if (!isBox(o.box)) return []
        if (kind === 'arc') return num(o.from) && num(o.to) ? [{ kind, box: o.box, from: o.from, to: o.to, ...extra }] : []
        return [{ kind, box: o.box, ...extra }]
      })
    : []
  const fillet = num(v.fillet_mm) ? Math.min(10, Math.max(2.5, v.fillet_mm)) : undefined
  return {
    ...(str(v.intent) ? { intent: str(v.intent) } : {}),
    parts,
    ...(num(v.mirror_x) && v.mirror_x >= 0 && v.mirror_x <= 1000 ? { mirror_x: v.mirror_x } : {}),
    ...(num(v.tilt) && Math.abs(v.tilt) <= 180 ? { tilt: v.tilt } : {}),
    ...(fillet !== undefined ? { fillet_mm: fillet } : {}),
    ...(art.length ? { art } : {}),
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "2 lights, 1 group" for any plan, finished or not. */
export function planLine(plan: unknown): string {
  const p = obj(plan)
  const lights = Array.isArray(p?.lights) ? p.lights.length : 0
  const groups = Array.isArray(p?.groups) ? p.groups.length : 0
  return `${plural(lights, 'light')}, ${plural(groups, 'group')}`
}

/** Work-log lines for a check_design call. */
export const checkStartSummary = (plan: unknown, revised = false) => `Checking the ${revised ? 'revised ' : ''}plan: ${planLine(plan)}`
export function checkEndSummary(r: { ok: boolean; errors: string[]; warnings: string[] }): string {
  if (r.ok && r.errors.length === 0) return r.warnings.length ? `Plan passes every rule (${plural(r.warnings.length, 'warning')})` : 'Plan passes every rule'
  return `${plural(r.errors.length, 'problem')} found`
}
export const skillStartSummary = (name?: string) => (name ? `Loading the ${name} skill` : 'Loading a skill')
export const skillEndSummary = (name?: string) => (name ? `Loaded ${name}` : 'Loaded a skill')

/**
 * Joins thought pieces into readable text: a new thinking block (or a new **Title** paragraph that the model sent
 * without a break) starts on a new paragraph.
 */
export class ThoughtJoiner {
  private tail = ''
  piece(text: string, newBlock = false): string {
    if (!text) return ''
    const needsBreak = this.tail.length > 0 && !/\n\s*$/.test(this.tail) && (newBlock || /^\s*\*\*/.test(text))
    const out = (needsBreak ? '\n\n' : '') + text
    this.tail = (this.tail + out).slice(-4)
    return out
  }
}
