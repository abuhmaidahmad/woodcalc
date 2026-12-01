import { describe, it, expect } from 'vitest'
import { elevationGroups, wallForCabinet, cabinetFronts, cabinetHeights, widthChain, heightLevels } from './elevations'
import { calculateCabinet, cabinetConfig } from './formulaEngine'
import { PLANNER_SCALE } from './wallGeometry'

const px = (mm) => mm * PLANNER_SCALE
// Top wall along y=0 (room below it), left wall along x=0 (room to its right).
const walls = [
  { id: 'top', x1: px(0), y1: px(0), x2: px(3000), y2: px(0), thickness: 120 },
  { id: 'left', x1: px(0), y1: px(0), x2: px(0), y2: px(3000), thickness: 120 },
]
const base = (id, x, extra = {}) => ({ id, category: 'base', subtype: 'Standard', x, y: 0, width: 600, depth: 560, height: 720, baseHeight: 720, doorStyle: 'Handle', ...extra })
// Against the left wall: rotated 270 so it faces +x; centre at (280, cy).
const leftBase = (id, cy, extra = {}) => ({ ...base(id, 280 - 300, extra), y: cy - 280, rotation: 270 })

describe('elevationGroups', () => {
  it('puts each cabinet on the wall behind it', () => {
    expect(wallForCabinet(base('a', 100), walls)).toBe(0)
    expect(wallForCabinet(leftBase('b', 1500), walls)).toBe(1)
    expect(wallForCabinet({ ...base('c', 1000), y: 1500 }, walls)).toBe(-1)
  })

  it('measures positions along the wall as seen facing it', () => {
    const groups = elevationGroups({ cabinets: [base('a', 100), base('b', 700), leftBase('c', 1500)], walls })
    const top = groups.find(g => g.key === 'wall-0')
    expect(top.items.map(it => [it.id, it.x])).toEqual([['a', 100], ['b', 700]])
    expect(top.length).toBe(3000)
    // Facing the left wall, its far end (y = 3000) is on the viewer's left.
    const left = groups.find(g => g.key === 'wall-1')
    expect(left.items.map(it => [it.id, it.x])).toEqual([['c', 1200]])
  })

  it('makes an island group for free-standing cabinets', () => {
    const groups = elevationGroups({ cabinets: [{ ...base('i1', 1000), y: 1500 }, { ...base('i2', 1600), y: 1500 }], walls })
    const island = groups.find(g => g.kind === 'island')
    expect(island.items.map(it => [it.id, it.x])).toEqual([['i1', 0], ['i2', 600]])
    expect(island.length).toBe(1200)
  })

  it('places windows on their wall with sill and head heights', () => {
    const elements = [{ id: 'w1', type: 'window', embeddedInWall: true, wallIndex: 0, x: 2000, y: 0, w: 900, h: 1000, elevation: 1000 }]
    const [top] = elevationGroups({ cabinets: [base('a', 100)], walls, elements })
    expect(top.openings).toEqual([{ id: 'w1', type: 'window', x: 1550, w: 900, bottom: 1000, top: 2000 }])
  })
})

describe('cabinet fronts and heights', () => {
  it('base units sit on legs; wall units at their elevation', () => {
    expect(cabinetHeights(base('a', 0))).toEqual({ bottom: 150, top: 870, leg: 150 })
    expect(cabinetHeights({ ...base('w', 0), category: 'wall', height: 720, elevation: 1450 })).toEqual({ bottom: 1450, top: 2170, leg: 0 })
  })

  it('door sizes match the cut list', () => {
    const cases = [base('a', 0, { width: 800 }), base('g', 0, { doorStyle: 'Gola' }), { ...base('t', 0), category: 'tall', height: 2220, doorCount: 2 }]
    cases.forEach(cab => {
      const drawn = cabinetFronts(cab).items.filter(i => i.kind === 'door').map(d => [d.w, d.h]).sort()
      const cut = calculateCabinet(cabinetConfig(cab)).doors.map(d => [d.width, d.height]).sort()
      expect(drawn).toEqual(cut)
    })
  })

  it('draws blind corners with the hidden section, fascia and door', () => {
    const kinds = cabinetFronts(base('b', 0, { subtype: 'Blind', width: 1100, category: 'corner' })).items.map(i => i.kind)
    expect(kinds).toEqual(['blind', 'fixed', 'door'])
  })
})

describe('dimension chains', () => {
  it('chains widths and keeps gaps as their own segment', () => {
    const chain = widthChain([{ x: 0, w: 600 }, { x: 600, w: 400 }, { x: 1100, w: 600 }])
    expect(chain.segments.map(s => [s.x0, s.x1, !!s.gap])).toEqual([[0, 600, false], [600, 1000, false], [1000, 1100, true], [1100, 1700, false]])
    expect(chain.overall).toEqual({ x0: 0, x1: 1700 })
  })

  it('locates the run from the wall corners when given the wall bounds', () => {
    const chain = widthChain([{ x: 500, w: 600 }], { from: 0, to: 3000 })
    expect(chain.segments.map(s => [s.x0, s.x1])).toEqual([[0, 500], [500, 1100], [1100, 3000]])
  })

  it('lists floor, toe kick, worktop, wall unit and ceiling levels', () => {
    const [top] = elevationGroups({ cabinets: [base('a', 0), { ...base('w', 0), category: 'wall', elevation: 1450 }], walls, room: { ceilingHeight: 2700 } })
    expect(heightLevels(top, 30)).toEqual([0, 150, 900, 1450, 2170, 2700])
  })
})
