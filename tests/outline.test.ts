// core/outline.ts: smooth curves, and the measures check_design uses on a designed edge.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { catmullRom, insidePolygon, narrowestNeck, selfCrossing, tightestTurn, type Pt } from '../core/outline.js'

const ring = (cx: number, cy: number, r: number, n: number, from = 0): Pt[] =>
  Array.from({ length: n }, (_, i) => ({ x: cx + r * Math.cos(from + (2 * Math.PI * i) / n), y: cy + r * Math.sin(from + (2 * Math.PI * i) / n) }))
const near = (a: Pt, b: Pt, tol: number) => Math.hypot(a.x - b.x, a.y - b.y) <= tol

describe('curves', () => {
  test('a closed curve passes through every control point, once round, with no repeated end', () => {
    const pts = ring(500, 500, 300, 8)
    const curve = catmullRom(pts, true)
    for (const p of pts) assert.ok(curve.some((c) => near(c, p, 1e-6)), `passes through (${p.x.toFixed(0)}, ${p.y.toFixed(0)})`)
    assert.ok(!near(curve[0], curve.at(-1)!, 1), 'first point not repeated at the end')
    for (let i = 1; i < curve.length; i++) assert.ok(near(curve[i], curve[i - 1], 6), 'samples close together')
  })

  test('8 points on a circle make a round curve (centripetal: no wobble)', () => {
    const curve = catmullRom(ring(0, 0, 100, 8), true, 1)
    for (const p of curve) assert.ok(Math.abs(Math.hypot(p.x, p.y) - 100) < 2.5, `radius ${Math.hypot(p.x, p.y).toFixed(1)} stays near 100`)
    const turn = tightestTurn(curve, 10)
    assert.ok(turn.radius > 65 && turn.radius < 115, `tightest turn ${turn.radius.toFixed(1)} is close to the circle's`)
  })

  test('an open stroke keeps both ends', () => {
    const line = catmullRom([{ x: 0, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 0 }], false)
    assert.deepEqual(line[0], { x: 0, y: 0 })
    assert.deepEqual(line.at(-1), { x: 100, y: 0 })
  })
})

describe('measures', () => {
  test('selfCrossing finds a figure eight and passes a plain loop', () => {
    const eight = [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 100, y: 0 }, { x: 0, y: 100 }]
    assert.ok(selfCrossing(eight))
    assert.equal(selfCrossing(catmullRom(ring(0, 0, 50, 6), true)), null)
  })

  test('a tight corner is found where it is', () => {
    const square = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }]
    const dense = square.flatMap((p, i) => {
      const q = square[(i + 1) % 4]
      return Array.from({ length: 40 }, (_, k) => ({ x: p.x + ((q.x - p.x) * k) / 40, y: p.y + ((q.y - p.y) * k) / 40 }))
    })
    const turn = tightestTurn(dense)
    assert.ok(turn.radius < 2, `a square corner is tight (${turn.radius.toFixed(2)} mm)`)
    assert.equal(turn.index % 40, 0, 'at a corner')
  })

  test('a dumbbell has a neck; a head with a thin ear does not', () => {
    // two 15 mm discs joined by a 6 mm bar
    const left = ring(-25, 0, 15, 60).filter((p) => p.x < -11 || Math.abs(p.y) > 3)
    const right = ring(25, 0, 15, 60).filter((p) => p.x > 11 || Math.abs(p.y) > 3)
    const top = Array.from({ length: 23 }, (_, k) => ({ x: -11 + k, y: 3 }))
    const dumbbell = [...right.filter((p) => p.y > 0).sort((a, b) => b.x - a.x), ...top.reverse(), ...left.filter((p) => p.y > 0).sort((a, b) => b.x - a.x)]
    const lower = [...left.filter((p) => p.y <= 0).sort((a, b) => a.x - b.x), ...top.map((p) => ({ x: p.x, y: -3 })).sort((a, b) => a.x - b.x), ...right.filter((p) => p.y <= 0).sort((a, b) => a.x - b.x)]
    const neck = narrowestNeck([...dumbbell, ...lower], 12)
    assert.ok(neck && neck.width < 7, `neck found (${neck?.width.toFixed(1)} mm)`)

    // a 25 mm disc with a 6 mm wide, 12 mm tall ear on top
    const head = ring(0, 0, 25, 120).filter((p) => !(p.y > 20 && Math.abs(p.x) < 3))
    const ear = [{ x: 3, y: 24.8 }, { x: 3, y: 37 }, { x: -3, y: 37 }, { x: -3, y: 24.8 }]
    const at = head.findIndex((p, i) => p.x > 0 && head[(i + 1) % head.length].x < 0 && p.y > 0)
    const withEar = [...head.slice(0, at + 1), ...ear, ...head.slice(at + 1)]
    assert.equal(narrowestNeck(withEar, 12), null, 'an ear is not a neck')
  })

  test('insidePolygon', () => {
    const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
    assert.ok(insidePolygon({ x: 5, y: 5 }, sq))
    assert.ok(!insidePolygon({ x: 15, y: 5 }, sq))
  })
})
