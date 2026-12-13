import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { bendColumns, bendPoint, bentBoxGeometry, extraGeometry, gridBoxGeometry } from './claddingMesh'
import { groovePositions } from './claddingOps'

const CASES = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/cladding_cases.json', import.meta.url), 'utf8'))
const caseOf = (name) => CASES.find((c) => c.name === name).expected

describe('bending curved cladding parts', () => {
  it('lays the front face of a half round sheet on the 600 mm arc', () => {
    const w = 600 * Math.PI
    const bend = { radius: 600, side: 'convex' }
    expect(bendPoint(0, 0, 18, w, 18, bend).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0, 0])
    expect(bendPoint(w / 2, 0, 18, w, 18, bend)[0]).toBeCloseTo(600, 6)
    expect(bendPoint(w / 2, 0, 18, w, 18, bend)[2]).toBeCloseTo(600, 6)
    expect(bendPoint(w, 0, 18, w, 18, bend)[0]).toBeCloseTo(1200, 6)
    const back = bendPoint(w / 2, 0, 0, w, 18, bend)
    expect(back[2]).toBeCloseTo(582, 6)
  })

  it('bends a concave sheet away from the viewer', () => {
    const w = 2000 * 1.287
    const p = bendPoint(w / 2, 0, 18, w, 18, { radius: 2000, side: 'concave' })
    expect(p[2]).toBeLessThan(-300)
  })

  it('keeps the V-grooves of acceptance sheet (c) equally spaced along the arc in 3D', () => {
    const sheet = caseOf('acceptance_c_curved_vgroove_sheet').parts[0]
    const xs = groovePositions(sheet.features[0])
    expect(xs).toHaveLength(62)
    const pts = xs.map((x) => bendPoint(x, 0, sheet.thickness, sheet.width, sheet.thickness, sheet.bend))
    const chords = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[2] - pts[i][2]))
    chords.forEach((c) => expect(c).toBeCloseTo(2 * 600 * Math.sin(15 / 600), 6))
  })

  it('builds a bent box whose front face sits on the circle', () => {
    const bend = { radius: 600, side: 'convex' }
    const g = bentBoxGeometry(600 * Math.PI, 2400, 18, bend)
    expect(bendColumns(600 * Math.PI, bend)).toBe(90)
    const pos = g.getAttribute('position')
    let onFront = 0
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i) - 600, pos.getZ(i))
      if (Math.abs(r - 600) < 1e-3) onFront += 1
    }
    expect(onFront).toBeGreaterThan(300)
    expect(g.boundingBox.max.z).toBeCloseTo(600, 3)
  })

  it('makes flat boxes for the gap backing and inserts of acceptance unit (a)', () => {
    const backing = caseOf('acceptance_a_mixed_strips_with_gaps').extras[0]
    expect(backing.kind).toBe('backing')
    const g = extraGeometry(backing)
    expect(g.boundingBox.max.x).toBeCloseTo(2400, 6)
    expect(g.boundingBox.max.z).toBeCloseTo(2, 6)
    expect(gridBoxGeometry(10, 20, 3, 1).getIndex().count).toBe(36)
  })
})
