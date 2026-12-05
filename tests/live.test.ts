// Live output: partial plans, the work log, the build log and the page reducer that replays them.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BuildLog } from '../core/build-log.js'
import type { DesignEvent } from '../core/designer.js'
import { ThoughtJoiner, checkEndSummary, checkStartSummary, cleanDraft, parsePartialJson } from '../core/live.js'
import type { IntentSpec } from '../core/schema.js'
import { liveForChunk, newLiveState, newTraceState, type Chunk } from '../designers/mastra.js'
import { EMPTY_LIVE, applyAll, applyDesignEvent, compactEvents, type TimedEvent } from '../src/lib/live-events.js'

const cat: IntentSpec = JSON.parse(readFileSync(new URL('../fixtures/cat.json', import.meta.url), 'utf8'))
const catText = JSON.stringify(cat)

test('parsePartialJson reads a plan at every point of being written', () => {
  for (let i = 0; i <= catText.length; i++) {
    const v = parsePartialJson(catText.slice(0, i))
    if (i === catText.length) assert.deepEqual(v, cat)
    else assert.ok(v === undefined || typeof v === 'object', `prefix ${i}`)
  }
  // A number cut short is dropped, not read as a smaller number.
  assert.deepEqual(parsePartialJson('{"a": [1, 2, 45'), { a: [1, 2] })
  assert.deepEqual(parsePartialJson('{"a": tr'), {})
  assert.deepEqual(parsePartialJson('{"a": "hal'), { a: 'hal' })
  assert.deepEqual(parsePartialJson('{"a": 1, "b'), { a: 1 })
  assert.equal(parsePartialJson('no json'), undefined)
})

test('cleanDraft keeps only landmarks with a full box, and grows as the plan is written', () => {
  const seen: number[] = []
  for (let i = 0; i <= catText.length; i += 7) {
    const d = cleanDraft(parsePartialJson(catText.slice(0, i)))
    for (const l of d?.landmarks ?? []) {
      assert.equal(l.box_2d?.length, 4)
      assert.ok(l.id)
    }
    seen.push(d?.landmarks?.length ?? 0)
  }
  assert.deepEqual([...new Set(seen)], [0, 1, 2, 3], 'landmarks arrive one by one, never shrink')
  assert.deepEqual(cleanDraft(cat)?.lights, cat.lights)
  assert.deepEqual(cleanDraft(cat)?.shape, cat.shape)
  assert.equal(cleanDraft({ theme: 'x' }), undefined, 'a theme alone is nothing to show')
  assert.equal(cleanDraft({ landmarks: [{ id: 'a', box_2d: [1, 2, 3] }] })?.landmarks, undefined)
  assert.equal(cleanDraft({ shape: { kind: 'blob' } }), undefined, 'unknown shapes are dropped')
  assert.deepEqual(cleanDraft({ lights: [{ at: 'nose', color: 'pink' }] })?.lights, [{ at: 'nose' }], 'unknown colours are dropped')
  assert.equal(cleanDraft({ ...cat, power_at: 'nose' })?.power_at, 'nose')
})

test('work-log summaries read plainly', () => {
  assert.equal(checkStartSummary(cat), 'Checking the plan: 2 lights, 1 group')
  assert.equal(checkStartSummary(cat, true), 'Checking the revised plan: 2 lights, 1 group')
  assert.equal(checkEndSummary({ ok: true, errors: [], warnings: [] }), 'Plan passes every rule')
  assert.equal(checkEndSummary({ ok: false, errors: ['a', 'b'], warnings: [] }), '2 problems found')
})

test('ThoughtJoiner starts each thinking block and each **Title** on a new paragraph', () => {
  const j = new ThoughtJoiner()
  assert.equal(j.piece('**Reading**\n\nA cat.', true), '**Reading**\n\nA cat.')
  assert.equal(j.piece('**Lights**\n\nTwo eyes.'), '\n\n**Lights**\n\nTwo eyes.')
  assert.equal(j.piece(' More.'), ' More.')
  assert.equal(j.piece('Next block', true), '\n\nNext block')
})

