// "Download files": everything needed to order the badge from JLCPCB, in one zip. Runs in the browser and in Node.
//
//   <name>-gerbers.zip   upload this to JLCPCB to order the bare board
//   gerbers/             the same Gerber + Excellon files, unzipped
//   bom.csv, cpl.csv     JLCPCB assembly: parts list and positions
//   <name>.tsx           the tscircuit source
//   README.txt
import { convertCircuitJsonToGerberFiles } from 'circuit-json-to-gerber'
import JSZip from 'jszip'

type El = { type: string; [k: string]: any }

export type FabOptions = {
  code: string // tscircuit index.tsx source (also the source of each part's footprint name)
  name: string // file name stem, e.g. "napkin-cat-badge"
}

/** LCSC parts found by searching JLCPCB (docs/parts.md) for footprints tscircuit gives no supplier part for. */
const KNOWN_LCSC: Record<string, string> = {
  'SW_Push_1P1T_XKB_TS-1187A': 'C318884', // TS-1187A-B-A-B
}

// Fabrication notes (F_Fab/B_Fab) are for people, not the fab: a fab could read them as extra layers.
const SKIP_LAYERS = new Set(['F_Fab.gbr', 'B_Fab.gbr'])

/** File stem safe for every OS and for JLCPCB's uploader. */
export function safeName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'napkin-board'
  )
}

/** Gerber and drill files, named the way KiCad names them (JLCPCB recognises these): <name>-F_Cu.gbr, <name>-PTH.drl. */
export function gerberFiles(circuitJson: unknown[], name: string): Record<string, string> {
  const raw = convertCircuitJsonToGerberFiles(circuitJson as any) as Record<string, string>
  const out: Record<string, string> = {}
  for (const [file, contents] of Object.entries(raw)) {
    if (SKIP_LAYERS.has(file) || !contents) continue
    if (file.endsWith('.gbr')) out[`${name}-${file}`] = contents
    else if (file === 'drill-L1-L2.drl') out[`${name}-PTH.drl`] = contents
    else if (file === 'drill_npth.drl') out[`${name}-NPTH.drl`] = contents
    else out[`${name}-${file}`] = contents
  }
  return out
}

/** footprint="..." per component name, read from the tscircuit source. "kicad:Battery/X" becomes "X". */
export function footprintsFromCode(code: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const tag of code.match(/<[a-z]+\s[^>]*?name="[^"]+"[^>]*?>/g) ?? []) {
    const name = tag.match(/\bname="([^"]+)"/)?.[1]
    const fp = tag.match(/\bfootprint="([^"]+)"/)?.[1]
    if (name && fp) map.set(name, fp.replace(/^kicad:/, '').split('/').pop()!)
  }
  return map
}

type Part = {
  designator: string
  comment: string
  footprint: string
  lcsc: string
  x: number
  y: number
  layer: 'Top' | 'Bottom'
  rotation: number
}

const describe = (c: El): string => {
  switch (c.ftype) {
    case 'simple_led':
      return c.color === 'green' ? 'LED green (yellow-green 575 nm)' : `LED ${c.color ?? ''}`.trim()
    case 'simple_resistor':
      return `${c.resistance}R`
    case 'simple_power_source':
    case 'simple_battery':
      return 'CR2032 holder'
    case 'simple_switch':
      return 'Slide switch SPDT'
    case 'simple_push_button':
      return 'Tactile button'
    default:
      return c.ftype?.replace(/^simple_/, '') ?? 'part'
  }
}

/** One row per placed part: what, where, which side, and the JLCPCB part number when we have one. */
export function parts(circuitJson: unknown[], code: string): Part[] {
  const els = circuitJson as El[]
  const footprints = footprintsFromCode(code)
  const pcbBySource = new Map(els.filter((e) => e.type === 'pcb_component').map((e) => [e.source_component_id, e]))
  const rows: Part[] = []
  for (const c of els.filter((e) => e.type === 'source_component')) {
    const pcb = pcbBySource.get(c.source_component_id)
    if (!pcb) continue
    const footprint = footprints.get(c.name) ?? ''
    rows.push({
      designator: c.name,
      comment: describe(c),
      footprint,
      lcsc: c.supplier_part_numbers?.jlcpcb?.[0] ?? KNOWN_LCSC[footprint] ?? '',
      x: pcb.center.x,
      y: pcb.center.y,
      layer: pcb.layer === 'bottom' ? 'Bottom' : 'Top',
      rotation: pcb.rotation ?? 0,
    })
  }
  return rows.sort((a, b) => a.designator.localeCompare(b.designator, 'en', { numeric: true }))
}

const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n') + '\r\n'

