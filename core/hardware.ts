// Fixed circuit: battery -> master switch -> rail. Per group: rail -> (button | slide switch | nothing) -> group line.
// Each LED has its own resistor off its group's line. See docs/PLAN.md "Hardware vocabulary".
// Every footprint and part number here was built with 0 errors by scripts/probe-parts.ts (see docs/parts.md).
import { LIMITS, type LedColor } from './schema.js'

/** Parts as tscircuit props. Always pass `footprint`: bare elements get none. */
export const PARTS = {
  battery: { footprint: 'kicad:Battery/BatteryHolder_Keystone_3002_1x2032', pins: { pos: 'pin1', neg: 'pin2' } }, // back
  slideSwitch: { spdt: true, footprint: 'kicad:Button_Switch_SMD/SW_SPDT_PCM12', pins: { common: 'pin2', on: 'pin1' } }, // master (back) and toggle groups (front)
  pushbutton: { footprint: 'kicad:Button_Switch_SMD/SW_Push_1P1T_XKB_TS-1187A', pins: { a: 'pin1', b: 'pin2' } }, // front
  led: { footprint: '0603', pins: { anode: 'anode', cathode: 'cathode' } }, // front
  resistor: { footprint: '0603', pins: { a: 'pin1', b: 'pin2' } }, // back
} as const

/**
 * Courtyard of each part in mm, relative to its pcbX/pcbY at rotation 0 (y up).
 * Measured from built circuit JSON on 5 Dec; the compiler keeps same-side courtyards apart.
 * The slide switch's lever sticks out on its -y side.
 */
export const COURTYARD = {
  battery: { x0: -15.85, x1: 15.85, y0: -11.1, y1: 10.55 },
  slide_switch: { x0: -4.4, x1: 4.4, y0: -3.4, y1: 2.45 },
  pushbutton: { x0: -3.75, x1: 3.75, y0: -2.8, y1: 2.8 },
  led: { x0: -1.48, x1: 1.48, y0: -0.73, y1: 0.73 },
  resistor: { x0: -1.48, x1: 1.48, y0: -0.73, y1: 0.73 },
} as const

/**
 * Non-plated mounting holes, mm relative to pcbX/pcbY at rotation 0. They go through both layers and the
 * autorouter doesn't steer around them (nor around keepouts), so the compiler keeps them off the other
 * side's pads and parts (5 Dec: a GND trace ran 0.035 mm from a PCM12 hole on a random-spec build).
 */
export const HOLES: Partial<Record<keyof typeof COURTYARD, { x: number; y: number; d: number }[]>> = {
  slide_switch: [
    { x: -1.5, y: -0.33, d: 0.9 },
    { x: 1.5, y: -0.33, d: 0.9 },
  ],
}

/** Battery holder copper, mm relative to pcbX/pcbY at rotation 0: the coin's 17.8 mm negative pad and the two + tabs. */
export const BATTERY_PADS: ({ x: number; y: number; r: number } | { x: number; y: number; w: number; h: number })[] = [
  { x: 0, y: 0, r: 8.9 },
  { x: -12.8, y: 0, w: 5.1, h: 5.1 },
  { x: 12.8, y: 0, w: 5.1, h: 5.1 },
]

/** JLCPCB part per colour. Pass as supplierPartNumbers={{ jlcpcb: [part] }} or tscircuit picks one with reversed pins. */
export const LED_PART: Record<LedColor, string> = {
  red: 'C2286',
  orange: 'C434425',
  yellow: 'C2986063',
  green: 'C2986030', // yellow-green 575 nm. True green needs 2.6 to 3.3 V: USB-C stretch only.
}

/** Typical forward voltage from the datasheets above. */
export const LED_VF: Record<LedColor, number> = {
  red: 2.0,
  orange: 2.0,
  yellow: 2.0,
  green: 2.0,
}

const E24 = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1]

