import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { measure, normalizeOutline, OutlineError, parseOutline, resolveSource, sourceFromOutline, tessellateLoop } from './outline'

const CASES = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/cases.json', import.meta.url), 'utf8'))
const VALID = CASES.filter((c) => !c.error)
const INVALID = CASES.filter((c) => c.error)

const resolve = (c) => (c.outline_source ? resolveSource(c.outline_source).outline : normalizeOutline(c.outline).outline)

function shoelace(pts) {
  let s = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i - 1 + pts.length) % pts.length]
    const b = pts[i]
    s += a[0] * b[1] - b[0] * a[1]
  }
  return s / 2
}

describe('outline geometry matches the backend cases', () => {
  it.each(VALID.map((c) => [c.name, c]))('%s measures as expected', (_, c) => {
    const outline = resolve(c)
    const m = measure(outline)
    const e = c.expected
    expect(Math.abs(m.area_mm2 - e.area_mm2)).toBeLessThanOrEqual(0.02)
    expect(Math.abs(m.perimeter_mm - e.perimeter_mm)).toBeLessThanOrEqual(0.02)
    expect([m.bbox.width, m.bbox.height]).toEqual([e.width, e.height])
    expect([m.bbox.min_x, m.bbox.min_y]).toEqual([0, 0])
    expect(outline.contour).toHaveLength(e.segments)
    expect(m.hole_count).toBe(e.holes)
  })

  it.each(INVALID.map((c) => [c.name, c]))('%s is rejected', (_, c) => {
    let error = null
    try { resolve(c) } catch (e) { error = e }
    expect(error).toBeInstanceOf(OutlineError)
    expect(error.code).toBe(c.error)
    expect(error.message.length).toBeGreaterThan(10)
  })

  it.each(VALID.map((c) => [c.name, c]))('%s is counter-clockwise with clockwise holes', (_, c) => {
    const { contour, holes } = parseOutline(resolve(c))
    expect(shoelace(tessellateLoop(contour))).toBeGreaterThan(0)
    holes.forEach((h) => expect(shoelace(tessellateLoop(h))).toBeLessThan(0))
  })

  it.each(VALID.map((c) => [c.name, c]))('%s normalizes to itself', (_, c) => {
    const once = resolve(c)
    const twice = normalizeOutline(once)
    expect(twice.outline).toEqual(once)
    expect(twice.shift).toEqual([0, 0])
  })

  it('stores only lines and arcs with centers', () => {
    VALID.forEach((c) => {
      const o = resolve(c)
      ;[...o.contour, ...o.holes.flat()].forEach((seg) => {
        expect(['line', 'arc']).toContain(seg.type)
        if (seg.type === 'arc') expect(Object.keys(seg).sort()).toEqual(['center', 'clockwise', 'to', 'type'])
      })
    })
  })
})

describe('headboard', () => {
  const headboard = CASES.find((c) => c.name === 'headboard')

  it('keeps the editor source and moves it with the outline', () => {
    const shifted = { ...headboard.outline_source, contour: headboard.outline_source.contour.map((s) => ({ ...s, to: [s.to[0] + 100, s.to[1] + 50], ...(s.center ? { center: [s.center[0] + 100, s.center[1] + 50] } : {}) })),
      holes: headboard.outline_source.holes.map((h) => ({ ...h, cx: h.cx + 100, cy: h.cy + 50 })) }
    const { outline, source } = resolveSource(shifted)
    expect(outline).toEqual(resolve(headboard))
    expect(source.holes[0].cx).toBe(150)
    expect(source.corner_treatments).toEqual(headboard.outline_source.corner_treatments)
  })

  it('tessellates arcs within the chord tolerance', () => {
    const { contour } = parseOutline(resolve(headboard))
    const pts = tessellateLoop(contour, { chordTol: 0.2 })
    expect(Math.abs(shoelace(pts) - measure(resolve(headboard)).outer_area_mm2)).toBeLessThan(150)
    expect(pts.length).toBeGreaterThan(60)
  })

  it('builds a source from a plain outline', () => {
    const outline = resolve(headboard)
    const source = sourceFromOutline(outline)
    expect(resolveSource(source).outline).toEqual(outline)
  })
})
