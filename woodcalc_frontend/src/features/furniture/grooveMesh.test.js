import { describe, expect, it } from 'vitest'
import { evaluate, rectangleSource } from './editorOps'
import { evaluateFeatures } from './features'
import { buildPartGeometry } from './outlineShape'
import { carveGrooves, centreline, grooveBrush, grooveCount, grooveOverlay, grooveSection, HIGH_QUALITY_LIMIT } from './grooveMesh'
import { buildPath } from './features'

const rect = (w, h) => evaluate(rectangleSource(w, h)).outline

function volume(geometry) {
  const p = geometry.attributes.position
  const idx = geometry.index ? geometry.index.array : [...Array(p.count).keys()]
  let v = 0
  for (let k = 0; k < idx.length; k += 3) {
    const [a, b, c] = [idx[k], idx[k + 1], idx[k + 2]].map((i) => [p.getX(i), p.getY(i), p.getZ(i)])
    v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
  }
  return v / 6
}

const array = (patch = {}) => ({ id: 'g1', type: 'flute_array', depth: 3, profile: 'v', angle: 90, spacing: 30, direction: 'vertical', ...patch })

describe('groove 3D geometry', () => {
  const outline = rect(600, 800)
  const resolve = (features, thickness = 18) => evaluateFeatures(features, outline, thickness).resolved

  it('builds V, flat and round cross sections that reach the requested depth', () => {
    expect(Math.min(...grooveSection({ profile: 'v', angle: 90, depth: 3 }, 6).map((p) => p[1]))).toBeCloseTo(-3)
    expect(Math.min(...grooveSection({ profile: 'flat', depth: 4 }, 8).map((p) => p[1]))).toBeCloseTo(-4)
    const round = grooveSection({ profile: 'round', width: 8, depth: 2 }, 6.93)
    expect(Math.min(...round.map((p) => p[1]))).toBeCloseTo(-2)
  })

  it('tessellates arcs in the centreline', () => {
    const segs = buildPath({ from: [0, 0], segments: [{ type: 'arc', to: [200, 0], center: [100, 0], clockwise: true }] })
    const pts = centreline(segs)
    expect(pts.length).toBeGreaterThan(20)
    expect(pts[pts.length - 1][0]).toBeCloseTo(200)
  })

  it('makes a closed brush whose volume is the V area times the length', () => {
    const resolved = resolve([array()])
    const brush = grooveBrush(resolved, 18)
    const extra = 19 * (2 * (3 + 1)) * ((3 + 1) ** 2)
    expect(volume(brush)).toBeGreaterThan(19 * 800 * 9)
    expect(volume(brush)).toBeLessThan(19 * 820 * 16 + extra)
  })

  it('carves the V-grooves out of the part on High quality', () => {
    const base = buildPartGeometry(outline, 18)
    const before = volume(base)
    const carved = carveGrooves(base, resolve([array()]), 18)
    const removed = before - volume(carved)
    expect(removed).toBeCloseTo(19 * 800 * 9, -2)
    carved.computeBoundingBox()
    expect(carved.boundingBox.max.z).toBeCloseTo(18)
    expect(carved.boundingBox.min.z).toBeCloseTo(0)
  })

  it('carves back-face grooves from the other side', () => {
    const base = buildPartGeometry(outline, 18)
    const carved = carveGrooves(base, resolve([array({ face: 'back', profile: 'flat', width: 6, depth: 4 })]), 18)
    expect(volume(base) - volume(carved)).toBeCloseTo(19 * 800 * 24, -2)
  })

  it('draws a Low quality overlay just off the face and skips CSG for very large arrays', () => {
    const resolved = resolve([array()])
    const overlay = grooveOverlay(resolved, 18)
    overlay.computeBoundingBox()
    expect(overlay.boundingBox.min.z).toBeGreaterThan(18)
    expect(grooveCount(resolved)).toBe(19)
    const many = resolve([array({ spacing: 6, direction: 'horizontal' })], 18)
    if (grooveCount(many) > HIGH_QUALITY_LIMIT) expect(carveGrooves(buildPartGeometry(outline, 18), many, 18)).toBeNull()
  })
})
