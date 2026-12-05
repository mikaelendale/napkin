// Designers: input building and trace labels, no network. Live runs only with RUN_LIVE=1.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { DesignEvent } from '../core/designer.js'
import { IntentSpec } from '../core/schema.js'
import { buildContents, directDesigner, responseSchema, retryContents } from '../designers/direct.js'
import { designerName, pickDesigner } from '../designers/index.js'
import { checkDesign } from '../core/check.js'
import { buildMessages, designWith, labelsForChunk, mastraDesigner, newTraceState, type Chunk, type Msg, type StreamFn } from '../designers/mastra.js'
import {
  DesignError,
  MESSAGES,
  checkLabel,
  classifyError,
  draftLabel,
  parsePhoto,
  resilient,
  startLabel,
  toDesignError,
  userText,
  validateInput,
} from '../designers/shared.js'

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

// ---------- the design-review retry (fake streams, no network) ----------

/** A StreamFn that plays back one scripted turn per call and records the messages it was given. */
function scripted(turns: { chunks: Chunk[]; object?: unknown }[]) {
  const calls: Msg[][] = []
  const stream: StreamFn = async (messages) => {
    const t = turns[calls.length]
    calls.push(messages)
    if (!t) throw new Error('no more turns')
    return {
      fullStream: (async function* () {
        for (const c of t.chunks) yield c
      })(),
      object: Promise.resolve(t.object),
    }
  }
  return { stream, calls }
}
const skill = (id: string, name: string): Chunk[] => [
  { type: 'tool-call', payload: { toolCallId: id, toolName: 'skill', args: { name } } },
  { type: 'tool-result', payload: { toolCallId: id, toolName: 'skill', args: { name }, result: '# …' } },
]
const check = (id: string, draft: unknown, result: unknown): Chunk[] => [
  { type: 'tool-call', payload: { toolCallId: id, toolName: 'check_design', args: draft } },
  { type: 'tool-result', payload: { toolCallId: id, toolName: 'check_design', args: draft, result } },
]
async function collect(it: AsyncIterable<DesignEvent>) {
  const events: DesignEvent[] = []
  for await (const e of it) events.push(e)
  return events
}
const labels = (events: DesignEvent[]) => events.flatMap((e) => (e.type === 'step' ? [e.label] : []))
const never = new AbortController().signal

// Two lights on one landmark: schema-valid, but checkDesign fails it.
const doubled = { ...cat, lights: [cat.lights[0], { ...cat.lights[0] }] }

test('mastra: an approved draft ends the run with no retry', async () => {
  const { stream, calls } = scripted([{ chunks: [...skill('a', 'reading-doodles'), ...check('b', cat, { ok: true, errors: [], warnings: [] })] }])
  const events = await collect(designWith({ image: PNG }, stream, never))
  assert.equal(calls.length, 1)
  assert.deepEqual(labels(events), ['Reading the doodle', 'Loaded reading-doodles', 'Found 3 landmarks: left eye, right eye, nose', 'check_design: ok', 'Design ready: 2 lights, 1 group'])
  assert.deepEqual((events.at(-1) as { spec: unknown }).spec, cat)
})

test('mastra: a failing answer gets ONE design-review turn with the exact errors', async () => {
  const { stream, calls } = scripted([
    { chunks: [...skill('a', 'reading-doodles')], object: doubled }, // answered without check_design approval
    { chunks: [...skill('c', 'design-review'), ...check('d', cat, { ok: true, errors: [], warnings: [] })] },
  ])
  const events = await collect(designWith({ image: PNG }, stream, never))
  assert.equal(calls.length, 2)
  const retry = calls[1]
  assert.equal(retry.at(-2)?.role, 'assistant')
  assert.equal(retry.at(-2)?.content, JSON.stringify(doubled))
  assert.match(String(retry.at(-1)?.content), /2 lights sit on landmark "left_eye"/)
  assert.match(String(retry.at(-1)?.content), /Load the design-review skill/)
  assert.deepEqual(labels(events), [
    'Reading the doodle',
    'Loaded reading-doodles',
    checkLabel(checkDesign(doubled)),
    'Fixing with design-review',
    'Loaded design-review',
    'Checking the revised design',
    'check_design: ok',
    'Fixed: 1 error',
    'Design ready: 2 lights, 1 group',
  ])
  assert.deepEqual((events.at(-1) as { spec: unknown }).spec, cat)
})

test('mastra: still failing after the retry is said plainly, and a schema-valid spec is still returned', async () => {
  const { stream } = scripted([{ chunks: [], object: doubled }, { chunks: [], object: doubled }])
  const events = await collect(designWith({ image: PNG }, stream, never))
  assert.match(labels(events).at(-2) ?? '', /^Still check_design: 1 error/)
  assert.equal(events.at(-1)?.type, 'done')
})

test('mastra: an answer that is not an IntentSpec ends in a plain format error', async () => {
  const { stream } = scripted([{ chunks: [], object: { theme: 'x' } }, { chunks: [], object: { theme: 'x' } }])
  await assert.rejects(collect(designWith({ image: PNG }, stream, never)), (e: unknown) => e instanceof DesignError && e.message === MESSAGES.format)
})

