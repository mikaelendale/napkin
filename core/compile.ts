// IntentSpec -> parts and wires -> tscircuit code. Pure TypeScript, no AI.
// TODO (Phase 1, Agent B). Steps from docs/PLAN.md "Compiler":
//  1. Board: map 0-1000 onto ~50 mm keeping aspect, 40 mm minimum (coin cell fits on the back). Circle or rounded rect.
//  2. Parts: BAT1 + SW_PWR on the back; per group a pushbutton / slide switch at control_at (front);
//     per light an LED at its landmark centre (front) with its resistor right behind it (back).
//  3. Wires: from the template (core/hardware.ts header comment).
//  4. Collisions: nudge apart; if the build still reports placement errors, scale the board up 15% and rebuild.
// Pin names and footprints: docs/parts.md.
import type { IntentSpec } from './schema.js'

export type Part = {
  ref: string // BAT1, SW_PWR, SW1, LED1, R1
  kind: 'battery' | 'slide_switch' | 'pushbutton' | 'led' | 'resistor'
  props: Record<string, string | number>
  x: number // mm, board centre = 0
  y: number
  layer: 'top' | 'bottom'
}
export type Wire = { from: string; to: string } // "BAT1.pos" -> "SW_PWR.pin1"
export type Netlist = { board: { width: number; height: number; shape: 'circle' | 'rounded_rect' }; parts: Part[]; wires: Wire[] }

export function toNetlist(_spec: IntentSpec): Netlist {
  throw new Error('toNetlist: not written yet')
}

export function toTscircuit(_netlist: Netlist): string {
  throw new Error('toTscircuit: not written yet')
}
