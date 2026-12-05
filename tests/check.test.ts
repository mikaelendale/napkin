import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { BUDGET_MA, boxCenter, checkDesign, currentMa, insideShape, overlapRatio } from '../core/check.js'
import type { IntentSpec } from '../core/schema.js'

const catFixture = JSON.parse(readFileSync(new URL('../fixtures/cat.json', import.meta.url), 'utf8')) as IntentSpec

/** A fresh, valid cat spec to break one rule at a time. */
function cat(): IntentSpec {
  return {
    theme: 'cat badge',
    shape: { kind: 'circle', box_2d: [80, 120, 900, 880] },
    landmarks: [
      { id: 'left_eye', label: 'left eye', box_2d: [300, 280, 400, 400] },
      { id: 'right_eye', label: 'right eye', box_2d: [300, 600, 400, 720] },
      { id: 'nose', label: 'nose', box_2d: [470, 470, 540, 540] },
    ],
    groups: [{ id: 'eyes', trigger: 'press', control_at: 'nose' }],
    lights: [
      { at: 'left_eye', color: 'red', group: 'eyes' },
      { at: 'right_eye', color: 'red', group: 'eyes' },
    ],
    notes: [],
    unsupported: [],
  }
}

/** n lights, each on its own landmark inside the cat's circle, always on. */
function manyLights(n: number): IntentSpec {
  const s = cat()
  s.groups = [{ id: 'all', trigger: 'always' }]
  s.landmarks = Array.from({ length: n }, (_, i) => ({
    id: `spot_${i}`,
    label: `spot ${i}`,
    box_2d: [450, 200 + i * 60, 500, 240 + i * 60],
  }))
  s.lights = s.landmarks.map((l) => ({ at: l.id, color: 'yellow' as const, group: 'all' }))
  return s
}

function errorsOf(spec: unknown): string[] {
  const r = checkDesign(spec)
  assert.equal(r.ok, false, 'expected the design to fail')
  return r.errors
}

function hasError(errors: string[], ...parts: string[]) {
  assert.ok(
    errors.some((e) => parts.every((p) => e.includes(p))),
    `no error mentions ${parts.map((p) => JSON.stringify(p)).join(' + ')}. Got:\n${errors.join('\n')}`,
  )
}

describe('valid designs', () => {
  test('fixtures/cat.json passes with no errors or warnings', () => {
    assert.deepEqual(checkDesign(catFixture), { ok: true, errors: [], warnings: [] })
  })

  test('six lights on two groups pass', () => {
    const s = manyLights(6)
    s.landmarks.push({ id: 'button_spot', label: 'button', box_2d: [700, 470, 760, 530] })
    s.groups.push({ id: 'second', trigger: 'toggle', control_at: 'button_spot' })
    s.lights[5].group = 'second'
    const r = checkDesign(s)
    assert.equal(r.ok, true, r.errors.join('\n'))
  })
})