test('liveForChunk: thoughts, skill and check rows, drafts from the check args, throttled object drafts', () => {
  const live = newLiveState()
  const trace = newTraceState()
  const chunks: [Chunk, number][] = [
    [{ type: 'reasoning-start', payload: {} }, 0],
    [{ type: 'reasoning-delta', payload: { text: '**Reading the sketch**\n\nA cat.' } }, 10],
    [{ type: 'tool-call', payload: { toolCallId: 's1', toolName: 'skill', args: { name: 'reading-doodles' } } }, 20],
    [{ type: 'tool-result', payload: { toolCallId: 's1', toolName: 'skill', result: '# …' } }, 30],
    [{ type: 'tool-call', payload: { toolCallId: 'c1', toolName: 'check_design', args: cat } }, 40],
    [{ type: 'tool-result', payload: { toolCallId: 'c1', toolName: 'check_design', result: { ok: false, errors: ['Bad.'], warnings: [] } } }, 50],
    [{ type: 'object', object: { landmarks: [cat.landmarks[0]] } } as Chunk, 60],
    [{ type: 'object', object: { landmarks: cat.landmarks.slice(0, 2) } } as Chunk, 300],
  ]
  const events = chunks.flatMap(([c, now]) => liveForChunk(c, live, trace, now))
  assert.deepEqual(events.map((e) => e.type), ['thought', 'tool', 'tool', 'draft', 'tool', 'tool', 'draft'])
  const tools = events.filter((e) => e.type === 'tool')
  assert.deepEqual(
    tools.map((t) => [t.id, t.phase, t.summary, t.ok]),
    [
      ['s1', 'start', 'Loading the reading-doodles skill', undefined],
      ['s1', 'end', 'Loaded reading-doodles', true],
      ['c1', 'start', 'Checking the plan: 2 lights, 1 group', undefined],
      ['c1', 'end', '1 problem found', false],
    ],
  )
  assert.deepEqual(tools.at(-1)?.detail, ['Bad.'])
  // The object at 60 ms came too soon after the check draft at 40 ms; the one at 300 ms is shown.
  assert.equal((events.at(-1) as { spec: { landmarks: unknown[] } }).spec.landmarks.length, 2)
})

const run: TimedEvent[] = [
  { at: 0, e: { type: 'step', label: 'Reading the doodle' } },
  { at: 100, e: { type: 'tool', id: 's', name: 'skill', phase: 'start', summary: 'Loading the reading-doodles skill' } },
  { at: 400, e: { type: 'tool', id: 's', name: 'skill', phase: 'end', summary: 'Loaded reading-doodles', ok: true } },
  { at: 500, e: { type: 'thought', text: '**Reading**\n\nA cat.' } },
  { at: 900, e: { type: 'thought', text: '\n\n**Lights**\n\nEyes.' } },
  { at: 1200, e: { type: 'draft', spec: { landmarks: [cat.landmarks[0]] } } },
  { at: 1300, e: { type: 'draft', spec: { landmarks: cat.landmarks.slice(0, 2) } } },
  { at: 1400, e: { type: 'draft', spec: { landmarks: cat.landmarks } } },
  { at: 1500, e: { type: 'tool', id: 'c', name: 'check_design', phase: 'start', summary: 'Checking the plan: 2 lights, 1 group' } },
  { at: 1900, e: { type: 'tool', id: 'c', name: 'check_design', phase: 'end', summary: '1 problem found', ok: false, detail: ['Bad.'] } },
  { at: 2000, e: { type: 'thought', text: '\n\n**Fixing**' } },
  { at: 2600, e: { type: 'done', spec: cat, ms: 2600 } },
]

test('applyDesignEvent: thinking opens and closes, tools upsert with times, drafts clear when done', () => {
  const mid = applyAll(EMPTY_LIVE, run.slice(0, 6))
  assert.deepEqual(mid.thought, { text: '**Reading**\n\nA cat.\n\n**Lights**\n\nEyes.', startedAt: 500, endedAt: 1200 })
  assert.deepEqual(mid.tools, [{ id: 's', name: 'skill', summary: 'Loaded reading-doodles', at: 100, ms: 300, running: false, ok: true }])
  assert.equal(mid.draft?.landmarks?.length, 1)

  const checking = applyAll(EMPTY_LIVE, run.slice(0, 9))
  assert.equal(checking.tools[1].running, true)
  assert.equal(checking.draft?.landmarks?.length, 3)

  const end = applyAll(EMPTY_LIVE, run)
  assert.equal(end.tools.length, 2, 'start and end of one call are one row')
  assert.deepEqual(end.tools[1].detail, ['Bad.'])
  assert.equal(end.tools[1].ms, 400)
  assert.equal(end.thought.startedAt, 500)
  assert.equal(end.thought.endedAt, 2600, 'a thought after a tool reopens the thinking until the answer')
  assert.equal(end.draft, undefined)
  assert.deepEqual(end.steps, [{ label: 'Reading the doodle', at: 0 }])
})

