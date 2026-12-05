// Saved sessions and the conversation: the pure parts (what is saved, titles, list order and pruning, thumbnails,
// times, and what a change did). The IndexedDB store itself is checked in the browser.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { IntentSpec } from '../core/schema.js'
import { askTurn, describeChange, lastFinishedChange, settleTurn, stopRunning } from '../src/lib/chat.js'
import { EMPTY_LIVE } from '../src/lib/live-events.js'
import {
  isSession,
  newSessionId,
  pruneIds,
  relativeTime,
  sessionIdFromHash,
  sessionTitle,
  thumbSize,
  toMeta,
  toSession,
} from '../src/lib/sessions.js'

const cat: IntentSpec = JSON.parse(readFileSync(new URL('../fixtures/cat.json', import.meta.url), 'utf8'))
const photo = { id: 7, src: 'data:image/jpeg;base64,AAAA', width: 1280, height: 960, name: 'cat.jpg' }
const look = { cutToDrawing: true, printDrawing: false }

test('a session title is the plan theme, capitalised, or "Untitled drawing"', () => {
  assert.equal(sessionTitle(cat), 'Cat badge')
  assert.equal(sessionTitle({ theme: '  ' }), 'Untitled drawing')
  assert.equal(sessionTitle(undefined), 'Untitled drawing')
})

test('toSession keeps what the screen needs, drops the photo id, and takes the first read from the conversation', () => {
  const read = settleTurn(
    [askTurn({ kind: 'photo' }, 1000)],
    { ...EMPTY_LIVE, steps: [{ label: 'Reading the photo', at: 10 }], thought: { text: 'Hm', startedAt: 5, endedAt: 900 } },
    { status: 'done', agentMs: 6200, spec: cat, events: [{ at: 0, e: { type: 'step', label: 'Reading the photo' } }] },
  )
  const chat = [...read, askTurn({ kind: 'change', text: 'make the eyes green' }, 2000)]
  const s = toSession(
    { photo, source: { kind: 'upload' }, stage: 'board', spec: cat, agentMs: 6200, look, steps: [{ label: 'Change: "x"', at: 0 }], chat },
    { id: 'abc', createdAt: 500, thumb: 'data:thumb' },
    { board: { circuitJson: [{}], errors: [], stats: { leds: 2, groups: 1, currentMa: 4, widthMm: 40, heightMm: 40 }, tries: 1, scale: 1, ms: 1300 } },
    9999,
  )!
  assert.ok(s)
  assert.equal(s.id, 'abc')
  assert.equal(s.title, 'Cat badge')
  assert.equal(s.createdAt, 500)
  assert.equal(s.updatedAt, 9999)
  assert.equal('id' in s.photo, false)
  assert.equal(s.photo.src, photo.src)
  assert.deepEqual(s.source, { kind: 'upload' })
  assert.deepEqual(s.steps, [{ label: 'Reading the photo', at: 10 }]) // the first read's, not the change's
  assert.equal(s.events?.length, 1)
  assert.equal(s.chat.length, 2)
  assert.equal(s.board?.ms, 1300)
  assert.ok(isSession(s))
  // It survives a structured clone (what IndexedDB stores) unchanged.
  assert.deepEqual(structuredClone(s), s)
  assert.deepEqual(toMeta(s), { id: 'abc', title: 'Cat badge', createdAt: 500, updatedAt: 9999, thumb: 'data:thumb', stage: 'board', colors: ['red', 'red'] })
})

test('toSession: a sample keeps its id; no photo means nothing to save', () => {
  const sample = { id: 'cat', label: 'Cat', note: '', url: '/cat.jpg' }
  const s = toSession({ photo, source: { kind: 'sample', sample }, stage: 'understand', look, steps: [], chat: [] }, { id: 'x', createdAt: 1 })!
  assert.deepEqual(s.source, { kind: 'sample', sampleId: 'cat' })
  assert.equal(s.spec, undefined)
  assert.equal(toSession({ photo: undefined, stage: 'draw', look, steps: [], chat: [] }, { id: 'x', createdAt: 1 }), undefined)
})

test('isSession refuses old or broken records', () => {
  assert.equal(isSession(undefined), false)
  assert.equal(isSession({ version: 2, id: 'a' }), false)
  assert.equal(isSession({ version: 1, id: 'a', photo: { src: 'x' }, look }), false) // no chat
})

