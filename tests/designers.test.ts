// Designers: input building and trace labels, no network. Live runs only with RUN_LIVE=1.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { DesignEvent } from '../core/designer.js'
import { IntentSpec } from '../core/schema.js'
import { buildContents, directDesigner, responseSchema, retryContents } from '../designers/direct.js'
import { designerName, pickDesigner } from '../designers/index.js'
import { buildMessages, labelsForChunk, mastraDesigner, newTraceState } from '../designers/mastra.js'
import { checkLabel, draftLabel, parsePhoto, startLabel, userText, validateInput } from '../designers/shared.js'

const cat = IntentSpec.parse(JSON.parse(readFileSync(new URL('../fixtures/cat.json', import.meta.url), 'utf8')))
const PNG = 'data:image/png;base64,iVBORw0KGgo='

test('parsePhoto splits a data URL and rejects junk', () => {
  assert.deepEqual(parsePhoto(PNG), { mimeType: 'image/png', base64: 'iVBORw0KGgo=' })
  assert.deepEqual(parsePhoto('data:image/jpeg;base64,/9j/4AAQ'), { mimeType: 'image/jpeg', base64: '/9j/4AAQ' })
  assert.throws(() => parsePhoto('https://example.com/cat.png'))
})

test('validateInput needs something to work on, and a request for edits', () => {
  assert.throws(() => validateInput({}))
  assert.throws(() => validateInput({ current: cat }))
  assert.doesNotThrow(() => validateInput({ image: PNG }))
  assert.doesNotThrow(() => validateInput({ current: cat, text: 'make the eyes green' }))
})

test('userText: new design vs edit', () => {
  assert.match(userText({ image: PNG }), /Turn this doodle/)
  assert.match(userText({ image: PNG, text: 'eyes glow' }), /The maker also says: eyes glow/)
  const edit = userText({ current: cat, text: 'make the eyes green' })
  assert.match(edit, /Change request: make the eyes green/)
  assert.ok(edit.includes(JSON.stringify(cat)))
  assert.match(edit, /keep the existing boxes/)
})

test('startLabel', () => {
  assert.equal(startLabel({ image: PNG }), 'Reading the doodle')
  assert.equal(startLabel({ current: cat, text: 'x' }), 'Reading your change')
  assert.equal(startLabel({ text: 'a heart' }), 'Reading your note')
})

test('buildMessages puts the photo before the text', () => {
  const [msg] = buildMessages({ image: PNG, text: 'eyes glow' })
  assert.equal(msg.role, 'user')
  assert.deepEqual(msg.content[0], { type: 'image', image: 'iVBORw0KGgo=', mimeType: 'image/png' })
  assert.equal(msg.content[1].type, 'text')
  assert.equal(buildMessages({ current: cat, text: 'x' })[0].content.length, 1)
})

test('direct: contents, retry turn and response schema', () => {
  const contents = buildContents({ image: PNG })
  assert.deepEqual(contents[0].parts?.[0], { inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } })
  const retry = retryContents(contents, '{"theme":"x"}', { errors: ['Light at "tail" has no landmark.'] })
  assert.equal(retry.length, 3)
  assert.equal(retry[1].role, 'model')
  assert.match(retry[2].parts?.[0].text ?? '', /- Light at "tail" has no landmark\./)
  const schema = responseSchema()
  assert.equal('$schema' in schema, false)
  assert.equal(schema.type, 'object')
})

test('draftLabel and checkLabel read like a trace', () => {
  assert.equal(draftLabel(cat), 'Found 3 landmarks: left eye, right eye, nose')
  assert.equal(draftLabel({}), undefined)
  assert.equal(checkLabel({ ok: true, errors: [], warnings: [] }), 'check_design: ok')
  assert.equal(checkLabel({ ok: true, errors: [], warnings: ['w'] }), 'check_design: ok, 1 warning')
  assert.equal(checkLabel({ ok: false, errors: ['Too many lights.', 'x'], warnings: [] }), 'check_design: 2 errors · Too many lights.')
})

test('labelsForChunk maps a Mastra run to plain steps and remembers the approved draft', () => {
  const state = newTraceState()
  const steps = [
    { type: 'step-start', payload: {} },
    { type: 'tool-call', payload: { toolCallId: 'a', toolName: 'skill', args: { name: 'reading-doodles' } } },
    { type: 'tool-result', payload: { toolCallId: 'a', toolName: 'skill', args: { name: 'reading-doodles' }, result: '# …' } },
    { type: 'tool-call', payload: { toolCallId: 'b', toolName: 'check_design', args: { ...cat, lights: [] } } },
    { type: 'tool-result', payload: { toolCallId: 'b', toolName: 'check_design', result: { ok: false, errors: ['No lights.'], warnings: [] } } },
    { type: 'tool-call', payload: { toolCallId: 'c', toolName: 'skill', args: { name: 'design-review' } } },
    { type: 'tool-result', payload: { toolCallId: 'c', toolName: 'skill', args: { name: 'design-review' }, result: '# …' } },
    { type: 'tool-call', payload: { toolCallId: 'd', toolName: 'check_design', args: cat } },
    { type: 'tool-result', payload: { toolCallId: 'd', toolName: 'check_design', result: { ok: true, errors: [], warnings: [] } } },
    { type: 'tool-error', payload: { toolName: 'check_design', error: new Error('boom') } },
  ].flatMap((c) => labelsForChunk(c, state))
  assert.deepEqual(steps, [
    'Loaded reading-doodles',
    'Found 3 landmarks: left eye, right eye, nose',
    'check_design: 1 error · No lights.',
    'Loaded design-review',
    'Checking the revised design',
    'check_design: ok',
    'check_design failed: boom',
  ])
  assert.deepEqual(state.approved, cat)
})

test('edits get "Drafted the change" instead of a landmark count', () => {
  const state = newTraceState(true)
  const labels = labelsForChunk({ type: 'tool-call', payload: { toolCallId: 'x', toolName: 'check_design', args: cat } }, state)
  assert.deepEqual(labels, ['Drafted the change'])
})

test('DESIGNER env picks the designer, default fake', () => {
  const before = process.env.DESIGNER
  delete process.env.DESIGNER
  assert.equal(designerName(), 'fake')
  process.env.DESIGNER = 'mastra'
  assert.equal(pickDesigner(), mastraDesigner)
  process.env.DESIGNER = 'direct'
  assert.equal(pickDesigner(), directDesigner)
  process.env.DESIGNER = 'nonsense'
  assert.equal(designerName(), 'fake')
  if (before === undefined) delete process.env.DESIGNER
  else process.env.DESIGNER = before
})

// Live: real Gemini calls. RUN_LIVE=1 pnpm exec tsx --env-file=.env.local --test tests/designers.test.ts
const live = process.env.RUN_LIVE === '1'
for (const [name, designer] of [
  ['mastra', mastraDesigner],
  ['direct', directDesigner],
] as const) {
  test(`live: ${name} designs the test cat`, { skip: !live && 'set RUN_LIVE=1' }, async () => {
    const image = 'data:image/png;base64,' + readFileSync(new URL('../samples/test-cat.png', import.meta.url)).toString('base64')
    const events: DesignEvent[] = []
    for await (const e of designer.run({ image })) events.push(e)
    const done = events.find((e) => e.type === 'done')
    assert.ok(done && done.type === 'done', JSON.stringify(events.at(-1)))
    assert.equal(done.spec.lights.length, 2)
    assert.ok(done.spec.lights.every((l) => l.color === 'red'))
    assert.equal(done.spec.groups[0]?.trigger, 'press')
  })
}
