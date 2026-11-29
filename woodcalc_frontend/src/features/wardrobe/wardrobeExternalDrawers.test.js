import { describe, it, expect } from 'vitest'
import { DEFAULT_WARDROBE_STANDARD as STD } from './wardrobeStandard'
import { computeWardrobe, matchZoneFronts, resolveZones, defaultDesign } from './wardrobeEngine'
import { defaultCloset, computeDesign } from './closetEngine'
import { wardrobeUnitDesign } from './unitOps'
import { getHingeCount } from '../kitchen_planner/formulaEngine'

const T = STD.carcassT
const U1_ZONES = [{ type: 'shelves', h: 700, n: 1 }, { type: 'shelves', auto: true, n: 3 }, { type: 'drawers', n: 3, h: 600 }]
const U1_FRONTS = [
  { h: null, items: [{ type: 'door', hinge: 'right' }] },
  { h: 946, items: [{ type: 'open' }] },
  { h: 627, items: [{ type: 'open' }] },
]

function u1(extra = {}, section = {}) {
  const d = { ...wardrobeUnitDesign(STD, 530, 2400, 450), doorType: 'hinged', drawerStyle: 'external', ...extra }
  return { ...d, sections: [{ preset: null, w: null, doors: null, zones: U1_ZONES, fronts: U1_FRONTS, ...section }] }
}
const codes = (r) => r.warnings.map((w) => w.code)
const errors = (r) => r.warnings.filter((w) => w.level === 'error')
const qtyOf = (r, name) => r.parts.filter((p) => p.name === name).reduce((a, p) => a + p.qty, 0)

describe('U1 master bedroom: drawers, open shelves, door on top', () => {
  const design = u1()
  const res = computeWardrobe(design, STD)

  it('has no errors', () => {
    expect(errors(res)).toEqual([])
  })

  it('cuts 3 full-width drawer fronts and no spacers', () => {
    const fronts = res.parts.filter((p) => p.name === 'Drawer front')
    expect(fronts).toHaveLength(1)
    expect(fronts[0].qty).toBe(3)
    expect(fronts[0].L).toBe(530 - STD.doorGap)
    expect(fronts[0].W).toBe((600 + T + T / 2) / 3 - STD.drawerFrontGap)
    expect(qtyOf(res, 'Drawer spacer')).toBe(0)
  })

  it('has one door with its hinges, 3 runner pairs and 3 drawer handles', () => {
    const doors = res.parts.filter((p) => p.name === 'Door')
    expect(doors.reduce((a, p) => a + p.qty, 0)).toBe(1)
    expect(res.summary.doorCount).toBe(1)
    expect(res.hardware.hinge).toBe(getHingeCount(doors[0].L))
    expect(res.hardware.handle).toBe(1)
    expect(res.hardware.runnerPair).toBe(3)
    expect(res.hardware.drawerHandle).toBe(3)
  })

  it('draws the drawer fronts on the face of the unit', () => {
    const g = res.geometry.filter((b) => b.kind === 'drawerFront')
    expect(g).toHaveLength(3)
    g.forEach((b) => expect(b.z).toBe(450))
    expect(res.geometry.filter((b) => b.kind === 'spacer')).toHaveLength(0)
  })

  it('behaves the same inside a closet', () => {
    const closet = { ...defaultCloset(STD), units: [{ id: 'u1', kind: 'wardrobe', label: 'U1', wallIndex: null, x: 0, y: 0, rotation: 0, design }] }
    const r = computeDesign({ ...defaultDesign(STD), mode: 'closet', closet }, STD)
    expect(errors(r).filter((w) => w.run === 'U1')).toEqual([])
    expect(r.parts.find((p) => p.name === 'Drawer front').sections).toEqual(['U1·S1'])
  })
})

describe('doors must not cover external drawers', () => {
  it('flags hinged doors on Auto layout in front of external drawers', () => {
    const r = computeWardrobe(u1({}, { fronts: null }), STD)
    expect(r.warnings).toContainEqual({ code: 'externalDrawersBehindDoor', level: 'error', params: { section: 'S1' } })
  })

  it('flags a Door row over the drawers on Custom layout', () => {
    const fronts = [U1_FRONTS[0], U1_FRONTS[1], { h: 627, items: [{ type: 'door', hinge: 'left' }] }]
    const r = computeWardrobe(u1({}, { fronts }), STD)
    expect(r.warnings).toContainEqual({ code: 'frontCoversDrawers', level: 'error', params: { section: 'S1', row: 3 } })
    expect(codes(r)).not.toContain('externalDrawersBehindDoor')
  })

  it('flags a Fixed front that reaches into the drawers', () => {
    const fronts = [U1_FRONTS[0], { h: 846, items: [{ type: 'open' }] }, { h: 727, items: [{ type: 'fixed' }] }]
    expect(codes(computeWardrobe(u1({}, { fronts }), STD))).toContain('frontCoversDrawers')
  })

  it('does not flag a door that stops at the shelf above the drawers', () => {
    const fronts = [{ h: null, items: [{ type: 'door', hinge: 'left' }] }, { h: 627, items: [{ type: 'open' }] }]
    expect(codes(computeWardrobe(u1({}, { fronts }), STD))).not.toContain('frontCoversDrawers')
  })

  it('needs no check without doors or with internal drawers', () => {
    expect(errors(computeWardrobe(u1({ doorType: 'none' }, { fronts: null }), STD))).toEqual([])
    const internal = computeWardrobe(u1({ drawerStyle: 'internal' }, { fronts: null }), STD)
    expect(codes(internal)).not.toContain('externalDrawersBehindDoor')
  })
})

describe('match zones', () => {
  it('sets the drawer row to Open on an external design', () => {
    const { zones } = resolveZones(U1_ZONES, 2264, STD)
    const rows = matchZoneFronts(zones, 2300, T, 'right', true)
    expect(rows.map((r) => r.items)).toEqual([[{ type: 'door', hinge: 'right' }], [{ type: 'door', hinge: 'right' }], [{ type: 'open' }]])
    expect(rows.map((r) => r.h)).toEqual([null, 946, 627])
    expect(matchZoneFronts(zones, 2300, T, 'left', false)[2].items).toEqual([{ type: 'door', hinge: 'left' }])
  })
})

describe('external drawers with sliding doors', () => {
  it('builds internal drawers and warns', () => {
    const sliding = computeWardrobe(u1({ doorType: 'sliding' }, { fronts: null }), STD)
    const internal = computeWardrobe(u1({ doorType: 'sliding', drawerStyle: 'internal' }, { fronts: null }), STD)
    expect(sliding.warnings).toContainEqual({ code: 'externalDrawersSliding', level: 'warn', params: {} })
    expect(JSON.stringify(sliding.parts)).toBe(JSON.stringify(internal.parts))
    expect(sliding.hardware).toEqual(internal.hardware)
    expect(qtyOf(sliding, 'Drawer spacer')).toBe(2)
    expect(sliding.warnings.filter((w) => w.code !== 'externalDrawersSliding')).toEqual(internal.warnings)
  })
})