/** (supply - Vf) / target current, rounded UP to the next E24 value, in ohms. 2 mA at 2.0 V gives 510. */
export function resistorFor(color: LedColor, ma: number = LIMITS.ledTargetMa): number {
  const ideal = (LIMITS.supplyVolts - LED_VF[color]) / (ma / 1000)
  const decade = 10 ** Math.floor(Math.log10(ideal))
  const step = E24.find((v) => v * decade >= ideal - 1e-9) ?? 10
  return Math.round(step * decade)
}

/**
 * 3D models. The KiCad 3D models for these three footprints don't exist (the battery holder and button have none;
 * the slide switch has only a STEP file, which needs a large CDN-loaded parser), so each part gets a simple
 * jscad model instead. Part-local mm, origin at the component centre on the board surface, z up away from the board.
 * One jscad model renders in one colour, so `body` goes into the circuit (cadModel) and `accents` are extra
 * coloured pieces the 3D viewer adds on top (src/board/dress.ts).
 */
type Vec3 = [number, number, number]
export type JscadPlan = { type: string; [k: string]: unknown }
const cuboid = (size: Vec3, center: Vec3): JscadPlan => ({ type: 'cuboid', size, center })
const cylinder = (radius: number, height: number, center: Vec3): JscadPlan => ({ type: 'cylinder', radius, height, center, segments: 48 })
const union = (...shapes: JscadPlan[]): JscadPlan => ({ type: 'union', shapes })
const paint = (color: Vec3, shape: JscadPlan): JscadPlan => ({ type: 'colorize', color, shape })

const DARK: Vec3 = [0.13, 0.13, 0.14]
const CAP: Vec3 = [0.86, 0.86, 0.84]
const METAL: Vec3 = [0.66, 0.67, 0.7]
const COIN: Vec3 = [0.84, 0.85, 0.87]

export const CAD_MODELS: Record<'battery' | 'slide_switch' | 'pushbutton', { body: JscadPlan; accents: JscadPlan[] }> = {
  // TS-1187A: 5.1 mm square body, 4 gull-wing legs on the pads at (±3.0, ±1.88), round actuator on top.
  pushbutton: {
    body: paint(
      DARK,
      union(
        cuboid([5.1, 5.1, 1.1], [0, 0, 0.55]),
        ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => cuboid([1.0, 0.75, 0.25], [sx * 3.0, sy * 1.88, 0.125]))),
      ),
    ),
    accents: [paint(CAP, cylinder(1.3, 0.6, [0, 0, 1.4]))],
  },
  // PCM12: 6.7 x 2.6 mm metal-cased body centred on its locating holes, pins on +y, lever out on -y.
  // Offsets are from the part's pcbX/pcbY (the 3D anchor), which sits 0.175 mm off the pad centre for this footprint.
  slide_switch: {
    body: paint(
      METAL,
      union(
        cuboid([6.7, 2.6, 1.4], [0, -0.33, 0.7]),
        ...[-2.25, -0.75, 2.25].map((x) => cuboid([0.45, 1.3, 0.2], [x, 1.43, 0.1])),
        ...[-1, 1].flatMap((sx) => [0.79, -1.44].map((y) => cuboid([1.0, 0.8, 0.2], [sx * 3.65, y, 0.1]))),
      ),
    ),
    accents: [paint(DARK, cuboid([1.2, 1.6, 1.0], [-0.75, -2.43, 0.7]))],
  },
  // Keystone 3002: metal retainer with solder tabs at x = ±12.8 holding a 20 mm CR2032 over the round pad.
  battery: {
    body: paint(
      METAL,
      union(
        ...[-1, 1].map((sx) => cuboid([5.1, 5.1, 0.3], [sx * 12.8, 0, 0.15])),
        ...[-1, 1].map((sx) => cuboid([0.4, 5.1, 3.6], [sx * 10.4, 0, 1.8])),
        cuboid([21.2, 6, 0.35], [0, 0, 3.5]),
      ),
    ),
    accents: [paint(COIN, cylinder(10, 3.2, [0, 0, 1.7]))],
  },
}
