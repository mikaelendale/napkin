// Viewer-only extras for the 3D tab. A jscad model renders in one colour, so the compiler's cadModel carries each
// part's body (core/hardware.ts CAD_MODELS) and this adds the second-colour pieces (button cap, coin cell, switch
// lever) as extra cad components at the same pose. The circuit itself is untouched.
import { CAD_MODELS } from '../../core/hardware.js'
import type { CircuitJson } from './build'

type El = Record<string, any>
/** Bright versions of the LED colours for the glow over each lit LED. */
const GLOW: Record<string, [number, number, number]> = {
  red: [1, 0.12, 0.08],
  orange: [1, 0.48, 0.05],
  yellow: [1, 0.88, 0.1],
  green: [0.6, 1, 0.12],
}

const KIND_BY_FTYPE: Record<string, keyof typeof CAD_MODELS> = {
  simple_push_button: 'pushbutton',
  simple_switch: 'slide_switch',
  simple_power_source: 'battery',
  simple_battery: 'battery',
}

export function dressForViewer(circuitJson: CircuitJson): CircuitJson {
  const els = circuitJson as El[]
  const sources = new Map(els.filter((e) => e.type === 'source_component').map((e) => [e.source_component_id, e]))
  const ftype = new Map([...sources].map(([id, e]) => [id, e.ftype]))
  const extra: El[] = []
  for (const c of els) {
    if (c.type !== 'cad_component') continue
    // A soft translucent dome over each LED so the lights read as lights from across a room.
    const src = sources.get(c.source_component_id)
    if (src?.ftype === 'simple_led' && GLOW[src.color]) {
      const { footprinter_string: _f, ...rest } = c
      extra.push({
        ...rest,
        cad_component_id: `${c.cad_component_id}_glow`,
        model_jscad: { type: 'colorize', color: GLOW[src.color], shape: { type: 'scale', factors: [1, 1, 0.55], shape: { type: 'sphere', radius: 1.7, segments: 32 } } },
        show_as_translucent_model: true,
      })
      continue
    }
    if (!c.model_jscad) continue
    const kind = KIND_BY_FTYPE[ftype.get(c.source_component_id) ?? '']
    if (!kind) continue
    CAD_MODELS[kind].accents.forEach((plan, i) => extra.push({ ...c, cad_component_id: `${c.cad_component_id}_accent${i}`, model_jscad: plan }))
  }
  return extra.length ? ([...els, ...extra] as CircuitJson) : circuitJson
}

/** Board width, height and centre in mm, from its outline when it has one. */
export function boardSizeMm(circuitJson: CircuitJson): { width: number; height: number; cx: number; cy: number } {
  const board = (circuitJson as El[]).find((e) => e.type === 'pcb_board')
  if (!board) return { width: 50, height: 50, cx: 0, cy: 0 }
  const pts: { x: number; y: number }[] | undefined = board.outline
  if (pts?.length) {
    const xs = pts.map((p) => p.x)
    const ys = pts.map((p) => p.y)
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    return { width: x1 - x0, height: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }
  }
  return { width: board.width ?? 50, height: board.height ?? 50, cx: board.center?.x ?? 0, cy: board.center?.y ?? 0 }
}
