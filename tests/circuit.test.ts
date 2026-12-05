import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { checkDesign } from '../core/check.js'
import { compile } from '../core/compile.js'
import { IntentSpec } from '../core/schema.js'
import { summarize } from '../core/summary.js'
import { designPivot, onPhoto, tiltOf, turn, uprightSpec } from '../core/tilt.js'
import { circuitSpec, foundLandmarks, normalizeCode } from '../designers/circuit.js'

const circuit = IntentSpec.parse(JSON.parse(readFileSync(new URL('../fixtures/circuit-led.json', import.meta.url), 'utf8')))
// The cat the agent designed (its saved hero run), with a designed edge to turn.
const cat = IntentSpec.parse(JSON.parse(readFileSync(new URL('../samples/hero/cat.run.json', import.meta.url), 'utf8')).spec)

describe('drawn circuits', () => {
  test('normalizeCode takes off fences, wraps a bare board and refuses imports', () => {
    const fenced = normalizeCode('```tsx\n<board>\n<resistor name="R1" resistance="1k" footprint="0805" />\n</board>\n```')
    assert.equal(fenced.problem, undefined)
    assert.match(fenced.code, /^export default \(\) => \(\n<board>/)
    assert.ok(!fenced.code.includes('```'))
    assert.match(normalizeCode('import x from "left-pad"\nexport default () => (<board />)').problem ?? '', /built-in elements/)
    assert.equal(normalizeCode('import React from "react"\nexport default () => (<board></board>)').problem, undefined)
    assert.match(normalizeCode('export default () => (<group />)').problem ?? '', /no <board>/)
  })

  test('parts found on the photo become landmarks with unique snake_case ids; bad boxes are dropped', () => {
    const marks = foundLandmarks([
      { ref: 'R1', label: 'R1 · 1k', box_2d: [10, 10, 20, 20] },
      { ref: 'R1', label: 'R1 again', box_2d: [30, 30, 40, 40] },
      { ref: '9V', label: 'battery', box_2d: [50, 50, 60, 60] },
      { ref: 'D1', label: 'LED', box_2d: [10, 10, 2000, 20] },
    ])
    assert.deepEqual(
      marks.map((m) => m.id),
      ['r1', 'r1_2', 'part_9v'],
    )
  })

  test('a circuit spec passes the check, skips the light-up rules and summarises its parts', () => {
    const spec = circuitSpec({
      title: 'LED with switch',
      summary: 'A battery lights an LED through a resistor when the switch is on',
      code: circuit.circuit!.code,
      parts: circuit.circuit!.parts,
      found: [{ ref: 'B1', label: 'B1 battery', box_2d: [100, 100, 200, 200] }],
    })
    assert.deepEqual(spec.lights, [])
    assert.deepEqual(spec.shape.box_2d, [100, 100, 200, 200])
    assert.equal(checkDesign(spec).ok, true)
    assert.equal(checkDesign(circuit).ok, true)
    const s = summarize(spec)
    assert.equal(s.headline, 'A battery lights an LED through a resistor when the switch is on.')
    assert.match(s.lines[0], /^4 parts: B1 battery, R1 150Ω resistor/)
  })

  test('a circuit spec with no board in its code fails the check', () => {
    const broken = { ...circuit, circuit: { ...circuit.circuit!, code: 'export default () => null' } }
    assert.equal(checkDesign(broken).ok, false)
  })
})

describe('tilted drawings', () => {
  test('turn is a true rotation in the photo proportions, clockwise on screen', () => {
    const p = turn({ x: 600, y: 500 }, 90, { x: 500, y: 500 }, 1)
    assert.ok(Math.abs(p.x - 500) < 1e-9 && Math.abs(p.y - 600) < 1e-9) // right of the pivot turns to below it
    const back = turn(turn({ x: 320, y: 410 }, 33, { x: 500, y: 450 }, 1.5), -33, { x: 500, y: 450 }, 1.5)
    assert.ok(Math.abs(back.x - 320) < 1e-9 && Math.abs(back.y - 410) < 1e-9)
  })

  test('without a tilt nothing moves', () => {
    assert.equal(uprightSpec(cat, 1), cat)
    assert.equal(tiltOf(cat.design), 0)
  })

  test('uprightSpec turns the landmarks back about the design, drops the tilt and is idempotent', () => {
    const tilted: IntentSpec = { ...cat, design: { ...cat.design!, tilt: 30 } }
    const pivot = designPivot(tilted.design)!
    const up = uprightSpec(tilted, 1)
    assert.equal(up.design?.tilt, undefined)
    assert.equal(uprightSpec(up, 1), up)
    // each landmark, turned back onto the photo, lands where it was drawn
    up.landmarks.forEach((l, i) => {
      const c = { x: (l.box_2d[1] + l.box_2d[3]) / 2, y: (l.box_2d[0] + l.box_2d[2]) / 2 }
      const o = tilted.landmarks[i].box_2d
      const onPhotoAgain = turn(c, 30, pivot, 1)
      assert.ok(Math.abs(onPhotoAgain.x - (o[1] + o[3]) / 2) < 1e-6)
      assert.ok(Math.abs(onPhotoAgain.y - (o[0] + o[2]) / 2) < 1e-6)
    })
    assert.equal(onPhoto([{ x: 1, y: 2 }], cat.design, 1)[0].x, 1)
  })

  test('a tilted design still compiles to the same upright board as the untilted one', () => {
    const tilted: IntentSpec = { ...cat, design: { ...cat.design!, tilt: 0.5 } } // under a degree: no tilt
    assert.deepEqual(compile(tilted).netlist.board.outline, compile(cat).netlist.board.outline)
  })
})
