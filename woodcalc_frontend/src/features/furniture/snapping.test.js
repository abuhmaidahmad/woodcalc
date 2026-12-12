import { describe, expect, it } from 'vitest'
import { addHole, contourTarget, rectangleSource, setSagitta } from './editorOps'
import { parallelPartEdges, snapPoint, snapTargets } from './snapping'

describe('snap targets', () => {
  const source = addHole(setSagitta(rectangleSource(1000, 600), contourTarget(), 2, -100), 'circle', [500, 300])

  it('lists vertices, midpoints, arc and hole centers', () => {
    const t = snapTargets(source)
    const kinds = (k) => t.filter((x) => x.kind === k).map((x) => x.point.map((v) => Math.round(v)))
    expect(kinds('vertex')).toEqual([[0, 0], [1000, 0], [1000, 600], [0, 600]])
    expect(kinds('midpoint')).toContainEqual([500, 700])
    expect(kinds('center')).toContainEqual([500, 300])
    expect(kinds('center')).toHaveLength(2)
  })

  it('leaves out the vertex being dragged and its segments', () => {
    const t = snapTargets(source, { exclude: { target: contourTarget(), vertex: 1 } })
    expect(t.filter((x) => x.kind === 'vertex')).toHaveLength(3)
    expect(t.filter((x) => x.kind === 'midpoint')).toHaveLength(2)
  })

  it('finds intersections between segments that are not shared vertices', () => {
    const cross = { contour: [{ type: 'line', to: [100, 0] }, { type: 'line', to: [100, 100] }, { type: 'line', to: [0, 100] }, { type: 'line', to: [0, 0] }],
      holes: [{ type: 'free', contour: [{ type: 'line', to: [50, -10] }, { type: 'line', to: [60, 10] }, { type: 'line', to: [40, 10] }] }] }
    const t = snapTargets(cross).filter((x) => x.kind === 'intersection')
    expect(t.length).toBe(2)
  })
})

describe('snap point', () => {
  const targets = [{ point: [100, 100], kind: 'midpoint' }, { point: [103, 100], kind: 'vertex' }]

  it('prefers a vertex over a closer midpoint within the radius', () => {
    expect(snapPoint([100, 100], targets, { radius: 5 })).toEqual({ point: [103, 100], kind: 'vertex' })
  })

  it('falls back to the grid, then to the free point', () => {
    expect(snapPoint([201, 298], targets, { radius: 5, grid: 10 })).toEqual({ point: [200, 300], kind: 'grid' })
    expect(snapPoint([205, 295], targets, { radius: 3, grid: 10 })).toEqual({ point: [205, 295], kind: null })
    expect(snapPoint([100, 100], targets, { radius: 5, enabled: false })).toEqual({ point: [100, 100], kind: null })
  })
})

describe('other parts', () => {
  const outline = { contour: [{ type: 'line', to: [500, 0] }, { type: 'line', to: [500, 300] }, { type: 'line', to: [0, 300] }, { type: 'line', to: [0, 0] }], holes: [] }
  const me = { id: 1, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, outline }

  it('projects the edges of a parallel part into this part', () => {
    const other = { id: 2, position: { x: 100, y: 50, z: 400 }, rotation: { x: 0, y: 0, z: 0 }, outline }
    const pts = parallelPartEdges(me, [me, other])
    expect(pts).toContainEqual([100, 50])
    expect(pts).toContainEqual([350, 50])
  })

  it('works in a rotated frame and skips parts that are not parallel', () => {
    const turned = { ...me, rotation: { x: 0, y: 90, z: 0 } }
    const other = { id: 2, position: { x: 0, y: 50, z: -100 }, rotation: { x: 0, y: 90, z: 0 }, outline }
    const pts = parallelPartEdges(turned, [other])
    expect(pts[0][0]).toBeCloseTo(100, 6)
    expect(pts[0][1]).toBeCloseTo(50, 6)
    expect(parallelPartEdges(me, [{ ...other, rotation: { x: 0, y: 45, z: 0 } }])).toEqual([])
  })
})
