import { describe, expect, it } from 'vitest'
import {
  acceptActualSize, addHole, arcFromSagitta, contourTarget, cornerOf, evaluate, holeCenter, holeTarget, insertVertex, loopVertices,
  moveHole, moveVertex, normalizeArcs, rectangleSource, removeHole, removeVertex, sagittaOf, setAllCorners, setCorner, setRadius,
  setSagitta, setSegmentKind, setSegmentLength, sizeReport, stretch,
} from './editorOps'
import { measure, resolveSource } from './outline'

const C = contourTarget()

function headboard() {
  return {
    ...rectangleSource(1200, 650),
    contour: [
      { type: 'line', to: [1200, 0] },
      { type: 'line', to: [1200, 650] },
      { type: 'arc', to: [0, 650], center: [600, 2090], clockwise: true },
      { type: 'line', to: [0, 0] },
    ],
    corner_treatments: [0, 1, 2, 3].map((vertex) => ({ vertex, type: 'round', size: 40 })),
    holes: [
      { type: 'slot', cx: 150, cy: 500, length: 120, width: 30 },
      { type: 'slot', cx: 1050, cy: 500, length: 120, width: 30 },
    ],
  }
}

describe('rectangle', () => {
  it('starts with its typed size', () => {
    const s = rectangleSource(1000, 600)
    expect(loopVertices(s.contour)).toEqual([[0, 0], [1000, 0], [1000, 600], [0, 600]])
    expect(s.nominal).toEqual({ width: 1000, height: 600 })
    expect(sizeReport(s).warnings).toEqual([])
    expect(evaluate(s).measure.area_mm2).toBe(600000)
  })
})

describe('arcs', () => {
  it('reads the sagitta of the concave top as a dip of 120 mm', () => {
    expect(sagittaOf(headboard().contour, 2)).toBeCloseTo(120, 6)
  })

  it('builds an arc from a sagitta that bulges to the left of the chord', () => {
    const arc = arcFromSagitta([1200, 650], [0, 650], 120)
    expect(arc).toEqual({ type: 'arc', to: [0, 650], center: [600, 2090], clockwise: true })
    expect(arcFromSagitta([0, 0], [100, 0], 0)).toEqual({ type: 'line', to: [100, 0] })
  })

  it('turns a line into an arc by its midpoint and back', () => {
    const s = setSagitta(rectangleSource(1000, 600), C, 2, -100)
    expect(s.contour[2].type).toBe('arc')
    expect(evaluate(s).measure.bbox.height).toBe(700)
    expect(setSagitta(s, C, 2, 0).contour[2]).toEqual({ type: 'line', to: [0, 600] })
  })

  it('makes a new arc bulge outward', () => {
    const s = setSegmentKind(rectangleSource(1000, 600), C, 2, 'arc')
    expect(evaluate(s).measure.bbox.height).toBeCloseTo(700, 6)
    expect(setSegmentKind(s, C, 2, 'line').contour[2].type).toBe('line')
  })

  it('sets a typed radius keeping the side it bulges to', () => {
    const s = setRadius(headboard(), C, 2, 1000)
    expect(sagittaOf(s.contour, 2)).toBeCloseTo(1000 - Math.sqrt(1000 * 1000 - 600 * 600), 6)
    expect(setRadius(headboard(), C, 2, 500)).toBeNull()
  })

  it('keeps an arc bulge when its end moves', () => {
    const s = moveVertex(headboard(), C, 3, [-100, 650])
    expect(sagittaOf(s.contour, 2)).toBeCloseTo(120, 1)
    expect(s.contour[2].to).toEqual([-100, 650])
  })

  it('accepts arcs typed with a radius', () => {
    const s = normalizeArcs({ contour: [{ type: 'line', to: [200, 0] }, { type: 'arc', to: [0, 0], radius: 100, clockwise: false }] })
    expect(s.contour[1]).toEqual({ type: 'arc', to: [0, 0], center: [100, 0], clockwise: false })
  })
})

describe('vertices', () => {
  it('moves a vertex and changes a typed segment length', () => {
    const s = setSegmentLength(rectangleSource(1000, 600), C, 0, 1200)
    expect(loopVertices(s.contour)[1]).toEqual([1200, 0])
    expect(setSegmentLength(headboard(), C, 2, 100)).toBeNull()
  })

  it('inserts a vertex in the middle of a line or an arc', () => {
    const s = insertVertex(rectangleSource(1000, 600), C, 0)
    expect(loopVertices(s.contour)).toHaveLength(5)
    expect(loopVertices(s.contour)[1]).toEqual([500, 0])
    const a = insertVertex(headboard(), C, 2)
    expect(a.contour[2]).toEqual({ type: 'arc', to: [600, 530], center: [600, 2090], clockwise: true })
    expect(cornerOf(a, 4)).toEqual({ vertex: 4, type: 'round', size: 40 })
    expect(evaluate(a).ok).toBe(true)
  })

  it('removes a vertex and renumbers the corners, also across the start', () => {
    const base = setAllCorners(insertVertex(rectangleSource(1000, 600), C, 0), 'round', 10)
    const s = removeVertex(base, C, 2)
    expect(s.contour).toHaveLength(4)
    expect(s.corner_treatments.map((c) => c.vertex)).toEqual([0, 1, 2, 3])
    const w = removeVertex(base, C, 0)
    expect(loopVertices(w.contour)).toEqual([[0, 600], [500, 0], [1000, 0], [1000, 600]])
    expect(w.corner_treatments.map((c) => c.vertex)).toEqual([0, 1, 2, 3])
    expect(evaluate(w).ok).toBe(true)
    const triangle = removeVertex(rectangleSource(100, 100), C, 1)
    expect(triangle.contour).toHaveLength(3)
    expect(removeVertex(triangle, C, 0)).toBeNull()
  })
})

