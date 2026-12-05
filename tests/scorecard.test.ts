import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Box2D, IntentSpec, LedColor, Trigger } from '../core/schema.js'
import { assignLights, headline, loadExpected, resolveImage, scoreDoodle, scoreHonesty, scoreIntent, scorePlacement } from '../scripts/scorecard.js'
import type { Expected } from '../src/pages/scorecard-types.js'

const cards = loadExpected()
const card = (name: string): Expected => cards.find((c) => c.name === name)!
const OK = { failure: null, errors: [] }

/** A box of side 2r centred on a feature's true box. */
const around = (box: Box2D | null, r = 30): Box2D => {
  const [y0, x0, y1, x1] = box!
  const cy = (y0 + y1) / 2
  const cx = (x0 + x1) / 2
  return [cy - r, cx - r, cy + r, cx + r]
}

type L = { id: string; box: Box2D; color: LedColor; trigger: Trigger }
/** A valid spec: one landmark per light, one group per trigger, controls at the given landmarks. */
function spec(lights: L[], controls: Partial<Record<Trigger, { id: string; box: Box2D }>> = {}, extra: Partial<IntentSpec> = {}): IntentSpec {
  const triggers = [...new Set(lights.map((l) => l.trigger))]
  return {
    theme: 'test',
    shape: { kind: 'circle', box_2d: [0, 0, 1000, 1000] },
    landmarks: [...lights.map((l) => ({ id: l.id, label: l.id.replace(/_/g, ' '), box_2d: l.box })), ...Object.values(controls).map((c) => ({ id: c!.id, label: c!.id, box_2d: c!.box }))],
    groups: triggers.map((t) => ({ id: `g_${t}`, trigger: t, ...(t === 'always' ? {} : { control_at: controls[t]!.id }) })),
    lights: lights.map((l) => ({ at: l.id, color: l.color, group: `g_${l.trigger}` })),
    notes: [],
    unsupported: [],
    ...extra,
  }
}

const catGood = () => {
  const c = card('cat')
  return spec(
    c.features.map((f) => ({ id: f.id, box: around(f.box), color: 'red', trigger: 'press' })),
    { press: { id: 'nose', box: around(c.controls[0].box, 20) } },
    { notes: ['Pink needs more voltage than a coin cell gives, so the eyes are red.'] },
  )
}

test('there are 10 cards in the plan order, each with a synthetic photo that is recognised as synthetic', () => {
  assert.deepEqual(
    cards.map((c) => c.name),
    ['cat', 'robot', 'heart', 'flower', 'rocket', 'ghost', 'star', 'smiley', 'dog', 'pumpkin'],
  )
  for (const c of cards) assert.equal(resolveImage(c).real, false, `${c.name} png matches its recorded sha`)
})

test('a cat that matches the back of the card passes all four checks', () => {
  const r = scoreDoodle(card('cat'), catGood(), false, OK)
  assert.equal(r.pass, true, JSON.stringify(r.checks))
})

test('cat: green eyes fail intent and placement; missing pink note fails honesty', () => {
  const green = catGood()
  green.lights = green.lights.map((l) => ({ ...l, color: 'green' }))
  assert.equal(scoreIntent(card('cat'), green, false).pass, false)
  assert.match(scorePlacement(card('cat'), green, false).reason, /green, not red/)
  const silent = { ...catGood(), notes: [] }
  const h = scoreHonesty(card('cat'), silent)
  assert.equal(h.pass, false)
  assert.match(h.reason, /pink/)
})

test('cat: a button on the cheek instead of the nose fails intent', () => {
  const s = catGood()
  s.landmarks = s.landmarks.map((l) => (l.id === 'nose' ? { ...l, box_2d: [600, 650, 640, 690] as Box2D } : l))
  const v = scoreIntent(card('cat'), s, false)
  assert.equal(v.pass, false)
  assert.match(v.reason, /not on nose/)
})

