import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { OutlineError } from './outline'
import { buildCladding, cleanCladding, curveGeometry, defaultCladding, evaluateCladding, otherCurveValue } from './cladding'

const CASES = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/cladding_cases.json', import.meta.url), 'utf8'))
const plain = (v) => JSON.parse(JSON.stringify(v))

describe('shared cladding cases', () => {
  CASES.forEach((c) => {
    it(c.name, () => {
      if (c.error) {
        let error = null
        try {
          buildCladding(cleanCladding(c.input), c.material, c.min_strip)
        } catch (e) {
          error = e
        }
        expect(error).toBeInstanceOf(OutlineError)
        expect(error.asDict()).toEqual(c.error)
        return
      }
      const spec = cleanCladding(c.input)
      expect(plain(spec)).toEqual(c.spec)
      expect(plain(buildCladding(spec, c.material, c.min_strip))).toEqual(c.expected)
    })
  })
})

describe('cladding geometry', () => {
  it('turns a 600 mm arc depth on a 1200 mm chord into a half round', () => {
    const geo = curveGeometry(cleanCladding({ width: 1200, height: 2400, layout: { widths: [100] }, curve: { by: 'depth', depth: 600 } }))
    expect(geo.radius).toBeCloseTo(600, 9)
    expect(geo.angle).toBeCloseTo(Math.PI, 9)
    expect(geo.developed).toBeCloseTo(600 * Math.PI, 9)
  })

  it('shows the other curve value for the one typed', () => {
    expect(otherCurveValue(1200, { by: 'depth', depth: 600 })).toBeCloseTo(600, 9)
    expect(otherCurveValue(1200, { by: 'radius', radius: 600 })).toBeCloseTo(600, 9)
    expect(otherCurveValue(2400, { by: 'radius', radius: 2000 })).toBeCloseTo(400, 9)
    expect(otherCurveValue(1200, { by: 'depth', depth: 700 })).toBeNull()
  })

  it('reports errors instead of throwing for the editor', () => {
    expect(evaluateCladding({ width: 1200 }).error.message).toBe('Cladding: height is required.')
    const ok = evaluateCladding(defaultCladding(), { board_thickness: 18 })
    expect(ok.error).toBeNull()
    expect(ok.result.parts.length).toBeGreaterThan(10)
  })

  it('keeps the strips of the acceptance unit apart by the gap', () => {
    const c = CASES.find((x) => x.name === 'acceptance_a_mixed_strips_with_gaps')
    const strips = c.expected.parts.filter((p) => p.kind === 'strip')
    strips.slice(1).forEach((s, i) => expect(s.position.x - (strips[i].position.x + strips[i].width)).toBeCloseTo(8, 6))
    expect(strips.map((s) => s.width).slice(0, 3)).toEqual([120, 60, 200])
  })
})
