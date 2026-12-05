import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkDesign } from '../core/check.js'
import type { IntentSpec } from '../core/schema.js'
import { describeGroup, GREEN_NOTE, hasLight, lightRows, sameSpec, setLightColor, setLightGroup } from '../src/lib/edit-spec.js'

const load = (name: string): IntentSpec => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'))
const cat = load('cat')
const robot = load('robot')

test('lightRows lists each light with its landmark label', () => {
  assert.deepEqual(lightRows(cat), [
    { at: 'left_eye', label: 'left eye', color: 'red', group: 'eyes' },
    { at: 'right_eye', label: 'right eye', color: 'red', group: 'eyes' },
  ])
})

test('setLightColor changes only that light and keeps the spec valid', () => {
  const next = setLightColor(cat, 'left_eye', 'green')
  assert.equal(next.lights[0].color, 'green')
  assert.equal(next.lights[1].color, 'red')
  assert.equal(cat.lights[0].color, 'red', 'input is not mutated')
  assert.equal(checkDesign(next).ok, true)
})

test('setLightColor drops the agent\'s colour-swap note and tracks the yellow-green note', () => {
  assert.match(cat.notes[0], /pink/i)
  const green = setLightColor(cat, 'left_eye', 'green')
  assert.deepEqual(green.notes, [GREEN_NOTE], 'pink swap note gone, green note added once')
  const both = setLightColor(green, 'right_eye', 'green')
  assert.deepEqual(both.notes, [GREEN_NOTE], 'green note not duplicated')
  const back = setLightColor(setLightColor(both, 'left_eye', 'red'), 'right_eye', 'orange')
  assert.deepEqual(back.notes, [], 'no green light left, so no green note')
})

test('colour notes say what happened and promise no option the app lacks', () => {
  assert.doesNotMatch(GREEN_NOTE, /usb|pick/i)
  for (const n of cat.notes) assert.doesNotMatch(n, /usb|pick/i)
  // a run saved with the old wording gets the new note, once
  const old = { ...cat, notes: ['Green on a coin cell is a yellow-green LED. Pick USB-C power for true green.'] }
  assert.deepEqual(setLightColor(old, 'left_eye', 'green').notes, [GREEN_NOTE])
})

test('setLightColor ignores an unknown landmark', () => {
  assert.equal(setLightColor(cat, 'tail', 'green'), cat)
})

test('setLightGroup moves a light to another existing group', () => {
  const from = robot.lights[0]
  const other = robot.groups.find((g) => g.id !== from.group)!
  const next = setLightGroup(robot, from.at, other.id)
  assert.equal(next.lights[0].group, other.id)
  assert.equal(checkDesign(next).ok, true)
})

test('setLightGroup ignores a group that does not exist', () => {
  assert.equal(setLightGroup(cat, 'left_eye', 'nope'), cat)
})

test('describeGroup says how each trigger lights', () => {
  assert.equal(describeGroup(cat, cat.groups[0]), 'press the nose')
  assert.equal(describeGroup(cat, { id: 'x', trigger: 'always' }), 'always on')
  assert.equal(describeGroup(cat, { id: 'x', trigger: 'toggle', control_at: 'nose' }), 'flip the switch on the nose')
})

test('hasLight and sameSpec', () => {
  assert.equal(hasLight(cat, 'left_eye'), true)
  assert.equal(hasLight(cat, 'nose'), false)
  assert.equal(sameSpec(cat, structuredClone(cat)), true)
  assert.equal(sameSpec(cat, setLightColor(cat, 'left_eye', 'yellow')), false)
  assert.equal(sameSpec(undefined, cat), false)
})
