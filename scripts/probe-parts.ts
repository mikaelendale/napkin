// Phase 0 parts probe: build each Napkin part alone, then one full badge,
// and print pin names, footprint, side, errors and build time.
// Run: pnpm exec tsx scripts/probe-parts.ts   (results: docs/parts.md)
import { CircuitRunner } from "@tscircuit/eval"

type El = Record<string, any>

const BAT = `footprint="kicad:Battery/BatteryHolder_Keystone_3002_1x2032"`
const SLIDE = `spdt footprint="kicad:Button_Switch_SMD/SW_SPDT_PCM12"`
const BUTTON = `footprint="kicad:Button_Switch_SMD/SW_Push_1P1T_XKB_TS-1187A"`
const LED = (color: string, jlc: string) => `color="${color}" footprint="0603" supplierPartNumbers={{ jlcpcb: ["${jlc}"] }}`

const N = 48
const circle = Array.from({ length: N }, (_, i) => {
  const a = (2 * Math.PI * i) / N
  return `{x:${(22.5 * Math.cos(a)).toFixed(2)},y:${(22.5 * Math.sin(a)).toFixed(2)}}`
}).join(",")

const cases: { label: string; board?: string; jsx: string }[] = [
  { label: "battery holder, back", jsx: `<battery name="BAT1" ${BAT} layer="bottom" />` },
  { label: "slide switch, back", jsx: `<switch name="SW_PWR" ${SLIDE} layer="bottom" />` },
  { label: "tactile button, front", jsx: `<pushbutton name="SW1" ${BUTTON} />` },
  {
    label: "LED front + resistor back",
    jsx: `
      <led name="LED1" ${LED("red", "C2286")} pcbX={-3} />
      <resistor name="R1" resistance="510" footprint="0603" layer="bottom" pcbX={3} />
      <resistor name="R2" resistance="510" footprint="0603" layer="bottom" pcbX={3} pcbY={4} />
      <trace from=".R1 > .pin2" to=".LED1 > .anode" />
      <trace from=".LED1 > .cathode" to=".R2 > .pin1" />`,
  },
  {
    label: "full cat badge: 45 mm circle, press nose to light 2 eyes",
    board: `<board outline={[${circle}]}>`,
    jsx: `
      <battery name="BAT1" ${BAT} layer="bottom" pcbX={0} pcbY={-4} />
      <switch name="SW_PWR" ${SLIDE} layer="bottom" pcbX={0} pcbY={14} />
      <pushbutton name="SW1" ${BUTTON} pcbX={0} pcbY={-2} />
      <led name="LED1" ${LED("red", "C2286")} pcbX={-8} pcbY={7} />
      <led name="LED2" ${LED("red", "C2286")} pcbX={8} pcbY={7} />
      <resistor name="R1" resistance="510" footprint="0603" layer="bottom" pcbX={-8} pcbY={9} />
      <resistor name="R2" resistance="510" footprint="0603" layer="bottom" pcbX={8} pcbY={9} />
      <trace from=".BAT1 > .pin1" to=".SW_PWR > .pin2" />
      <trace from=".SW_PWR > .pin1" to="net.VCC" />
      <trace from=".SW1 > .pin1" to="net.VCC" />
      <trace from=".SW1 > .pin2" to="net.EYES" />
      <trace from=".R1 > .pin1" to="net.EYES" />
      <trace from=".R2 > .pin1" to="net.EYES" />
      <trace from=".R1 > .pin2" to=".LED1 > .anode" />
      <trace from=".R2 > .pin2" to=".LED2 > .anode" />
      <trace from=".LED1 > .cathode" to="net.GND" />
      <trace from=".LED2 > .cathode" to="net.GND" />
      <trace from=".BAT1 > .pin2" to="net.GND" />`,
  },
]

function summarize(cj: El[]) {
  const out: string[] = []
  for (const c of cj.filter((e) => e.type === "source_component")) {
    const ports = cj
      .filter((e) => e.type === "source_port" && e.source_component_id === c.source_component_id)
      .map((p) => `${p.name}${p.port_hints?.length ? `[${p.port_hints.join("|")}]` : ""}`)
    const pcb = cj.find((e) => e.type === "pcb_component" && e.source_component_id === c.source_component_id)
    out.push(`  ${c.name} (${c.ftype}) layer=${pcb?.layer ?? "none"}  ports: ${ports.join(", ")}`)
  }
  const traces = cj.filter((e) => e.type === "pcb_trace").length
  const vias = cj.filter((e) => e.type === "pcb_via").length
  out.push(`  ${traces} pcb traces, ${vias} vias`)
  for (const e of cj.filter((e) => /_error$/.test(e.type))) out.push(`  ! ${e.type}: ${String(e.message ?? "").slice(0, 200)}`)
  return out.join("\n")
}

for (const { label, board, jsx } of cases) {
  const code = `circuit.add(${board ?? `<board width="40mm" height="40mm">`}${jsx}</board>)`
  const t0 = performance.now()
  try {
    const runner = new CircuitRunner()
    await runner.execute(code)
    await runner.renderUntilSettled()
    const cj = (await runner.getCircuitJson()) as El[]
    console.log(`\n== ${label}  (${Math.round(performance.now() - t0)} ms)`)
    console.log(summarize(cj))
  } catch (err) {
    console.log(`\n== ${label}  FAILED after ${Math.round(performance.now() - t0)} ms: ${(err as Error).message?.slice(0, 300)}`)
  }
}