test('pruning keeps the most recently used and drops the rest', () => {
  const metas = Array.from({ length: 35 }, (_, i) => ({ id: `s${i}`, updatedAt: i * 10 }))
  const gone = pruneIds(metas, 30)
  assert.deepEqual(gone.sort(), ['s0', 's1', 's2', 's3', 's4'])
  assert.deepEqual(pruneIds(metas.slice(0, 3), 30), [])
  // Order in the store doesn't matter, only when each was last used.
  assert.deepEqual(pruneIds([{ id: 'new', updatedAt: 99 }, { id: 'old', updatedAt: 1 }, { id: 'mid', updatedAt: 50 }], 2), ['old'])
})

test('thumbnails fit 160 px on the long side and never scale up', () => {
  assert.deepEqual(thumbSize(1280, 960), { width: 160, height: 120 })
  assert.deepEqual(thumbSize(720, 1280), { width: 90, height: 160 })
  assert.deepEqual(thumbSize(100, 80), { width: 100, height: 80 })
  assert.deepEqual(thumbSize(4000, 10), { width: 160, height: 1 })
})

test('relative times read plainly', () => {
  const now = new Date(2026, 11, 5, 15, 0).getTime()
  assert.equal(relativeTime(now - 20_000, now), 'Just now')
  assert.equal(relativeTime(now - 5 * 60_000, now), '5 min ago')
  assert.equal(relativeTime(now - 3 * 3_600_000, now), '3 h ago')
  assert.equal(relativeTime(new Date(2026, 11, 4, 23, 0).getTime(), now), 'Yesterday')
  assert.equal(relativeTime(new Date(2026, 11, 1, 12, 0).getTime(), now), '4 days ago')
  assert.equal(relativeTime(new Date(2026, 10, 28, 12, 0).getTime(), now), '28 Nov')
  assert.equal(relativeTime(new Date(2025, 10, 28, 12, 0).getTime(), now), '28 Nov 2025')
})

test('session ids are URL-safe and read back from the hash', () => {
  const id = newSessionId()
  assert.match(id, /^[a-z0-9]+$/)
  assert.equal(sessionIdFromHash(`#s=${id}`), id)
  assert.equal(sessionIdFromHash('#x=1&s=abc9'), 'abc9')
  assert.equal(sessionIdFromHash(''), undefined)
  assert.equal(sessionIdFromHash('#section'), undefined)
})

test('a turn settles with what the agent showed, and only the running turn', () => {
  const chat = [askTurn({ kind: 'photo' })]
  const live = { ...EMPTY_LIVE, tools: [{ id: 't1', name: 'check_design', summary: 'Checking', at: 10, running: true }] }
  const done = settleTurn(chat, live, { status: 'done', agentMs: 3000, spec: cat })
  assert.equal(done[0].reply.status, 'done')
  assert.equal(done[0].reply.tools[0].running, false) // nothing is left spinning in a saved turn
  assert.equal(done[0].reply.agentMs, 3000)
  assert.equal(settleTurn(done, live, { status: 'failed' }), done) // nothing running: unchanged
  assert.deepEqual(settleTurn([], live, { status: 'done' }), [])
})

test('a turn that was running when the page closed shows as stopped', () => {
  const chat = stopRunning([askTurn({ kind: 'change', text: 'green eyes' })], 'This stopped when the page closed.')
  assert.equal(chat[0].reply.status, 'failed')
  assert.equal(chat[0].reply.error?.message, 'This stopped when the page closed.')
})

test('describeChange says what happened to the lights', () => {
  const green = { ...cat, lights: cat.lights.map((l) => ({ ...l, color: 'green' as const })) }
  assert.deepEqual(describeChange(cat, green), ['The eyes: red to green'])
  assert.deepEqual(describeChange(cat, cat), [])

  const oneEye = { ...cat, lights: cat.lights.filter((l) => l.at === 'left_eye') }
  assert.deepEqual(describeChange(cat, oneEye), ['Removed the light on the right eye'])
  assert.deepEqual(describeChange(oneEye, cat), ['Added a red light on the right eye'])

  const nose = { ...cat, lights: [...cat.lights, { at: 'nose', color: 'yellow' as const, group: 'eyes' }] }
  assert.deepEqual(describeChange(cat, nose), ['Added a yellow light on the nose'])

  const always = { ...cat, groups: [{ id: 'eyes', trigger: 'always' as const }] }
  assert.deepEqual(describeChange(cat, always), ['Changed how the lights switch on'])
})

test('the last finished change gives the header its time', () => {
  const asked = [askTurn({ kind: 'photo' }), askTurn({ kind: 'change', text: 'green' })]
  assert.equal(lastFinishedChange(asked), undefined)
  const done = settleTurn(asked, EMPTY_LIVE, { status: 'done', agentMs: 3000, buildMs: 1100 })
  assert.deepEqual(lastFinishedChange(done), { text: 'green', ms: 4100 })
})
