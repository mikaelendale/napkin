# Parts: pin names and footprints

Probed 5 Dec with `scripts/probe-parts.ts` (@tscircuit/eval 0.0.1878 + @tscircuit/core 0.0.2502). Every part below builds with 0 errors, and so does the full badge at the bottom.

## Before anything runs: fix the tscircuit install

As installed, `@tscircuit/eval` pulls in `@tscircuit/core` 0.0.2293. That version imports `analogEyeDiagramProps`, which the current `@tscircuit/props` (0.0.748) no longer exports, so every build dies on load. The fix that worked:

- add `@tscircuit/core@latest` (0.0.2502 worked) as a direct dependency, plus its peers (`pnpm add` them; the list is in core's `peerDependencies`, and Node also needed `circuit-json-to-gltf`, `@tscircuit/soup-util`, `@tscircuit/infer-cable-insertion-point`, `@tscircuit/copper-pour-solver`, `@tscircuit/miniflex`, `minicssgrid`, `spicey`, `@tscircuit/krt-wasm`)
- make sure only one React 19 is installed. With two copies, every build fails with "A React Element from an older version of React was rendered". The project currently has both react@18.3.1 and react@19.3.1; a pnpm `overrides: { react: <one 19.x> }` fixes it.

## The four parts

| Part | Element and props | Pins to wire | Size | Side |
| --- | --- | --- | --- | --- |
| CR2032 holder | `<battery footprint="kicad:Battery/BatteryHolder_Keystone_3002_1x2032" layer="bottom" />` | `pin1` = + (`pos`/`anode`), `pin2` = − (`neg`/`cathode`). `pin1_internal_1` is the second + tab; leave it. | 30.7 × 17.8 mm pads | back |
| Master on/off | `<switch spdt footprint="kicad:Button_Switch_SMD/SW_SPDT_PCM12" layer="bottom" />` | `pin2` = common (middle), `pin1` = on side. `pin3` unused. 4 mounting pads have no pins. | 8.3 × 4.0 mm | back |
| Press button | `<pushbutton footprint="kicad:Button_Switch_SMD/SW_Push_1P1T_XKB_TS-1187A" />` | `pin1`, `pin2`. `pin1_internal_1` / `pin2_internal_1` are the same contacts doubled; leave them. | 7.0 × 4.5 mm | front |
| LED | `<led color="red" footprint="0603" supplierPartNumbers={{ jlcpcb: ["C2286"] }} />` | `anode` (= `pin1`), `cathode` (= `pin2`) | 0603 | front |
| Resistor | `<resistor resistance="510" footprint="0603" layer="bottom" />` | `pin1`, `pin2` | 0603 | back |

`layer="bottom"` works: the component, its pads and its 3D model all land on the back. Parts on opposite sides can overlap (button over the battery is fine).

The slide switch (`toggle` trigger) uses the same PCM12 part as the master switch.

## LED parts (JLCPCB) per colour

Each LED needs an explicit `supplierPartNumbers`. Without one, tscircuit picks a supplier part itself (C3030991 for red) whose pin 1 is the cathode and reports `source_component_misconfigured_error`. These four build with 0 errors:

| Colour | JLCPCB part | Forward voltage (datasheet) | Resistor at ~2 mA from 3.0 V |
| --- | --- | --- | --- |
| red | C2286 (KT-0603R) | 1.8–2.4 V | 510 Ω |
| orange | C434425 (SZYY0603O) | 1.8–2.4 V | 510 Ω |
| yellow | C2986063 (19-217/Y5C-AP1Q2/6T) | 2.0 V | 510 Ω |
| green | C2986030 (19-217/G7C-AN1P2/6T), **yellow-green 575 nm** | 2.0 V | 510 Ω |

**Green is yellow-green.** JLC's "green" 0603 LEDs are emerald InGaN parts at 2.6–3.3 V, the same problem as blue on a coin cell. On the coin cell, "green" has to mean yellow-green; true green joins blue/white/pink in the USB-C stretch.

These have pin 1 = cathode and fail the polarity check unless you add `pinLabels={{ pin1: "cathode", pin2: "anode" }}`: C965800 (orange), C965802 (yellow), C965805 (yellow-green), C111340 (orange).

## Build time

| Build | Time (Node, main thread) |
| --- | --- |
| A KiCad-footprint part alone | 0.05–1.2 s (footprint fetched over the network) |
| LED + resistor | about 2.5 s (supplier lookup over the network) |
| Full badge: 45 mm circle, battery, master switch, button, 2 LEDs, 2 resistors, autorouted on 2 layers | 2.7 s, 8 traces, 6 vias, 0 errors |

So the builder needs the network: KiCad footprints and supplier checks are fetched at build time.

## Footprint search

`tsci search` needs Bun, which isn't installed. Running the CLI with Node works with no login: `node node_modules/@tscircuit/cli/dist/cli/main.js search "CR2032" --jlcpcb` (also `--kicad`).

JLC stock leaders, if you ever order assembled boards: CR2032 holder CR2032-BS-6-1 (C70377), slide switch MSK12C02 (C431540, KiCad `SW_SPDT_Shouhan_MSK12C02` exposes its 4 mounting pads as pins 4–7), tactile button TS-1187A-B-A-B (C318884, matches the KiCad footprint above).

## Gotchas

- `<battery standard="CR2032">`, a bare `<led>`, `<pushbutton>` or `<switch>` give **no footprint** (`pcb_missing_footprint_error`). Always pass `footprint`.
- The built-in `footprint="pushbutton"` is a 6 × 8 mm through-hole part with 4 pins; skip it.
- A net with only one port gives `pcb_port_not_connected_error`. Every net needs 2+ ports.
- Expect warnings on every build (missing schematic sheet, missing manufacturer part number, unconnected spare pins). Only `*_error` types matter.
- Board outline as a 48-point circle via `<board outline={[...]}>` works.

## 3D models

- The KiCad 3D models that tscircuit links for the coin-cell holder, slide switch and 6 mm pushbutton footprints 404, and the STEP fallback needs a CDN. So `core/hardware.ts` holds simple jscad bodies in `CAD_MODELS`, and `core/compile.ts` emits them as `cadModel={{ jscad: … }}`. That replaces the model URLs, so only `model_jscad` is left.
- Each jscad model gets one colour. The second colour (button cap, switch lever, the coin itself) and the LED glow domes are added by the viewer only, in `src/board/dress.ts`. The circuit JSON from the build stays unchanged.
- jscad-planner has no `ellipsoid`. Use `scale` on a `sphere` instead.
