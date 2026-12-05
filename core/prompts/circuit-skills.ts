// Skills for drawn schematics and wiring sketches, built as their real circuit (build_circuit, designers/circuit.ts).
// Everything here was checked against the installed tscircuit on 5 Dec 2026: every footprint builds, and every pin
// name is the one tscircuit gives that part (scripts/gen-tscircuit-refs.ts copies tscircuit's own docs alongside).
import { TSCIRCUIT_REFS } from './tscircuit-refs.js'

const READING_SCHEMATICS = `# Reading a schematic or a wiring sketch
Read it part by part, then wire by wire. Zoom with look_closer on anything small: values, pin numbers, labels, a symbol you are unsure of.

## Symbols
- Resistor: a zig-zag, or a small rectangle. Value beside it: 220, 1k, 4k7 (= 4.7k), 10K, 1M. An arrow through it or a third lead to its middle: a potentiometer.
- Capacitor: two parallel plates. One plate curved or a + mark: polarised (electrolytic), and the + side matters. Values: 100n, 0.1u, 10µF, 470uF.
- Inductor / coil: a row of bumps or loops.
- Diode: a triangle pointing into a bar. Current flows from the flat side of the triangle (anode) to the bar (cathode). A zener has a bent bar.
- LED: a diode with two little arrows pointing OUT. Arrows pointing IN: a photodiode or light sensor.
- Battery: long and short parallel lines; the long line is +. Several pairs: a multi-cell battery. Written voltage (9V, 3V, 2xAA) sets its voltage.
- DC supply: a circle with + and -, or VCC / +5V / +12V at the top of a wire.
- Ground: a stack of shrinking lines, or a triangle, or GND / 0V. Every ground symbol is the same net.
- Switch: a lever hinged at one contact, open at the other. Push button: a bar above two contacts. A selector (one common, two outs): SPDT.
- Lamp or bulb: a circle with an X or a loop inside. Buzzer, speaker, motor (M in a circle), relay coil, microphone, antenna, solar cell: parts that sit off the board, wired to it.
- Transistor: a circle (sometimes) with three leads: base on the flat side, collector and emitter on the slanted side. Arrow on the emitter pointing OUT: NPN. Pointing IN: PNP. A MOSFET has a gate drawn apart from the channel (drain, source).
- Chip / IC: a box with numbered pins and a part number (NE555, LM358, ATtiny85, 7805, LM317). An op-amp is a triangle with + and - inputs.
- Crystal: a thin rectangle between two plates. Fuse: a rectangle with a line through it, or an S curve.

## Wires
- A dot where lines meet is a connection. Lines that cross with no dot are NOT connected (a little hump also means not connected).
- Two places with the same label (VCC, GND, OUT, A) are one net even with no line between them.
- A pictorial sketch (drawn batteries, bulbs, switches, wires as curves): follow each wire from end to end; the drawing is the circuit.

## Build what it shows
- Keep the drawing's own names (R1, C2, Q1) and values. A part with no value: pick the usual one and say so in a note (an LED's resistor: 470 for 5 to 9 V, 150 for 3 V; a timing capacitor: 10µF).
- A lamp or bulb on a board is an LED with its series resistor: build it that way and add a note.
- Parts that live off the board (a motor, speaker, buzzer, lamp you keep, sensor, mains): a 2-pin header (pinheader, pinCount 2) for its wires, named after it, with a note.
- Mains voltage, transformers, relays switching mains: never on the board. Put it in unsupported with one plain reason, and build the low-voltage part.
- A big schematic (more than about 20 parts, a whole computer): build its core or its first section, the part a person would build first, and say in a note what was left out. Never return nothing.`

const CIRCUIT_BASICS = `# Circuit basics for choosing values
- Ohm's law: V = I x R. An LED's resistor: R = (supply - LED drop) / current. LED drop: red, orange, yellow about 2 V; green, blue, white about 3 V. Aim for 5 to 10 mA. 9 V and red: (9 - 2) / 0.01 = 700, so 680 or 1k. 5 V and red: 330. 3 V coin cell and red: 100 to 150.
- Every LED needs its own resistor in series unless the drawing clearly shares one.
- Common resistor values: 100, 150, 220, 330, 470, 680, 1k, 2.2k, 4.7k, 10k, 22k, 47k, 100k, 1M.
- Batteries: a coin cell (CR2032) is 3 V; two AA are 3 V; a 9 V battery is 9 V. A 5 V supply from USB.
- Voltage divider: Vout = Vin x R2 / (R1 + R2).
- NE555 astable (a blinker): pins 1 GND, 2 TRIG, 3 OUT, 4 RESET (tie to VCC), 5 CTRL (10n to GND), 6 THRES (tied to 2), 7 DISCH, 8 VCC. R1 from VCC to 7, R2 from 7 to 6, C from 6 to GND. Blink rate about 1.44 / ((R1 + 2 x R2) x C): 1k, 47k, 10µF blinks about 1.5 times a second.
- NPN transistor as a switch: emitter to GND, load between + and collector, base through 1k to 10k from the signal.
- Decoupling: a 100n capacitor across each chip's VCC and GND.
- Polarity matters for batteries, LEDs, diodes and electrolytic capacitors: check each one against the drawing.`

