import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CARD_ASPECT, cameraErrorKind, coverCrop, defaultMirror, fitWithin, frameRect } from '../src/lib/camera-frame.js'

const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`)

test('frameRect fits a wide A5 card inside the margin, centred', () => {
  const r = frameRect({ width: 800, height: 600 }, true, 20)
  close(r.width / r.height, CARD_ASPECT)
  assert.ok(r.width <= 760 + 1e-9 && r.height <= 560 + 1e-9)
  close(r.x + r.width / 2, 400)
  close(r.y + r.height / 2, 300)
  // width-limited here: 760 wide
  close(r.width, 760)
})

test('frameRect fits a tall card by height in a wide container', () => {
  const r = frameRect({ width: 800, height: 600 }, false, 20)
  close(r.height, 560)
  close(r.width, 560 / CARD_ASPECT)
  close(r.x + r.width / 2, 400)
})

test('coverCrop maps the display to the video when aspects match', () => {
  const crop = coverCrop({ width: 640, height: 360 }, { width: 1280, height: 720 }, { x: 64, y: 36, width: 320, height: 180 }, false)
  assert.deepEqual(crop, { x: 128, y: 72, width: 640, height: 360 })
})

test('coverCrop accounts for object-fit cover cropping the sides', () => {
  // 1920x1080 video shown in a 600x600 box: scale = 600/1080, shown width 1066.67, offset x = -233.33
  const display = { width: 600, height: 600 }
  const video = { width: 1920, height: 1080 }
  const full = coverCrop(display, video, { x: 0, y: 0, width: 600, height: 600 }, false)
  close(full.x, 420)
  close(full.y, 0)
  close(full.width, 1080)
  close(full.height, 1080)
})

test('coverCrop accounts for object-fit cover cropping top and bottom', () => {
  // 1280x720 video in a 1000x300 box: scale = 1000/1280, shown height 562.5, offset y = -131.25
  const crop = coverCrop({ width: 1000, height: 300 }, { width: 1280, height: 720 }, { x: 0, y: 0, width: 1000, height: 300 }, false)
  close(crop.x, 0)
  close(crop.y, 168)
  close(crop.width, 1280)
  close(crop.height, 384)
})

test('a mirrored preview crops the other side of the real frame', () => {
  const display = { width: 640, height: 360 }
  const video = { width: 640, height: 360 }
  // The user sees the card in the left quarter of a mirrored preview: it is really in the right quarter.
  const crop = coverCrop(display, video, { x: 0, y: 0, width: 160, height: 360 }, true)
  assert.deepEqual(crop, { x: 480, y: 0, width: 160, height: 360 })
  // A centred frame is the same either way.
  const centred = { x: 120, y: 30, width: 400, height: 300 }
  assert.deepEqual(coverCrop(display, video, centred, true), coverCrop(display, video, centred, false))
})

test('coverCrop clamps to the video', () => {
  const crop = coverCrop({ width: 100, height: 100 }, { width: 100, height: 100 }, { x: -10, y: 90, width: 50, height: 50 }, false)
  assert.deepEqual(crop, { x: 0, y: 90, width: 40, height: 10 })
})

test('fitWithin scales the long side down to 1280 and never up', () => {
  assert.deepEqual(fitWithin({ width: 2560, height: 1804 }), { width: 1280, height: 902 })
  assert.deepEqual(fitWithin({ width: 900, height: 1600 }), { width: 720, height: 1280 })
  assert.deepEqual(fitWithin({ width: 640, height: 480 }), { width: 640, height: 480 })
})

test('defaultMirror mirrors laptop webcams but not phone or rear cameras', () => {
  assert.equal(defaultMirror('Integrated Camera (04f2:b6dd)'), true)
  assert.equal(defaultMirror('Phone Camera'), false)
  assert.equal(defaultMirror('Back Camera'), false)
})

test('cameraErrorKind maps getUserMedia errors to plain cases', () => {
  const err = (name: string) => Object.assign(new Error(name), { name })
  assert.equal(cameraErrorKind(err('NotAllowedError')), 'denied')
  assert.equal(cameraErrorKind(err('NotFoundError')), 'none')
  assert.equal(cameraErrorKind(err('NotReadableError')), 'busy')
  assert.equal(cameraErrorKind(err('NotSupportedError')), 'unsupported')
  assert.equal(cameraErrorKind(err('TypeError')), 'failed')
  assert.equal(cameraErrorKind({ name: 'NotAllowedError' }), 'denied')
})
