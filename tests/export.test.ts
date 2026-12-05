// Fabrication zip: build the cat for real (needs the network, ~3 s), export it, unzip it and check every file.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { before, describe, test } from 'node:test'
import JSZip from 'jszip'
import { compile } from '../core/compile.js'
import { IntentSpec } from '../core/schema.js'
import { footprintsFromCode, makeFabZip, outlineSize, safeName } from '../src/lib/export.js'

// Loaded by name so `tsc -b` (nodenext) doesn't type-check tscircuit's shipped .ts sources.
type Runner = {
  executeWithFsMap(o: { fsMap: Record<string, string>; mainComponentPath: string }): Promise<void>
  renderUntilSettled(): Promise<void>
  getCircuitJson(): Promise<unknown[]>
}
const EVAL = '@tscircuit/eval'
const { CircuitRunner } = (await import(EVAL)) as { CircuitRunner: new () => Runner }

const NAME = 'napkin-cat-badge'
const LAYERS = ['F_Cu', 'B_Cu', 'F_Mask', 'B_Mask', 'F_SilkScreen', 'B_SilkScreen', 'F_Paste', 'B_Paste', 'Edge_Cuts']

describe('fabrication zip (cat)', () => {
  const spec = IntentSpec.parse(JSON.parse(readFileSync(new URL('../fixtures/cat.json', import.meta.url), 'utf8')))
  const compiled = compile(spec)
  let zip: JSZip
  let inner: JSZip
  const text = (path: string) => zip.file(path)!.async('string')

  before(async () => {
    const runner = new CircuitRunner()
    await runner.executeWithFsMap({ fsMap: { 'index.tsx': compiled.code }, mainComponentPath: 'index.tsx' })
    await runner.renderUntilSettled()
    const circuitJson = await runner.getCircuitJson()
    const blob = await makeFabZip(circuitJson, { code: compiled.code, name: NAME })
    assert.equal(blob.type, 'application/zip')
    zip = await JSZip.loadAsync(await blob.arrayBuffer())
    inner = await JSZip.loadAsync(await zip.file(`${NAME}-gerbers.zip`)!.async('uint8array'))
  })

  test('has every expected file, none empty', async () => {
    const expected = [
      'README.txt',
      'bom.csv',
      'cpl.csv',
      `${NAME}.tsx`,
      `${NAME}-gerbers.zip`,
      `gerbers/${NAME}-PTH.drl`,
      `gerbers/${NAME}-NPTH.drl`,
      ...LAYERS.map((l) => `gerbers/${NAME}-${l}.gbr`),
    ]
    for (const path of expected) {
      const f = zip.file(path)
      assert.ok(f, `missing ${path}`)
      assert.ok((await f.async('uint8array')).length > 0, `${path} is empty`)
    }
    assert.equal(zip.file(`gerbers/${NAME}-F_Fab.gbr`), null, 'fab notes are left out')
  })

  test('the upload zip holds exactly the Gerber and drill files', async () => {
    const innerFiles = Object.keys(inner.files).sort()
    const gerberDir = Object.keys(zip.files).filter((p) => p.startsWith('gerbers/') && !p.endsWith('/')).map((p) => p.slice(8)).sort()
    assert.deepEqual(innerFiles, gerberDir)
  })

  test('Gerbers have valid headers and an end of file', async () => {
    for (const l of LAYERS) {
      const g = await text(`gerbers/${NAME}-${l}.gbr`)
      assert.match(g, /%FSLAX46Y46\*%/, `${l}: format statement`)
      assert.match(g, /%MOMM\*%/, `${l}: units`)
      assert.match(g, /%TF\.FileFunction,[^*]+\*%/, `${l}: file function`)
      assert.match(g.trim(), /M02\*$/, `${l}: end of file`)
    }
    assert.match(await text(`gerbers/${NAME}-F_Cu.gbr`), /FileFunction,Copper,L1,Top/)
    assert.match(await text(`gerbers/${NAME}-B_Cu.gbr`), /FileFunction,Copper,L2,Bot/)
    assert.match(await text(`gerbers/${NAME}-Edge_Cuts.gbr`), /FileFunction,Profile/)
  })

  test('the outline matches the board the compiler made', async () => {
    const { width, height } = outlineSize(await text(`gerbers/${NAME}-Edge_Cuts.gbr`))
    assert.ok(Math.abs(width - compiled.stats.widthMm) < 0.1, `width ${width} vs ${compiled.stats.widthMm}`)
    assert.ok(Math.abs(height - compiled.stats.heightMm) < 0.1, `height ${height} vs ${compiled.stats.heightMm}`)
  })

  test('drill files define their tools and drill holes', async () => {
    for (const kind of ['PTH', 'NPTH']) {
      const d = await text(`gerbers/${NAME}-${kind}.drl`)
      assert.match(d, /^M48/, `${kind}: header`)
      assert.match(d, /^T\d+C\d+(\.\d+)?$/m, `${kind}: tool definition`)
      assert.match(d, /^X-?\d+(\.\d+)?Y-?\d+(\.\d+)?$/m, `${kind}: at least one hole`)
      assert.match(d.trim(), /M30$/, `${kind}: end of file`)
    }
  })

  test('BOM groups identical parts and carries JLCPCB part numbers', async () => {
    const bom = await text('bom.csv')
    const lines = bom.trim().split('\r\n')
    assert.equal(lines[0], '"Comment","Designator","Footprint","JLCPCB Part #"')
    assert.ok(lines.includes('"LED red","LED1,LED2","0603","C2286"'), bom)
    assert.ok(lines.some((l) => /^"510R","R1,R2","0603","C\d+"$/.test(l)), bom)
    assert.ok(lines.some((l) => l.startsWith('"Tactile button","SW1","SW_Push_1P1T_XKB_TS-1187A","C318884"')), bom)
    assert.ok(lines.some((l) => l.startsWith('"CR2032 holder","BAT1","BatteryHolder_Keystone_3002_1x2032"')), bom)
  })

  test('CPL has one row per part with side and position', async () => {
    const lines = (await text('cpl.csv')).trim().split('\r\n')
    assert.equal(lines[0], '"Designator","Mid X","Mid Y","Layer","Rotation"')
    assert.equal(lines.length - 1, compiled.netlist.parts.length)
    const row = (ref: string) => lines.find((l) => l.startsWith(`"${ref}",`))!
    assert.match(row('LED1'), /"Top"/)
    assert.match(row('R1'), /"Bottom"/)
    assert.match(row('BAT1'), /"Bottom"/)
    const led1 = compiled.netlist.parts.find((p) => p.ref === 'LED1')!
    assert.ok(row('LED1').includes(`"${led1.x.toFixed(3)}mm"`), row('LED1'))
  })

  test('README and source are included', async () => {
    const readme = await text('README.txt')
    assert.match(readme, /CR2032/)
    assert.match(readme, /yellow-green/)
    assert.match(readme, /50 x 50 mm/)
    assert.equal(await text(`${NAME}.tsx`), compiled.code)
  })
})

test('safeName makes a clean file stem', () => {
  assert.equal(safeName('Napkin: Cat Badge!'), 'napkin-cat-badge')
  assert.equal(safeName('***'), 'napkin-board')
})

test('footprintsFromCode reads each part footprint from the source', () => {
  const fp = footprintsFromCode('<battery name="BAT1" footprint="kicad:Battery/BatteryHolder_Keystone_3002_1x2032" /><led name="LED1" footprint="0603" />')
  assert.equal(fp.get('BAT1'), 'BatteryHolder_Keystone_3002_1x2032')
  assert.equal(fp.get('LED1'), '0603')
})