// ---------- retries, backup key, deadline, plain errors ----------

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>) {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  const apply = (entries: [string, string | undefined][]) => {
    for (const [k, v] of entries) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
  apply(Object.entries(vars))
  return fn().finally(() => apply(Object.entries(before)))
}
const done: DesignEvent = { type: 'done', spec: cat, ms: 1 }

test('classifyError reads AI SDK, genai and message-only errors', () => {
  assert.equal(classifyError({ statusCode: 429 }), 'busy')
  assert.equal(classifyError({ status: 503 }), 'busy')
  assert.equal(classifyError(new Error('got status: RESOURCE_EXHAUSTED')), 'busy')
  assert.equal(classifyError({ lastError: { statusCode: 500 } }), 'busy')
  assert.equal(classifyError({ statusCode: 401 }), 'auth')
  assert.equal(classifyError(Object.assign(new Error('x'), { name: 'AbortError' })), 'timeout')
  assert.equal(classifyError(new Error('weird')), 'other')
  assert.equal(toDesignError(new Error('weird')).message, MESSAGES.other)
  assert.equal(toDesignError(new DesignError('Say what to change.', 'input')).message, 'Say what to change.')
})

test('resilient: a 429 retries once with the backup key, then succeeds', () =>
  withEnv({ GEMINI_API_KEY: 'main', GOOGLE_GENERATIVE_AI_API_KEY: 'main', GEMINI_API_KEY_BACKUP: 'backup' }, async () => {
    const keys: string[] = []
    const events = await collect(
      resilient(async function* ({ apiKey }) {
        keys.push(apiKey)
        if (keys.length === 1) throw { statusCode: 429, message: 'Too Many Requests' }
        yield done
      }, 5_000, 0),
    )
    assert.deepEqual(keys, ['main', 'backup'])
    assert.deepEqual(labels(events), ['Gemini is busy, trying the backup key'])
    assert.equal(events.at(-1)?.type, 'done')
  }))

test('resilient: busy twice gives the plain busy message; other errors are not retried', () =>
  withEnv({ GEMINI_API_KEY: 'main', GOOGLE_GENERATIVE_AI_API_KEY: 'main', GEMINI_API_KEY_BACKUP: undefined }, async () => {
    let n = 0
    await assert.rejects(
      collect(
        // oxlint-disable-next-line require-yield
        resilient(async function* () {
          n++
          throw { status: 503 }
        }, 5_000, 0),
      ),
      (e: unknown) => e instanceof DesignError && e.message === MESSAGES.busy,
    )
    assert.equal(n, 2)
    n = 0
    await assert.rejects(
      collect(
        // oxlint-disable-next-line require-yield
        resilient(async function* () {
          n++
          throw new Error('schema mismatch somewhere deep')
        }, 5_000, 0),
      ),
      (e: unknown) => e instanceof DesignError && e.message === MESSAGES.other,
    )
    assert.equal(n, 1)
  }))

test('resilient: the deadline aborts the run with the plain timeout message', () =>
  withEnv({ GEMINI_API_KEY: 'main', GOOGLE_GENERATIVE_AI_API_KEY: 'main' }, async () => {
    let aborted = false
    await assert.rejects(
      collect(
        resilient(async function* ({ signal }) {
          await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
          aborted = signal.aborted
          yield done
        }, 50, 0),
      ),
      (e: unknown) => e instanceof DesignError && e.message === MESSAGES.timeout,
    )
    assert.ok(aborted)
  }))

// "Gemini" answering 429 to everything (fetch intercepted, so this is the real SDK path for both designers): each
// designer must make exactly 2 HTTP attempts, main key then backup, and end with the plain busy message.
// Proves Mastra's and the genai SDK's own retries are off.
for (const [name, designer] of [
  ['mastra', mastraDesigner],
  ['direct', directDesigner],
] as const) {
  test(`429 from Gemini: ${name} makes exactly 2 attempts, main key then backup`, async () => {
    const seen: string[] = []
    const realFetch = globalThis.fetch
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.includes('googleapis.com')) return realFetch(input, init)
      const headers = new Headers(input instanceof Request ? input.headers : init?.headers)
      seen.push(headers.get('x-goog-api-key') ?? new URL(url).searchParams.get('key') ?? '?')
      return new Response(
        JSON.stringify({ error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).', status: 'RESOURCE_EXHAUSTED' } }),
        { status: 429, headers: { 'content-type': 'application/json' } },
      )
    }) as typeof fetch
    try {
      await withEnv({ GEMINI_API_KEY: 'main', GOOGLE_GENERATIVE_AI_API_KEY: 'main', GEMINI_API_KEY_BACKUP: 'backup', GEMINI_BACKOFF_MS: '0' }, async () => {
        const events: DesignEvent[] = []
        await assert.rejects(
          (async () => {
            for await (const e of designer.run({ image: PNG })) events.push(e)
          })(),
          (e: unknown) => e instanceof DesignError && e.message === MESSAGES.busy,
        )
        assert.ok(labels(events).includes('Gemini is busy, trying the backup key'))
      })
      assert.deepEqual(seen, ['main', 'backup'])
    } finally {
      globalThis.fetch = realFetch
    }
  })
}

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
