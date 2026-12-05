// Phase 0 parts probe: build each Napkin part alone on a tiny board and print
// its pin names, footprint and which side it landed on.
// Run: pnpm exec tsx scripts/probe-parts.ts
import { CircuitRunner } from "@tscircuit/eval"

type El = Record<string, any>

const cases: { label: string; jsx: string }[] = [
  {
    label: "battery, CR2032 standard, back",
    jsx: `<battery name="BAT1" standard="CR2032" layer="bottom" />`,
  },
  {
    label: "battery, default",
    jsx: `<battery name="BAT1" />`,
  },
  {
    label: "battery, KiCad Keystone 3002 holder, back",
    jsx: `<battery name="BAT1" footprint="kicad:Battery/BatteryHolder_Keystone_3002_1x2032" layer="bottom" />`,
  },
  {
    label: "LED red 0603 front + resistor 0603 back",
    jsx: `
      <led name="LED1" color="red" footprint="0603" pcbX={-3} />
      <resistor name="R1" resistance="470" footprint="0603" layer="bottom" pcbX={3} />
      <trace from=".R1 > .pin2" to=".LED1 > .anode" />`,
  },
  {
    label: "LED default",
    jsx: `<led name="LED1" color="red" />`,
  },
  {
    label: "pushbutton default",
    jsx: `<pushbutton name="SW1" />`,
  },
  {
    label: "pushbutton footprint=pushbutton",
    jsx: `<pushbutton name="SW1" footprint="pushbutton" />`,
  },
  {
    label: "switch spst default",
    jsx: `<switch name="SW2" spst />`,
  },
  {
    label: "switch spst, KiCad slide CHS-01A, back",
    jsx: `<switch name="SW2" spst footprint="kicad:Button_Switch_SMD/SW_DIP_SPSTx01_Slide_Copal_CHS-01A_W5.08mm_P1.27mm_JPin" layer="bottom" />`,
  },
  {
    label: "switch spdt default",
    jsx: `<switch name="SW3" spdt />`,
  },
]

function summarize(cj: El[]) {
  const out: string[] = []
  const comps = cj.filter((e) => e.type === "source_component")
  for (const c of comps) {
    const ports = cj
      .filter((e) => e.type === "source_port" && e.source_component_id === c.source_component_id)
      .map((p) => `${p.name}${p.pin_number != null ? `#${p.pin_number}` : ""}${p.port_hints?.length ? `[${p.port_hints.join("|")}]` : ""}`)
    const pcb = cj.find((e) => e.type === "pcb_component" && e.source_component_id === c.source_component_id)
    const pads = pcb ? cj.filter((e) => (e.type === "pcb_smtpad" || e.type === "pcb_plated_hole") && e.pcb_component_id === pcb.pcb_component_id) : []
    const padLayers = [...new Set(pads.map((p) => p.layer ?? (p.layers ?? []).join("+") ?? "?"))]
    out.push(
      `  ${c.name} (${c.ftype})` +
        (c.footprinter_string ? ` footprinter=${c.footprinter_string}` : "") +
        `\n    ports: ${ports.join(", ")}` +
        (pcb
          ? `\n    pcb: layer=${pcb.layer} size=${pcb.width?.toFixed?.(2)}x${pcb.height?.toFixed?.(2)}mm center=(${pcb.center?.x?.toFixed?.(2)},${pcb.center?.y?.toFixed?.(2)})` +
            `\n    pads: ${pads.length} (${[...new Set(pads.map((p) => p.type.replace("pcb_", "")))].join(",")}) on ${padLayers.join(",")}`
          : "\n    pcb: none"),
    )
    const cad = cj.find((e) => e.type === "cad_component" && e.source_component_id === c.source_component_id)
    if (cad) out.push(`    cad: ${cad.footprinter_string ?? ""} ${cad.model_obj_url || cad.model_glb_url || cad.model_step_url || cad.model_jscad ? "has 3D model" : "no 3D model"}`)
  }
  const errs = cj.filter((e) => /_error$|_warning$/.test(e.type))
  for (const e of errs) out.push(`  ! ${e.type}: ${String(e.message ?? "").slice(0, 200)}`)
  return out.join("\n")
}

for (const { label, jsx } of cases) {
  const code = `circuit.add(<board width="30mm" height="30mm">${jsx}</board>)`
  const t0 = performance.now()
  try {
    const runner = new CircuitRunner()
    await runner.execute(code)
    await runner.renderUntilSettled()
    const cj = (await runner.getCircuitJson()) as El[]
    const ms = Math.round(performance.now() - t0)
    console.log(`\n== ${label}  (${ms} ms, ${cj.length} elements)`)
    console.log(summarize(cj))
  } catch (err) {
    const ms = Math.round(performance.now() - t0)
    console.log(`\n== ${label}  FAILED after ${ms} ms: ${(err as Error).message?.slice(0, 300)}`)
  }
}
