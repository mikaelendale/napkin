// core/trace.ts on the saved sample photos: the outline follows the drawing (ears, star points, antenna),
// every landmark sits inside it, notes and arrows stay off the silkscreen, and it is fast enough to run in the browser.
// Previews of the same runs: pnpm exec tsx scripts/trace-preview.ts (samples/trace/<name>.png).
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { convexHull, pointInPolygon, polygonArea, traceDoodle, type Pt, type RGBAImage } from '../core/trace.js'
import { decodeImage, landmarkCentres, loadSamples, type Sample } from '../scripts/trace-preview.js'

const samples = new Map(loadSamples().map((s) => [s.name, s]))
const images = new Map<string, RGBAImage>()
function load(name: string): { s: Sample; img: RGBAImage } {
  const s = samples.get(name)
  assert.ok(s, `sample ${name} has a saved spec`)
  if (!images.has(name)) images.set(name, decodeImage(s.file))
  return { s, img: images.get(name)! }
}

/** Every stroke, densified to a point every ~2 units so a straight run can't skip past a check. */
function strokePoints(strokes: Pt[][]): Pt[] {
  const out: Pt[] = []
  for (const l of strokes) {
    out.push(l[0])
    for (let i = 1; i < l.length; i++) {
      const n = Math.max(1, Math.ceil(Math.hypot(l[i].x - l[i - 1].x, l[i].y - l[i - 1].y) / 2))
      for (let k = 1; k <= n; k++) out.push({ x: l[i - 1].x + ((l[i].x - l[i - 1].x) * k) / n, y: l[i - 1].y + ((l[i].y - l[i - 1].y) * k) / n })
    }
  }
  return out
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

const hullRatio = (poly: Pt[]) => polygonArea(poly) / polygonArea(convexHull(poly))

// name -> the most the outline's area may be of its convex hull (non-convex where the drawing is)
const CASES: Record<string, number> = {
  'test-cat': 0.93, // ears
  'doodle-heart': 0.97, // the dip at the top
  'doodle-star': 0.75, // five points
  'test-robot': 0.93, // antenna on a stick
  'test-robot-4x3': 0.93, // same robot, 4:3 photo (Pt space is anisotropic)
  'webcam-cat': 0.93, // real webcam capture, dark border round the card
}

describe('traceDoodle on the saved samples', () => {
  for (const [name, maxRatio] of Object.entries(CASES)) {
    test(`${name}: a clean outline round the whole drawing`, () => {
      const { s, img } = load(name)
      const { outline, strokes } = traceDoodle(img, s.spec.shape.box_2d)
      assert.ok(outline, 'outline found')
      assert.ok(outline.length >= 8, `outline has ${outline.length} points`)
      const [first, last] = [outline[0], outline[outline.length - 1]]
      assert.ok(first.x !== last.x || first.y !== last.y, 'no repeated last point')
      for (const p of outline) assert.ok(p.x >= 0 && p.x <= 1000 && p.y >= 0 && p.y <= 1000, `outline point in Pt space: ${JSON.stringify(p)}`)
      for (const lm of s.spec.landmarks) {
        const c = landmarkCentres({ ...s.spec, landmarks: [lm] })[0]
        assert.ok(pointInPolygon(c, outline), `${lm.id} centre ${JSON.stringify(c)} is inside the outline`)
      }
      const ratio = hullRatio(outline)
      assert.ok(ratio < maxRatio, `outline is non-convex: area / hull = ${ratio.toFixed(3)} (want < ${maxRatio})`)
      assert.ok(strokes.length > 0, 'some strokes')
      const pts = strokePoints(strokes)
      const outside = pts.filter((p) => !pointInPolygon(p, outline))
      assert.equal(outside.length, 0, `every stroke is inside the outline (${outside.length} points outside)`)
      assert.ok(strokes.reduce((n, l) => n + l.length, 0) <= 1500, 'stroke points capped at 1500')
    })
  }

  test('the cat keeps its ears: the outline reaches above the head circle', () => {
    for (const name of ['test-cat', 'webcam-cat', 'hero-cat', 'scorecard-01-cat']) {
      const { s, img } = load(name)
      const { outline } = traceDoodle(img, s.spec.shape.box_2d)
      assert.ok(outline, `${name}: outline`)
      // Ear tips stick up past the head circle's top at the left and right thirds of the face.
      const [ymin, xmin, ymax, xmax] = s.spec.shape.box_2d
      const cx = (xmin + xmax) / 2
      const third = (xmax - xmin) / 3
      const topNear = (x: number) => Math.min(...outline.filter((p) => Math.abs(p.x - x) < third / 2).map((p) => p.y))
      const middle = topNear(cx)
      assert.ok(topNear(cx - third) < middle - 0.05 * (ymax - ymin), `${name}: left ear rises above the head`)
      assert.ok(topNear(cx + third) < middle - 0.05 * (ymax - ymin), `${name}: right ear rises above the head`)
    }
  })

  test("the cat's handwritten note and its arrow are not in the strokes", () => {
    const { s, img } = load('test-cat')
    const pts = strokePoints(traceDoodle(img, s.spec.shape.box_2d).strokes)
    // The note "eyes glow pink, press nose" runs below the head, y ~ 845-900.
    assert.equal(pts.filter((p) => p.y > 840).length, 0, 'nothing from the note line')
    // The arrow from the note to the nose crosses the head; its inside part (ink checked at these points) is erased too.
    const near = pts.filter((p) => distToSegment(p, { x: 575, y: 665 }, { x: 620, y: 720 }) < 10)
    assert.equal(near.length, 0, `no stroke along the arrow inside the head (${near.length} points)`)

    const cam = load('webcam-cat')
    const camPts = strokePoints(traceDoodle(cam.img, cam.s.spec.shape.box_2d).strokes)
    // Webcam capture: the note sits at y ~ 835-895 in Pt space.
    assert.equal(camPts.filter((p) => p.y > 830).length, 0, 'webcam: nothing from the note line')
  })

  test('the robot keeps its antenna (stick and ball) but not the arrows from its notes', () => {
    const { s, img } = load('test-robot')
    const { outline, strokes } = traceDoodle(img, s.spec.shape.box_2d)
    assert.ok(outline)
    const antenna = s.spec.landmarks.find((l) => l.id === 'antenna')
    assert.ok(antenna, 'spec has the antenna')
    const top = Math.min(...outline.map((p) => p.y))
    assert.ok(top < antenna.box_2d[0] + 5, `outline reaches the antenna ball (top ${top.toFixed(0)})`)
    // The note "eyes always on" points from the bottom left into the face: no stroke runs along that arrow.
    const pts = strokePoints(strokes)
    const near = pts.filter((p) => distToSegment(p, { x: 310, y: 690 }, { x: 350, y: 600 }) < 8)
    assert.equal(near.length, 0, `no stroke along the arrow inside the head (${near.length} points)`)
  })

  test('the landmark keep option is honoured and changes nothing on clean drawings', () => {
    const { s, img } = load('doodle-star')
    const a = traceDoodle(img, s.spec.shape.box_2d)
    const b = traceDoodle(img, s.spec.shape.box_2d, { keep: landmarkCentres(s.spec) })
    assert.deepEqual(a.outline, b.outline)
  })
})

describe('traceDoodle falls back to null', () => {
  const W = 400
  const blank = (): RGBAImage => ({ width: W, height: W, data: new Uint8ClampedArray(W * W * 4).fill(255) })
  const ink = (img: RGBAImage, x: number, y: number, r = 3) => {
    for (let yy = Math.round(y - r); yy <= Math.round(y + r); yy++)
      for (let xx = Math.round(x - r); xx <= Math.round(x + r); xx++) {
        if ((xx - x) ** 2 + (yy - y) ** 2 > r * r) continue
        img.data.set([30, 30, 30, 255], (yy * W + xx) * 4)
      }
  }

  test('on a blank card', () => {
    const t = traceDoodle(blank(), [200, 200, 800, 800])
    assert.equal(t.outline, null)
    assert.deepEqual(t.strokes, [])
  })

  test('on an open drawing (a wavy line), keeping its strokes inside the shape box', () => {
    const img = blank()
    for (let x = 90; x <= 310; x += 0.5) ink(img, x, 200 + 60 * Math.sin((x - 90) / 35))
    const t = traceDoodle(img, [300, 200, 700, 800])
    assert.equal(t.outline, null)
    assert.ok(t.strokes.length > 0, 'the line is still printed')
    for (const p of t.strokes.flat()) assert.ok(p.x > 180 && p.x < 820 && p.y > 280 && p.y < 720, 'stroke inside the shape box')
  })
})

test('traces a 1280 px photo in under 60 ms', () => {
  // test-cat scaled up to 1280 x 1280 (nearest neighbour), the size the browser sends.
  const { s, img } = load('test-cat')
  const N = 1280
  const big: RGBAImage = { width: N, height: N, data: new Uint8ClampedArray(N * N * 4) }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = (Math.floor((y * img.height) / N) * img.width + Math.floor((x * img.width) / N)) * 4
      big.data.set(img.data.subarray(i, i + 4), (y * N + x) * 4)
    }
  for (let k = 0; k < 3; k++) traceDoodle(big, s.spec.shape.box_2d) // warm up the JIT
  // Best of up to 20 runs: the cost of the code itself, not of whatever else shares the CPU (the other test files
  // run in parallel, and so may builds). Stops as soon as one run is inside the budget.
  let best = Infinity
  for (let k = 0; k < 20 && best >= 60; k++) {
    const t0 = performance.now()
    const r = traceDoodle(big, s.spec.shape.box_2d)
    best = Math.min(best, performance.now() - t0)
    assert.ok(r.outline)
  }
  assert.ok(best < 60, `best run: ${best.toFixed(1)} ms`)
})
