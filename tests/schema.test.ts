import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { IntentSpec } from '../core/schema.js'

test('fixtures/cat.json is a valid IntentSpec', () => {
  const cat = JSON.parse(readFileSync(new URL('../fixtures/cat.json', import.meta.url), 'utf8'))
  assert.equal(IntentSpec.safeParse(cat).success, true)
})
