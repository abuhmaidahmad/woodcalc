import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { OutlineError } from './outline'
import { rectangleSource, evaluate } from './editorOps'
import { Region, cleanFeatures, cutWidth, evaluateFeatures, grooveTotals, referenceArcIndex, resolveFeatures, summarize } from './features'

const CASES = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/feature_cases.json', import.meta.url), 'utf8'))

const outlineOf = (c) => evaluate('rect' in c ? rectangleSource(...c.rect) : c.outline_source).outline

describe('shared feature cases', () => {
  CASES.forEach((c) => {
    it(c.name, () => {
      const outline = outlineOf(c)
      if (c.error) {
        let error = null
        try {
          resolveFeatures(cleanFeatures(c.features), outline, c.thickness)
        } catch (e) {
          error = e
        }
        expect(error).toBeInstanceOf(OutlineError)
        expect(error.code).toBe(c.error.code)
        expect(error.message).toBe(c.error.message)
        expect(error.detail.feature).toBe(c.error.feature)
        return
      }
      expect(summarize(resolveFeatures(cleanFeatures(c.features), outline, c.thickness))).toEqual(c.expected)
    })
  })

  it('keeps every groove clear of holes', () => {
    ['array_split_by_hole', 'groove_skips_hole', 'arc_groove_skips_hole'].forEach((name) => {
      const c = CASES.find((x) => x.name === name)
      const outline = outlineOf(c)
      const region = new Region(outline)
      resolveFeatures(cleanFeatures(c.features), outline, c.thickness).forEach((r) => {
        r.grooves.forEach((g) => g.pieces.flat().forEach((seg) => {
          for (let k = 0; k <= 50; k++) expect(region.blocked(seg.pointAt(seg.length * k / 50), r.cutWidth / 2 - 0.01)).toBe(false)
        }))
      })
    })
  })

  it('keeps equal spacing along the arc', () => {
    CASES.filter((c) => c.arc_spacing).forEach((c) => {
      const outline = outlineOf(c)
      const features = cleanFeatures(c.features)
      const resolved = resolveFeatures(features, outline, c.thickness)[c.arc_spacing.feature]
      const arc = new Region(outline).contour[referenceArcIndex(outline, features[c.arc_spacing.feature])]
      const params = resolved.grooves.flatMap((g) => g.pieces.flat().flatMap((seg) => [seg.p0, seg.p1]))
        .filter((p) => arc.contains(p, 0.05)).map((p) => arc.paramOf(p)).sort((a, b) => a - b)
      expect(params).toHaveLength(resolved.grooves.length)
      params.slice(1).forEach((p, i) => expect(p - params[i]).toBeCloseTo(c.arc_spacing.spacing, 6))
    })
  })
})

describe('feature helpers', () => {
  it('derives the V cut width from angle and depth', () => {
    expect(cutWidth({ profile: 'v', angle: 60, depth: 3 })).toBeCloseTo(3.4641, 4)
    expect(cutWidth({ profile: 'v', angle: 90, depth: 3 })).toBeCloseTo(6, 6)
    expect(cutWidth({ profile: 'v', angle: 120, depth: 3 })).toBeCloseTo(10.3923, 4)
  })

  it('reports errors instead of throwing for the editor', () => {
    const outline = evaluate(rectangleSource(600, 600)).outline
    const bad = evaluateFeatures([{ id: 'a', type: 'flute_array', depth: 30, spacing: 30 }], outline, 18)
    expect(bad.error.code).toBe('too_deep')
    const ok = evaluateFeatures([{ id: 'a', type: 'flute_array', depth: 3, spacing: 30 }], outline, 18)
    expect(ok.error).toBeNull()
    expect(grooveTotals(ok.resolved)).toEqual({ count: 19, length: 19 * 600 })
  })
})