/** JLCPCB BOM: identical parts on one row with their designators joined. */
export function bomCsv(rows: Part[]): string {
  const groups = new Map<string, { comment: string; footprint: string; lcsc: string; refs: string[] }>()
  for (const p of rows) {
    const key = `${p.comment}|${p.footprint}|${p.lcsc}`
    const g = groups.get(key) ?? { comment: p.comment, footprint: p.footprint, lcsc: p.lcsc, refs: [] }
    g.refs.push(p.designator)
    groups.set(key, g)
  }
  return csv([['Comment', 'Designator', 'Footprint', 'JLCPCB Part #'], ...[...groups.values()].map((g) => [g.comment, g.refs.join(','), g.footprint, g.lcsc])])
}

/** JLCPCB pick-and-place (CPL). */
export function cplCsv(rows: Part[]): string {
  const mm = (v: number) => `${(Math.round(v * 1000) / 1000).toFixed(3)}mm`
  return csv([['Designator', 'Mid X', 'Mid Y', 'Layer', 'Rotation'], ...rows.map((p) => [p.designator, mm(p.x), mm(p.y), p.layer, p.rotation])])
}

/** Bounding box of the board outline, read back from the Edge_Cuts Gerber (format 4.6, mm). */
export function outlineSize(edgeCuts: string): { width: number; height: number } {
  const xs: number[] = []
  const ys: number[] = []
  for (const m of edgeCuts.matchAll(/X(-?\d+)Y(-?\d+)D0[12]\*/g)) {
    xs.push(Number(m[1]) / 1e6)
    ys.push(Number(m[2]) / 1e6)
  }
  if (!xs.length) return { width: 0, height: 0 }
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

function readme(name: string, circuitJson: unknown[], rows: Part[]): string {
  const board = (circuitJson as El[]).find((e) => e.type === 'pcb_board')
  const size = board ? `${round(board.width)} x ${round(board.height)} mm` : 'see the Gerbers'
  const leds = rows.filter((p) => p.comment.startsWith('LED'))
  const ledColors = [...new Set(leds.map((p) => p.comment.replace(/^LED /, '')))].join(', ')
  const missing = rows.filter((p) => !p.lcsc)
  return [
    `Napkin board: ${name}`,
    '',
    `Board: ${size}, 2 layers, 1.6 mm FR-4.`,
    'Power: one CR2032 coin cell in the holder on the back, and an on/off switch on the back.',
    `Lights: ${leds.length} LED${leds.length === 1 ? '' : 's'} (${ledColors || 'none'}), each with its own resistor on the back.`,
    'Green LEDs are yellow-green (575 nm) parts. True green needs more voltage than a coin cell gives.',
    '',
    'Files',
    `- ${name}-gerbers.zip  Upload this to JLCPCB (or any PCB maker) to order the bare board.`,
    '- gerbers/              The same Gerber and drill files, unzipped.',
    '- bom.csv, cpl.csv      For JLCPCB assembly: the parts list and where each part goes.',
    `- ${name}.tsx          The tscircuit source of this board.`,
    '',
    missing.length
      ? `Parts with no JLCPCB part number yet: ${missing.map((p) => `${p.designator} (${p.comment}, ${p.footprint})`).join('; ')}. Solder them by hand or pick a matching part in JLCPCB's assembly step.`
      : 'Every part has a JLCPCB part number.',
    "Check part rotations in JLCPCB's assembly preview before you order.",
    '',
    'Made with Napkin. Draw what you want; we figure out the electronics.',
    '',
  ].join('\r\n')
}

const round = (v: number) => Math.round(v * 10) / 10

/** Every file in the download, by path. */
export async function makeFabFiles(circuitJson: unknown[], opts: FabOptions): Promise<Record<string, string | Uint8Array>> {
  const name = safeName(opts.name)
  const gerbers = gerberFiles(circuitJson, name)
  const inner = new JSZip()
  for (const [file, contents] of Object.entries(gerbers)) inner.file(file, contents)
  const rows = parts(circuitJson, opts.code)

  const files: Record<string, string | Uint8Array> = {
    'README.txt': readme(name, circuitJson, rows),
    [`${name}-gerbers.zip`]: await inner.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    'bom.csv': bomCsv(rows),
    'cpl.csv': cplCsv(rows),
    [`${name}.tsx`]: opts.code,
  }
  for (const [file, contents] of Object.entries(gerbers)) files[`gerbers/${file}`] = contents
  return files
}

/** The whole download as one zip. */
export async function makeFabZip(circuitJson: unknown[], opts: FabOptions): Promise<Blob> {
  const zip = new JSZip()
  for (const [path, contents] of Object.entries(await makeFabFiles(circuitJson, opts))) zip.file(path, contents)
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  return new Blob([new Uint8Array(bytes)], { type: 'application/zip' })
}
