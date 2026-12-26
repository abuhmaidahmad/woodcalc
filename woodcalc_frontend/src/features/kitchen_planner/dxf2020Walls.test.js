import { describe, it, expect } from 'vitest'
import { analyze } from './dxf2020Analyze'

const box = (layer, minX, maxX, minY, maxY, minZ, maxZ, outline = null) =>
  ({ layer, bbox: { minX, maxX, minY, maxY, minZ, maxZ }, outline })
const wall = (pts) => {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
  return box('2D-WALL - CONSTRUCTION LINES', Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), 0, 0, [...pts.map(p => [...p, 0]), [...pts[0], 0]])
}
const run = (blocks) => analyze(
  Object.fromEntries(Object.entries(blocks).map(([k, meshes]) => [k, { meshes }])),
  Object.keys(blocks).map(blockRef => ({ blockRef, x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, rot: 0 })))

const room = {
  'WALL-1': [
    box('3D-WALL - CONSTRUCTION LINES', 0, 4100, 4000, 4100, 0, 3000),
    wall([[0, 4000], [2000, 4000], [2000, 4100], [0, 4100]]),
    wall([[2000, 4000], [4000, 4000], [4100, 4100], [2000, 4100]]),
    wall([[4000, 4000], [4000, 0], [4100, -100], [4100, 4100]]),
    wall([[4000, 0], [2000, 0], [1900, -100], [4100, -100]]),
    wall([[2000, 0], [2000, 140], [1900, 40], [1900, -100]]),
    wall([[2000, 140], [0, 140], [0, 40], [1900, 40]]),
  ],
}

describe('2020 DXF walls', () => {
  it('keeps the room faces, joins straight pieces and keeps a step', () => {
    const { wallSegments, ceilingHeight } = run(room)
    expect(wallSegments.map(s => [s.from.slice(0, 2), s.to.slice(0, 2)])).toEqual([
      [[0, 4000], [4000, 4000]], [[4000, 4000], [4000, 0]], [[4000, 0], [2000, 0]],
      [[2000, 0], [2000, 140]], [[2000, 140], [0, 140]],
    ])
    expect(wallSegments.every(s => s.thickness === 100)).toBe(true)
    expect(wallSegments[0].out[1]).toBeCloseTo(1)
    expect(wallSegments[1].out[0]).toBeCloseTo(1)
    expect(ceilingHeight).toBe(3000)
  })

  it('reads a window sill from its solid parts, not its plan symbol', () => {
    const { openings } = run({ ...room, 'WIN-A-2': [
      box('3D-OPENINGS - OBSTACLES', 500, 1500, 4000, 4100, 900, 2100),
      box('3D-OPENINGS - OBSTACLES', 500, 1500, 4000, 4100, 0, 0),
    ] })
    expect(openings[0]).toMatchObject({ openingType: 'window', sill: 900, H: 1200 })
  })
})
