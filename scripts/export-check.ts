// Build a fixture, make its fabrication zip and list what's inside.
// Run: pnpm exec tsx scripts/export-check.ts [fixture=cat]   ->  samples/export/napkin-<fixture>-badge.zip
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import JSZip from 'jszip'
import { buildErrors, compile } from '../core/compile.js'
import { IntentSpec } from '../core/schema.js'
import { makeFabZip, outlineSize } from '../src/lib/export.js'

const EVAL = '@tscircuit/eval'
const { CircuitRunner } = (await import(EVAL)) as {
  CircuitRunner: new () => {
    executeWithFsMap(o: { fsMap: Record<string, string>; mainComponentPath: string }): Promise<void>
    renderUntilSettled(): Promise<void>
    getCircuitJson(): Promise<unknown[]>
  }
}

const fixture = process.argv[2] ?? 'cat'
const name = `napkin-${fixture}-badge`
const spec = IntentSpec.parse(JSON.parse(readFileSync(new URL(`../fixtures/${fixture}.json`, import.meta.url), 'utf8')))
const compiled = compile(spec)

const t0 = Date.now()
const runner = new CircuitRunner()
await runner.executeWithFsMap({ fsMap: { 'index.tsx': compiled.code }, mainComponentPath: 'index.tsx' })
await runner.renderUntilSettled()
const circuitJson = await runner.getCircuitJson()
const errors = buildErrors(circuitJson)
console.log(`built ${fixture} in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${errors.length} errors`)

const t1 = Date.now()
const blob = await makeFabZip(circuitJson, { code: compiled.code, name })
const bytes = new Uint8Array(await blob.arrayBuffer())
const out = new URL(`../samples/export/${name}.zip`, import.meta.url)
mkdirSync(new URL('../samples/export/', import.meta.url), { recursive: true })
writeFileSync(out, bytes)
console.log(`zip made in ${Date.now() - t1} ms, ${(bytes.length / 1024).toFixed(1)} kB -> ${out.pathname}\n`)

const zip = await JSZip.loadAsync(bytes)
for (const [path, f] of Object.entries(zip.files)) {
  if (f.dir) continue
  const size = (await f.async('uint8array')).length
  console.log(`  ${path.padEnd(44)} ${String(size).padStart(7)} B`)
}

const edge = await zip.file(`gerbers/${name}-Edge_Cuts.gbr`)!.async('string')
const { width, height } = outlineSize(edge)
const ok = Math.abs(width - compiled.stats.widthMm) < 0.1 && Math.abs(height - compiled.stats.heightMm) < 0.1
console.log(`\noutline ${width.toFixed(2)} x ${height.toFixed(2)} mm, compiler ${compiled.stats.widthMm} x ${compiled.stats.heightMm} mm: ${ok ? 'match' : 'MISMATCH'}`)
console.log('\nbom.csv\n' + (await zip.file('bom.csv')!.async('string')))
console.log('cpl.csv\n' + (await zip.file('cpl.csv')!.async('string')))
if (!ok || errors.length) process.exit(1)