describe('errors', () => {
  test('schema: an unsupported colour names the field', () => {
    const s = cat() as unknown as { lights: { color: string }[] }
    s.lights[0].color = 'blue'
    hasError(errorsOf(s), 'lights[0].color')
  })

  test('schema: a missing field names it', () => {
    const s = cat() as Partial<IntentSpec>
    delete s.unsupported
    hasError(errorsOf(s), 'unsupported')
  })

  test('more than 6 lights', () => {
    hasError(errorsOf(manyLights(7)), '7 lights', 'Remove 1 light')
  })

  test('more than 2 groups', () => {
    const s = cat()
    s.landmarks.push({ id: 'ear', label: 'ear', box_2d: [150, 300, 220, 360] }, { id: 'chin', label: 'chin', box_2d: [700, 470, 760, 530] })
    s.groups.push({ id: 'g2', trigger: 'toggle', control_at: 'ear' }, { id: 'g3', trigger: 'press', control_at: 'chin' })
    hasError(errorsOf(s), '3 groups')
  })

  test('current over budget', () => {
    hasError(errorsOf(manyLights(7)), '14 mA', `${BUDGET_MA} mA`)
  })

  test('duplicate landmark id', () => {
    const s = cat()
    s.landmarks.push({ id: 'nose', label: 'nose again', box_2d: [600, 470, 650, 530] })
    hasError(errorsOf(s), 'Landmark id "nose"', '2 times')
  })

  test('duplicate group id', () => {
    const s = cat()
    s.landmarks.push({ id: 'chin', label: 'chin', box_2d: [700, 470, 760, 530] })
    s.groups.push({ id: 'eyes', trigger: 'toggle', control_at: 'chin' })
    hasError(errorsOf(s), 'Group id "eyes"', '2 times')
  })

  test("a light's group doesn't exist", () => {
    const s = cat()
    s.lights[0].group = 'tail_group'
    hasError(errorsOf(s), '"tail_group"', "doesn't exist")
  })

  test("a light's landmark doesn't exist", () => {
    const s = cat()
    s.lights[0].at = 'tail'
    hasError(errorsOf(s), 'landmark "tail"', "doesn't exist")
  })

  test('two lights on one landmark', () => {
    const s = cat()
    s.lights[1].at = 'left_eye'
    hasError(errorsOf(s), '2 lights', '"left_eye"')
  })

  test("a light's landmark is outside the circle", () => {
    const s = cat()
    s.landmarks[0].box_2d = [90, 130, 130, 170] // inside the shape box, outside the inscribed circle
    hasError(errorsOf(s), '"left_eye"', 'outside the board shape')
  })

  test("a control's landmark is outside the shape", () => {
    const s = cat()
    s.landmarks[2].box_2d = [940, 940, 990, 990]
    hasError(errorsOf(s), '"nose"', 'outside the board shape')
  })

  test('press group without control_at', () => {
    const s = cat()
    delete s.groups[0].control_at
    hasError(errorsOf(s), 'Group "eyes"', 'no control_at')
  })

  test("control_at names a landmark that doesn't exist", () => {
    const s = cat()
    s.groups[0].control_at = 'belly'
    hasError(errorsOf(s), 'Group "eyes"', '"belly"', "doesn't exist")
  })

  test('always group with a control', () => {
    const s = cat()
    s.groups[0].trigger = 'always'
    hasError(errorsOf(s), 'Group "eyes"', 'always on', 'control_at')
  })

  test('control on a landmark that has a light', () => {
    const s = cat()
    s.groups[0].control_at = 'left_eye'
    hasError(errorsOf(s), 'button', '"left_eye"', 'also has a light')
  })

  test('toggle control is called a switch', () => {
    const s = cat()
    s.groups[0] = { id: 'eyes', trigger: 'toggle', control_at: 'left_eye' }
    hasError(errorsOf(s), 'switch', '"left_eye"')
  })

  test('control box covering a light box', () => {
    const s = cat()
    s.landmarks.push({ id: 'cheek', label: 'cheek', box_2d: [310, 290, 410, 410] })
    s.groups[0].control_at = 'cheek'
    s.landmarks = s.landmarks.filter((l) => l.id !== 'nose')
    hasError(errorsOf(s), '"cheek"', '"left_eye"', 'covers')
  })

  test('two groups share one control', () => {
    const s = cat()
    s.landmarks.push({ id: 'mouth', label: 'mouth', box_2d: [600, 450, 650, 550] })
    s.groups.push({ id: 'smile', trigger: 'press', control_at: 'nose' })
    s.lights.push({ at: 'mouth', color: 'orange', group: 'smile' })
    hasError(errorsOf(s), '"eyes"', '"smile"', '"nose"')
  })
})

