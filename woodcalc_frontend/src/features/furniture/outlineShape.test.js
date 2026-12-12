import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { resolveSource, measure } from './outline'
import { buildPartGeometry, grainUV, outlineToShape, partTransform, MM } from './outlineShape'

const CASES = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/cases.json', import.meta.url), 'utf8'))
const headboard = resolveSource(CASES.find((c) => c.name === 'headboard').outline_source).outline

function capArea(geometry, z) {
  const pos = geometry.attributes.position
  const index = geometry.index
  let area = 0
  const n = index ? index.count : pos.count
  const v = (i) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i) : i)
  for (let i = 0; i < n; i += 3) {
    const a = v(i), b = v(i + 1), c = v(i + 2)
    if ([a, b, c].every((p) => Math.abs(p.z - z) < 1e-6)) area += new THREE.Triangle(a, b, c).getArea()
  }
  return area
}

describe('outline to THREE.Shape', () => {
  it('has the contour and one path per hole', () => {
    const shape = outlineToShape(headboard)
    expect(shape.holes).toHaveLength(2)
    const box = new THREE.Box2().setFromPoints(shape.getPoints())
    expect(box.min.x).toBeCloseTo(0, 6)
    expect(box.max.x).toBeCloseTo(1200, 6)
    expect(box.max.y).toBeCloseTo(631.2, 1)
  })
})

describe('extruded part geometry', () => {
  const geometry = buildPartGeometry(headboard, 18, { grain: 'height', physW: 1300, physH: 2800 })

  it('is the bounding box by the thickness', () => {
    const b = geometry.boundingBox
    expect([b.min.x, b.min.y, b.min.z]).toEqual([0, 0, 0].map((v) => expect.closeTo(v, 4)))
    expect(b.max.x).toBeCloseTo(1200, 4)
    expect(b.max.y).toBeCloseTo(631.2, 1)
    expect(b.max.z).toBeCloseTo(18, 6)
  })

  it('has front and back faces with the outline area minus the holes', () => {
    const area = measure(headboard).area_mm2
    expect(Math.abs(capArea(geometry, 0) - area) / area).toBeLessThan(5e-4)
    expect(Math.abs(capArea(geometry, 18) - area) / area).toBeLessThan(5e-4)
  })

  it('maps texture by the material size in mm, following the grain', () => {
    const uv = geometry.attributes.uv
    const pos = geometry.attributes.position
    let checked = 0
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getZ(i)) > 1e-6 && Math.abs(pos.getZ(i) - 18) > 1e-6) continue
      const nz = Math.abs(geometry.attributes.normal.getZ(i))
      if (nz < 0.99) continue
      expect(uv.getX(i)).toBeCloseTo(pos.getX(i) / 1300, 6)
      expect(uv.getY(i)).toBeCloseTo(pos.getY(i) / 2800, 6)
      checked++
    }
    expect(checked).toBeGreaterThan(100)
  })

  it('swaps the texture axes for grain along the width', () => {
    expect(grainUV('width', 1300, 2800)(1200, 600)).toEqual([600 / 1300, 1200 / 2800])
    expect(grainUV('height', 1300, 2800)(1200, 600)).toEqual([1200 / 1300, 600 / 2800])
    expect(grainUV('none')(600, 300)).toEqual([1, 0.5])
  })
})

describe('part transform', () => {
  it('converts mm and degrees and applies mirror flags', () => {
    const t = partTransform({ position: { x: 1000, y: 0, z: -250 }, rotation: { x: 0, y: 90, z: 0 }, mirror: { x: true, y: false, z: false } })
    expect(t.position).toEqual([1, 0, -0.25])
    expect(t.rotation[1]).toBeCloseTo(Math.PI / 2)
    expect(t.scale).toEqual([-MM, MM, MM])
    expect(t.mirrored).toBe(true)
  })

  it('defaults to the origin', () => {
    expect(partTransform({})).toEqual({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [MM, MM, MM], mirrored: false })
  })
})

describe('geometry cache key', () => {
  it('builds the same geometry from the key and returns null for a bad outline', async () => {
    const { geometryFromKey, partGeometryKey } = await import('./outlineShape')
    const part = { outline: headboard, thickness: '18.00', grain_direction: 'width' }
    const g = geometryFromKey(partGeometryKey(part, 1300, 2800))
    expect(g.boundingBox.max.z).toBeCloseTo(18)
    expect(partGeometryKey(part, 1300, 2800)).toBe(partGeometryKey({ ...part, label: 'x', position: { x: 5 } }, 1300, 2800))
    expect(geometryFromKey(partGeometryKey({ ...part, outline: { contour: [] } }))).toBeNull()
  })
})