const TSCIRCUIT = `# Writing tscircuit for build_circuit
Write one module: export default () => (<board>…</board>). Only tscircuit's built-in elements: no imports, no npm packages, no helper functions. Leave out pcbX and pcbY: parts are placed and routed for you. Leave <board> without width and height: it sizes itself.

## Parts that build (footprints checked), with their pin names
| Drawing shows | Element | Pins |
|---|---|---|
| resistor | <resistor name="R1" resistance="1k" footprint="0805" /> | pin1, pin2 |
| capacitor | <capacitor name="C1" capacitance="100nF" footprint="0805" /> | pin1, pin2 |
| electrolytic | <capacitor name="C2" capacitance="100uF" polarized footprint="0805" /> | pos, neg |
| LED | <led name="D1" color="red" footprint="0805" /> | anode, cathode |
| diode | <diode name="D2" footprint="sod123" /> | anode, cathode |
| battery or DC input | <battery name="B1" voltage="9V" footprint="pinrow2" /> | pos, neg |
| switch (on/off) | <switch name="SW1" spst footprint="pinrow2" /> | pin1, pin2 |
| switch (SPDT) | <switch name="SW2" spdt footprint="pinrow3" /> | pin1, pin2 (common), pin3 |
| push button | <pushbutton name="SW3" footprint="pushbutton" /> | pin1, pin2 |
| potentiometer | <potentiometer name="RV1" maxResistance="10k" footprint="pinrow3" /> | pin1, pin2 (wiper), pin3 |
| NPN / PNP | <transistor name="Q1" type="npn" footprint="sot23" /> | base, collector, emitter |
| MOSFET | <mosfet name="M1" channelType="n" mosfetMode="enhancement" footprint="sot23" /> | gate, drain, source |
| inductor | <inductor name="L1" inductance="10uH" footprint="0805" /> | pin1, pin2 |
| fuse | <fuse name="F1" currentRating="1A" footprint="1206" /> | pin1, pin2 |
| crystal | <crystal name="X1" frequency="16MHz" loadCapacitance="18pF" footprint="hc49" /> | pin1, pin2 |
| op-amp | <opamp name="U2" footprint="soic8" /> | non_inverting_input, inverting_input, output, positive_supply, negative_supply |
| chip (555, 7805, any IC) | <chip name="U1" footprint="dip8" pinLabels={{ pin1: "GND", pin2: "TRIG", … pin8: "VCC" }} /> | its pinLabels |
| off-board part (motor, speaker, buzzer, lamp) | <pinheader name="J1" pinCount={2} footprint="pinrow2" /> | pin1, pin2 |
Other chip footprints: dip8, dip14, dip16, soic8, soic14, to220 (3 pins: give pinLabels), sot23. Name parts like the drawing (R1, C1, D1, Q1, U1, SW1, B1, J1).

## Connections
- <trace from=".R1 > .pin2" to=".D1 > .anode" /> joins two pins. Every wire in the drawing is a trace.
- A net joins many pins: <trace from=".B1 > .neg" to="net.GND" />, then every other ground pin to net.GND too. Use net.GND and net.VCC (or net.V9, net.OUT) for rails and labels; a net name is letters, digits and _.
- Wire every pin the drawing wires; leave unused chip pins unconnected.
- Never write a trace from a pin to itself, or two traces for the same pair.

## Schematic layout (so the schematic reads like the drawing)
Place parts with schX and schY (schematic units, about 1 per part width) roughly where the drawing puts them: left to right, top to bottom (schY grows upwards). schRotation={90} stands a two-pin part upright. Without schX and schY, parts pile up.

## Errors and fixes
- "extends outside board boundaries": the board sizes itself; build_circuit already adds a margin. If it stays, give <board width="40mm" height="30mm">.
- "Could not determine required" / "Invalid footprint": use a footprint from the table.
- "port not found" / a selector matches nothing: use the pin names from the table (.anode, not .pin1, for LEDs and diodes; .pos and .neg for batteries).
- Autorouting failed or traces overlap: give the board more room (width and height), or fewer parts per net.
Reference files (skill_read): SYNTAX.md, FOOTPRINTS.md and elements/<name>.md for any element above (tscircuit's own docs, MIT).`

export const CIRCUIT_SKILLS = {
  'reading-schematics': {
    description:
      'How to read a drawn schematic or a wiring sketch: every symbol, how wires and labels join, and what to build when a part can not go on a board. Load it when the drawing is a circuit.',
    body: READING_SCHEMATICS,
  },
  'circuit-basics': {
    description: 'Choosing missing values: LED resistors, batteries, the 555 blinker, transistor switches, dividers. Load it when the drawing leaves values out.',
    body: CIRCUIT_BASICS,
  },
  tscircuit: {
    description:
      "How to write the tscircuit code build_circuit runs: parts that build with their footprints and pin names, traces and nets, schematic layout, and the fixes for build errors. Load it before your first build_circuit. Has tscircuit's own docs as reference files.",
    body: TSCIRCUIT,
    references: TSCIRCUIT_REFS,
  },
} as const
