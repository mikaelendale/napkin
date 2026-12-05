import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { IntentSpec } from '../core/schema.js'
import { BACK_LINE, BACK_LINE_DRAWN, placesPhrase, pluralise, summarize } from '../core/summary.js'

const fixture = (name: string): IntentSpec =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'))

test('cat: one press group reads as one headline', () => {
  const s = summarize(fixture('cat'))
  assert.equal(s.headline, '2 red lights in the eyes. They light while you press the nose.')
  assert.deepEqual(s.lines, [BACK_LINE])
  assert.deepEqual(s.notes, fixture('cat').notes)
  assert.deepEqual(s.unsupported, [])
})

test('robot: two groups get a count headline and one line each', () => {
  const s = summarize(fixture('robot'))
  assert.equal(s.headline, '3 lights: 2 always on, 1 while you press the mouth.')
  assert.deepEqual(s.lines, [
    '2 green lights in the eyes, always on.',
    'A red light in the antenna tip. It lights while you press the mouth.',
    BACK_LINE,
  ])
})

test('heart: toggle says flip the switch', () => {
  const s = summarize(fixture('heart'))
  assert.equal(s.headline, '2 red lights in the lobes. They light when you flip the switch on the bottom tip.')
})

test('circuit sketch: the bulb flips on at the switch, and the coin cell goes behind the drawn battery', () => {
  const s = summarize(fixture('circuit-sketch'))
  assert.equal(s.headline, 'A yellow light in the lightbulb. It lights when you flip the switch.')
  assert.deepEqual(s.lines, [BACK_LINE_DRAWN])
  assert.match(BACK_LINE_DRAWN, /on\/off switch/, 'the master switch is still mentioned')
})

test('flower: numbered labels collapse to a plural', () => {
  assert.equal(summarize(fixture('flower')).headline, '5 yellow lights in the petals, always on.')
})

test('pumpkin: mixed colours, irregular plural, notes and unsupported', () => {
  const s = summarize(fixture('pumpkin'))
  assert.equal(s.headline, '6 lights: 3 when you flip the switch on the stem, 3 while you press tooth 4.')
  assert.equal(
    s.lines[0],
    '2 orange lights in the eyes and a yellow light in the nose. They light when you flip the switch on the stem.',
  )
  assert.equal(s.lines[1], '3 orange lights in the teeth. They light while you press tooth 4.')
  assert.equal(s.lines.at(-1), BACK_LINE)
  assert.deepEqual(s.notes, ['Asked for 8 lights; a coin cell runs 6 at most, so the mouth has 3.'])
  assert.deepEqual(s.unsupported, ["Blink: Napkin boards have no timer chip, so lights can't blink."])
})

test('one light per colour reads per place', () => {
  const cat = fixture('cat')
  cat.lights[1].color = 'green'
  assert.equal(
    summarize(cat).headline,
    'A red light in the left eye and a green light in the right eye. They light while you press the nose.',
  )
})

test('single orange light uses "an"', () => {
  const cat = fixture('cat')
  cat.lights = [{ at: 'left_eye', color: 'orange', group: 'eyes' }]
  assert.match(summarize(cat).headline, /^An orange light in the left eye\. It lights while you press the nose\.$/)
})

test('no lights', () => {
  const cat = fixture('cat')
  cat.lights = []
  assert.equal(summarize(cat).headline, 'No lights yet.')
})

test('unsupported reasons get a full stop and the ask is capitalised', () => {
  const cat = fixture('cat')
  cat.unsupported = [{ ask: 'tail wags', reason: "Napkin can't make parts move" }]
  assert.deepEqual(summarize(cat).unsupported, ["Tail wags: Napkin can't make parts move."])
})

test('labels from the model are normalised', () => {
  const cat = fixture('cat')
  cat.landmarks = cat.landmarks.map((l) => ({ ...l, label: `  ${l.label.toUpperCase()} ` }))
  assert.equal(summarize(cat).headline, '2 red lights in the eyes. They light while you press the nose.')
})

test('placesPhrase and pluralise', () => {
  assert.equal(placesPhrase(['left eye', 'right eye', 'nose']), 'the eyes and the nose')
  assert.equal(placesPhrase(['point 1', 'point 2', 'point 3']), 'the points')
  assert.equal(placesPhrase(['left cheek']), 'the left cheek')
  assert.equal(placesPhrase(['tooth 2']), 'tooth 2')
  assert.equal(pluralise('antenna tip'), 'antenna tips')
  assert.equal(pluralise('tooth'), 'teeth')
  assert.equal(pluralise('berry'), 'berries')
  assert.equal(pluralise('patch'), 'patches')
})

test('a toggle on a landmark that is itself a switch reads "flip the switch", not "the switch on the switch"', () => {
  const spec = {
    theme: 'lightbulb badge',
    shape: { kind: 'rounded_rect' as const, box_2d: [100, 100, 900, 900] },
    landmarks: [
      { id: 'lightbulb', label: 'lightbulb', box_2d: [300, 200, 450, 320] },
      { id: 'switch', label: 'switch', box_2d: [500, 550, 700, 800] },
    ],
    groups: [{ id: 'bulb_group', trigger: 'toggle' as const, control_at: 'switch' }],
    lights: [{ at: 'lightbulb', color: 'yellow' as const, group: 'bulb_group' }],
    notes: [],
    unsupported: [],
  }
  const s = summarize(spec)
  assert.match(s.headline, /when you flip the switch\./)
  assert.doesNotMatch(s.headline, /switch on the switch/)
})