describe('corners', () => {
  it('rounds or chamfers one corner or all of them', () => {
    let s = setCorner(rectangleSource(1000, 600), 2, 'round', 50)
    expect(s.corner_treatments).toEqual([{ vertex: 2, type: 'round', size: 50 }])
    s = setCorner(s, 2, null)
    expect(s.corner_treatments).toEqual([])
    s = setAllCorners(s, 'chamfer', 30)
    expect(evaluate(s).measure.area_mm2).toBe(598200)
    expect(setAllCorners(s, null).corner_treatments).toEqual([])
  })
})

describe('holes', () => {
  it('adds, moves and removes holes of every type', () => {
    let s = rectangleSource(1000, 600)
    for (const type of ['rect', 'slot', 'circle', 'free']) s = addHole(s, type, [200 + s.holes.length * 200, 300])
    expect(s.holes.map((h) => h.type)).toEqual(['rect', 'slot', 'circle', 'free'])
    expect(evaluate(s).measure.hole_count).toBe(4)
    s = moveHole(s, 3, [850, 200])
    expect(holeCenter(s.holes[3])).toEqual([850, 200])
    s = moveHole(s, 0, [200, 100])
    expect([s.holes[0].cx, s.holes[0].cy]).toEqual([200, 100])
    s = removeHole(s, 1)
    expect(s.holes).toHaveLength(3)
  })

  it('edits the vertices of a free hole', () => {
    let s = addHole(rectangleSource(1000, 600), 'free', [500, 300])
    s = moveVertex(s, holeTarget(0), 1, [600, 250])
    expect(loopVertices(s.holes[0].contour)[1]).toEqual([600, 250])
    s = setSegmentKind(s, holeTarget(0), 1, 'arc')
    expect(s.holes[0].contour[1].type).toBe('arc')
    expect(evaluate(s).ok).toBe(true)
  })
})

describe('typed overall size', () => {
  it('stretches the headboard wider, keeping the arc dip, corners and hole spacing from the right edge', () => {
    const s = stretch(headboard(), 'width', 1400)
    expect(s.nominal).toEqual({ width: 1400, height: 650 })
    expect(sagittaOf(s.contour, 2)).toBeCloseTo(120, 1)
    expect(s.holes.map((h) => h.cx)).toEqual([150, 1250])
    const r = evaluate(s)
    expect(r.ok).toBe(true)
    expect(r.measure.bbox.width).toBe(1400)
  })

  it('stretches a rectangle taller', () => {
    const s = stretch(rectangleSource(1000, 600), 'height', 720)
    expect(evaluate(s).measure.bbox.height).toBe(720)
    expect(sizeReport(s).warnings).toEqual([])
  })
})

describe('size warnings', () => {
  it('warns that the rounded corners lower the headboard from the typed 650', () => {
    const r = sizeReport(headboard())
    expect(r.actual).toEqual({ width: 1200, height: 631.2 })
    expect(r.warnings).toEqual([{ axis: 'height', typed: 650, actual: 631.2, reasons: ['corners'] }])
  })

  it('warns when an arc bulges past the typed size', () => {
    const r = sizeReport(setSagitta(rectangleSource(1000, 600), C, 2, -100))
    expect(r.warnings).toEqual([{ axis: 'height', typed: 600, actual: 700, reasons: ['arcs'] }])
  })

  it('warns when a vertex was moved', () => {
    expect(sizeReport(moveVertex(rectangleSource(1000, 600), C, 1, [900, 0])).warnings).toEqual([])
    const r2 = sizeReport(moveVertex(moveVertex(rectangleSource(1000, 600), C, 1, [900, 0]), C, 2, [900, 600]))
    expect(r2.warnings).toEqual([{ axis: 'width', typed: 1000, actual: 900, reasons: ['edited'] }])
  })

  it('accepts the true size as the typed size', () => {
    expect(sizeReport(acceptActualSize(headboard())).warnings).toEqual([])
  })

  it('reports no size for an invalid outline', () => {
    const bad = moveVertex(rectangleSource(1000, 600), C, 1, [0, 600])
    expect(evaluate(bad).ok).toBe(false)
    expect(sizeReport(bad).actual).toBeNull()
  })
})

describe('normalizing on commit', () => {
  it('returns the shift so the view can follow the outline', () => {
    const s = moveVertex(rectangleSource(1000, 600), C, 0, [-50, -20])
    const r = evaluate(s)
    expect(r.shift).toEqual([50, 20])
    expect(loopVertices(r.source.contour)[0]).toEqual([0, 0])
    expect(r.source.nominal).toEqual({ width: 1000, height: 600 })
  })

  it('matches the backend resolution of the headboard', () => {
    expect(measure(resolveSource(headboard()).outline).bbox.height).toBe(631.2)
  })
})
