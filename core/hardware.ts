// Fixed circuit: battery -> master switch -> rail. Per group: rail -> (button | slide switch | nothing) -> group line.
// Each LED has its own resistor off its group's line. See docs/PLAN.md "Hardware vocabulary".
import { LIMITS, type LedColor } from './schema.js'

/**
 * Typical forward voltage at ~2 mA. Replace with the datasheet value of the LED you pick.
 * Green must be a ~570 nm (GaP / AlInGaP) part. A "true green" 525 nm InGaN LED needs ~3 V and won't run off a coin cell.
 */
export const LED_VF: Record<LedColor, number> = {
  red: 1.9,
  orange: 2.0,
  yellow: 2.0,
  green: 2.1,
}

const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2]

/** (supply - Vf) / target current, rounded UP to the next E12 value, in ohms. */
export function resistorFor(color: LedColor, ma: number = LIMITS.ledTargetMa): number {
  const ideal = (LIMITS.supplyVolts - LED_VF[color]) / (ma / 1000)
  const decade = 10 ** Math.floor(Math.log10(ideal))
  const step = E12.find((v) => v * decade >= ideal - 1e-9) ?? 10
  return Math.round(step * decade)
}
