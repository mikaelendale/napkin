// Sample circuit in the compiler's output format: a complete index.tsx module, no imports.
// The full cat badge from scripts/probe-parts.ts: 45 mm circle, press the nose to light both eyes.
// Used by the ?dev=board page until core/compile.ts lands.
export default () => (
  <board
    outline={[
      { x: 22.50, y: 0.00 },
      { x: 22.31, y: 2.94 },
      { x: 21.73, y: 5.82 },
      { x: 20.79, y: 8.61 },
      { x: 19.49, y: 11.25 },
      { x: 17.85, y: 13.70 },
      { x: 15.91, y: 15.91 },
      { x: 13.70, y: 17.85 },
      { x: 11.25, y: 19.49 },
      { x: 8.61, y: 20.79 },
      { x: 5.82, y: 21.73 },
      { x: 2.94, y: 22.31 },
      { x: 0.00, y: 22.50 },
      { x: -2.94, y: 22.31 },
      { x: -5.82, y: 21.73 },
      { x: -8.61, y: 20.79 },
      { x: -11.25, y: 19.49 },
      { x: -13.70, y: 17.85 },
      { x: -15.91, y: 15.91 },
      { x: -17.85, y: 13.70 },
      { x: -19.49, y: 11.25 },
      { x: -20.79, y: 8.61 },
      { x: -21.73, y: 5.82 },
      { x: -22.31, y: 2.94 },
      { x: -22.50, y: 0.00 },
      { x: -22.31, y: -2.94 },
      { x: -21.73, y: -5.82 },
      { x: -20.79, y: -8.61 },
      { x: -19.49, y: -11.25 },
      { x: -17.85, y: -13.70 },
      { x: -15.91, y: -15.91 },
      { x: -13.70, y: -17.85 },
      { x: -11.25, y: -19.49 },
      { x: -8.61, y: -20.79 },
      { x: -5.82, y: -21.73 },
      { x: -2.94, y: -22.31 },
      { x: -0.00, y: -22.50 },
      { x: 2.94, y: -22.31 },
      { x: 5.82, y: -21.73 },
      { x: 8.61, y: -20.79 },
      { x: 11.25, y: -19.49 },
      { x: 13.70, y: -17.85 },
      { x: 15.91, y: -15.91 },
      { x: 17.85, y: -13.70 },
      { x: 19.49, y: -11.25 },
      { x: 20.79, y: -8.61 },
      { x: 21.73, y: -5.82 },
      { x: 22.31, y: -2.94 },
    ]}
  >
    <battery name="BAT1" footprint="kicad:Battery/BatteryHolder_Keystone_3002_1x2032" layer="bottom" pcbX={0} pcbY={-4} />
    <switch name="SW_PWR" spdt footprint="kicad:Button_Switch_SMD/SW_SPDT_PCM12" layer="bottom" pcbX={0} pcbY={14} />
    <pushbutton name="SW1" footprint="kicad:Button_Switch_SMD/SW_Push_1P1T_XKB_TS-1187A" pcbX={0} pcbY={-2} />
    <led name="LED1" color="red" footprint="0603" supplierPartNumbers={{ jlcpcb: ["C2286"] }} pcbX={-8} pcbY={7} />
    <led name="LED2" color="red" footprint="0603" supplierPartNumbers={{ jlcpcb: ["C2286"] }} pcbX={8} pcbY={7} />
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
    <trace from=".BAT1 > .pin2" to="net.GND" />
  </board>
)