test('applyDesignEvent keeps the rest of the page state and ignores errors', () => {
  const page = { ...EMPTY_LIVE, stage: 'understand', building: false }
  const next = applyDesignEvent(page, { type: 'error', message: 'x' } as DesignEvent, 5)
  assert.equal(next, page)
  assert.equal(applyDesignEvent(page, { type: 'step', label: 'a' }, 5).stage, 'understand')
})

test('compactEvents thins drafts but keeps the last one before anything else', () => {
  const drafts: TimedEvent[] = Array.from({ length: 20 }, (_, i) => ({ at: i * 100, e: { type: 'draft', spec: { landmarks: cat.landmarks.slice(0, 1) } } }))
  const kept = compactEvents([...drafts, { at: 2000, e: { type: 'step', label: 'x' } }])
  assert.ok(kept.length < 10)
  assert.equal(kept.at(-2)?.at, 1900, 'the final draft survives')
  assert.equal(kept.at(-1)?.e.type, 'step')
})

test('BuildLog turns tscircuit events into a few plain rows', () => {
  let now = 0
  const changes: number[] = []
  const log = new BuildLog(
    () => now,
    (e) => changes.push(e.length),
  )
  const code = 'export default () => (\n  <board>\n    <led name="L1" />\n    <led name="L2" />\n    <battery name="B1" />\n  </board>\n)'
  log.startTry(code)
  assert.deepEqual(
    log.entries.map((e) => [e.id, e.label, e.detail, e.done]),
    [
      ['code', 'Writing the circuit', '7 lines of tscircuit', true],
      ['parts', 'Placing 3 parts', undefined, false],
    ],
  )
  now = 300
  log.event('asyncEffect:start', { effectName: 'load-lib-footprint' })
  assert.equal(log.entries[1].detail, 'Fetching footprints')
  log.event('autorouting:start', { simpleRouteJson: { connections: [1, 2, 3, 4, 5, 6] } })
  log.event('autorouting:progress', { progress: 0.42 })
  log.event('autorouting:progress', { progress: 0.3 }) // never goes back
  assert.deepEqual([log.entries[2].label, log.entries[2].detail], ['Routing 6 connections', '42%'])
  now = 2300
  log.event('autorouting:end', {})
  assert.deepEqual([log.entries[2].detail, log.entries[2].done], ['2.0 s', true])
  log.event('asyncEffect:start', { effectName: 'board:drc-checks' })
  log.endTry(2)
  assert.equal(log.entries.at(-1)?.label, 'Checking: 2 errors')

  // Too tight: the retry row says why, the new try's rows follow it.
  // (In this try a check starts while routing still runs: its row waits until routing ends.)
  now = 2500
  log.startTry(code + '\n')
  assert.deepEqual(
    log.entries.map((e) => e.label),
    ['Writing the circuit', 'Board too tight, trying 15% bigger', 'Placing 3 parts'],
  )
  assert.equal(log.entries[0].detail, '8 lines of tscircuit')
  log.event('autorouting:start', { connectionCount: 6 })
  log.event('asyncEffect:start', { effectName: 'analyze-part-orientation' })
  assert.equal(log.entries.at(-1)?.id, 'route', 'no check row while routing')
  log.event('autorouting:end', {})
  assert.deepEqual([log.entries.at(-1)?.label, log.entries.at(-1)?.detail], ['Checking the board', 'Part orientation'])
  log.endTry(0)
  assert.equal(log.entries.at(-1)?.label, 'Checking: 0 errors')
  now = 4000
  log.finish({ widthMm: 41.6, heightMm: 38.2 })
  assert.deepEqual(log.entries.at(-1), { id: 'done', label: 'Board ready', detail: '42 × 38 mm', at: 4000, done: true })
  assert.ok(log.entries.every((e) => e.done))
  const n = changes.length
  log.event('autorouting:progress', { progress: 1 })
  assert.equal(changes.length, n, 'nothing changes after the build is over')
})