describe('the drawn battery (power_at)', () => {
  /** The cat with a battery drawn on its forehead. */
  function withBattery(): IntentSpec {
    const s = cat()
    s.landmarks.push({ id: 'battery', label: 'battery', box_2d: [180, 450, 260, 550] })
    s.power_at = 'battery'
    return s
  }

  test('the circuit sketch fixture and a battery on the cat pass, with no unused-landmark warning', () => {
    const sketch = JSON.parse(readFileSync(new URL('../fixtures/circuit-sketch.json', import.meta.url), 'utf8'))
    assert.deepEqual(checkDesign(sketch), { ok: true, errors: [], warnings: [] })
    assert.deepEqual(checkDesign(withBattery()), { ok: true, errors: [], warnings: [] })
  })

  test('missing landmark', () => {
    const s = withBattery()
    s.power_at = 'cell'
    hasError(errorsOf(s), 'power_at', '"cell"', "doesn't exist")
  })

  test('outside the shape', () => {
    const s = withBattery()
    s.landmarks[3].box_2d = [0, 0, 40, 40]
    hasError(errorsOf(s), '"battery"', 'outside the board shape')
  })

  test('holds a light', () => {
    const s = withBattery()
    s.power_at = 'left_eye'
    hasError(errorsOf(s), '"left_eye"', 'battery', 'also has a light')
  })

  test('holds a control', () => {
    const s = withBattery()
    s.power_at = 'nose'
    hasError(errorsOf(s), '"nose"', 'battery', 'button', '"eyes"')
  })
})

describe('warnings', () => {
  test('group with no lights', () => {
    const s = cat()
    s.landmarks.push({ id: 'chin', label: 'chin', box_2d: [700, 470, 760, 530] })
    s.groups.push({ id: 'spare', trigger: 'toggle', control_at: 'chin' })
    const r = checkDesign(s)
    assert.equal(r.ok, true, r.errors.join('\n'))
    hasError(r.warnings, 'Group "spare"', 'no lights')
  })

  test('always group drains the cell', () => {
    const s = cat()
    s.groups[0] = { id: 'eyes', trigger: 'always' }
    const r = checkDesign(s)
    assert.equal(r.ok, true, r.errors.join('\n'))
    hasError(r.warnings, 'Group "eyes"', 'drains')
  })

  test('upside-down box', () => {
    const s = cat()
    s.landmarks[0].box_2d = [400, 280, 300, 400]
    const r = checkDesign(s)
    hasError(r.warnings, '"left_eye"', 'upside down')
  })

  test('unused landmark', () => {
    const s = cat()
    s.landmarks.push({ id: 'tail', label: 'tail', box_2d: [700, 700, 760, 760] })
    const r = checkDesign(s)
    assert.equal(r.ok, true, r.errors.join('\n'))
    hasError(r.warnings, '"tail"', "isn't used")
  })
})

describe('helpers', () => {
  test('currentMa', () => {
    assert.equal(currentMa(catFixture), 4)
    assert.equal(BUDGET_MA, 12)
  })

  test('boxCenter', () => {
    assert.deepEqual(boxCenter([300, 280, 400, 400]), { x: 340, y: 350 })
  })

  test('insideShape: circle uses the inscribed ellipse, rounded_rect the box', () => {
    const corner = [90, 130, 130, 170] as IntentSpec['shape']['box_2d']
    const circle = cat()
    assert.equal(insideShape(circle, corner), false)
    assert.equal(insideShape(circle, [470, 470, 540, 540]), true)
    const rect = { shape: { kind: 'rounded_rect' as const, box_2d: circle.shape.box_2d } }
    assert.equal(insideShape(rect, corner), true)
    assert.equal(insideShape(rect, [950, 950, 990, 990]), false)
  })

  test('overlapRatio', () => {
    assert.equal(overlapRatio([0, 0, 10, 10], [20, 20, 30, 30]), 0)
    assert.equal(overlapRatio([0, 0, 10, 10], [0, 0, 10, 10]), 1)
    assert.equal(overlapRatio([0, 0, 10, 10], [5, 0, 15, 10]), 0.5)
    assert.equal(overlapRatio([0, 0, 0, 0], [0, 0, 10, 10]), 0)
  })
})