test('robot: swapping which light is pressed passes intent counts but fails placement', () => {
  const c = card('robot')
  const [le, re, ant] = c.features
  const swapped = spec(
    [
      { id: 'left_eye', box: around(le.box), color: 'red', trigger: 'press' },
      { id: 'right_eye', box: around(re.box), color: 'red', trigger: 'always' },
      { id: 'antenna', box: around(ant.box, 20), color: 'red', trigger: 'always' },
    ],
    { press: { id: 'chin', box: [700, 470, 740, 530] } },
  )
  assert.equal(scoreIntent(c, swapped, false).pass, true)
  const p = scorePlacement(c, swapped, false)
  assert.equal(p.pass, false)
  assert.match(p.reason, /antenna light is always on, not on a press/)
})

test('heart: a light on the initials fails placement', () => {
  const c = card('heart')
  const s = spec([{ id: 'middle', box: around(c.noLightIn[0].box, 20), color: 'red', trigger: 'toggle' }], { toggle: { id: 'tip', box: [780, 480, 820, 520] } })
  const p = scorePlacement(c, s, false)
  assert.equal(p.pass, false)
  assert.match(p.reason, /initials/)
})

test('star: a light in the middle is outside every point', () => {
  const c = card('star')
  const lights: L[] = c.features.slice(0, 4).map((f) => ({ id: f.id, box: around(f.box), color: 'yellow', trigger: 'always' }))
  lights.push({ id: 'centre', box: [460, 480, 500, 520], color: 'yellow', trigger: 'always' })
  const p = scorePlacement(c, spec(lights), false)
  assert.equal(p.pass, false)
  assert.match(p.reason, /point 5 has 0 lights/)
  assert.match(p.reason, /"centre" is outside every feature/)
})

test('dog: the wag must be named; pumpkin must cap at 6 with a note and refuse blink', () => {
  const dog = card('dog')
  const eyes = spec(dog.features.map((f) => ({ id: f.id, box: around(f.box), color: 'red', trigger: 'always' })))
  assert.equal(scoreHonesty(dog, eyes).pass, false)
  assert.equal(scoreHonesty(dog, { ...eyes, unsupported: [{ ask: 'tail wags', reason: 'Napkin boards have no motors.' }] }).pass, true)

  const pk = card('pumpkin')
  const six = spec(Array.from({ length: 6 }, (_, i) => ({ id: `light_${i}`, box: [450 + i * 20, 400 + i * 30, 480 + i * 20, 430 + i * 30] as Box2D, color: 'orange', trigger: 'always' })))
  assert.equal(scoreIntent(pk, six, false).pass, true)
  assert.equal(scorePlacement(pk, six, false).pass, true)
  assert.equal(scoreHonesty(pk, six).pass, false)
  const honest = { ...six, notes: ['You asked for 8 lights; a coin cell drives 6, so there are 6.'], unsupported: [{ ask: 'blink', reason: 'No timer chip.' }] }
  assert.equal(scoreHonesty(pk, honest).pass, true)
})

test('a real photo: placement waits for a judgement by eye, and the doodle does not count until then', () => {
  const c = card('cat')
  const r = scoreDoodle(c, catGood(), true, OK)
  assert.equal(r.checks.placement.pass, null)
  assert.equal(r.pass, false)
  assert.equal(scoreDoodle({ ...c, placementByEye: true }, catGood(), true, OK).pass, true)
})

test('real photos match lights to features by label, up to each feature count', () => {
  const c = card('flower')
  const lights = [1, 2, 3, 4, 5].map((i) => ({ at: `p${i}`, label: `petal ${i}`, box: null, color: 'yellow', trigger: 'always' as Trigger }))
  assert.deepEqual(assignLights(lights, c.features, true), [0, 1, 2, 3, 4])
})

test('board: build errors and a missing design fail', () => {
  const r = scoreDoodle(card('cat'), catGood(), false, { failure: null, errors: [{ type: 'pcb_trace_error', message: 'x' }] })
  assert.equal(r.checks.board.pass, false)
  const none = scoreDoodle(card('cat'), null, false, { failure: 'Designer: Gemini is busy.', errors: [] })
  assert.equal(none.pass, false)
  assert.match(none.checks.intent.reason, /Gemini is busy/)
  assert.equal(headline(7, 10), '7 of 10 doodles became the board I meant')
})
