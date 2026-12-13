import { describe, it, expect } from 'vitest'
import {
  cabinetSurfaces, pickSurface, attachToSurface, resolvePlacement, snapFloor, snapWall,
  newPlacedModel, rotateBy, fitTransform, placedFootprint, visiblePlaced, placeAt,
} from './placement'
import { PLANNER_SCALE } from '../kitchen_planner/wallGeometry'
import { cabinetHeights } from '../kitchen_planner/elevations'
import { shelfCountFor } from '../kitchen_planner/formulaEngine'

const base = (over = {}) => ({ id: 'b1', category: 'base', subtype: 'Door', x: 1000, y: 0, width: 600, depth: 560, height: 720, rotation: 0, ...over })
const wallPx = (x1, y1, x2, y2) => ({ x1: x1 * PLANNER_SCALE, y1: y1 * PLANNER_SCALE, x2: x2 * PLANNER_SCALE, y2: y2 * PLANNER_SCALE })

const vaseModel = { id: 7, name: 'Vase', category: 'decor', kind: 'vase', mount_type: 'surface', width_mm: 150, height_mm: 300, depth_mm: 150, file: '/media/models3d/vase.glb', unit_price: '45.00', in_proposal: false }
const stoolModel = { id: 8, name: 'Stool', category: 'chair', kind: 'stool', mount_type: 'floor', width_mm: 400, height_mm: 750, depth_mm: 400, file: '/m/stool.glb', unit_price: '120.00', in_proposal: true }
const hoodModel = { id: 9, name: 'Hood', category: 'appliance', kind: 'hood', mount_type: 'wall', width_mm: 600, height_mm: 500, depth_mm: 450, file: '/m/hood.glb', unit_price: '300.00', mount_height_mm: 1600 }

describe('acceptance (b): a vase on a countertop', () => {
  it('sits exactly on the countertop surface', () => {
    const cab = base()
    const vase = newPlacedModel(vaseModel, { x: 1300, y: 280 }, { cabinets: [cab], countertopThickness: 30 })
    expect(vase.attach).toMatchObject({ cabinetId: 'b1', surface: 'countertop' })
    expect(vase.z).toBe(cabinetHeights(cab).top + 30)
    expect(vase.x).toBeCloseTo(1300)
    expect(vase.y).toBeCloseTo(280)
    expect(vase.inProposal).toBe(false)
  })

  it('moves and turns with its cabinet', () => {
    const cab = base()
    const vase = newPlacedModel(vaseModel, { x: 1400, y: 300 }, { cabinets: [cab] })
    const moved = resolvePlacement(vase, [{ ...cab, x: 2000, y: 500 }])
    expect(moved.x).toBeCloseTo(2400)
    expect(moved.y).toBeCloseTo(800)
    expect(moved.z).toBe(vase.z)
    const turned = resolvePlacement(vase, [{ ...cab, rotation: 90 }])
    expect(turned.rotation).toBe(90)
    expect(turned.x).toBeCloseTo(1300 - 20)
    expect(turned.y).toBeCloseTo(280 + 100)
    const taller = resolvePlacement(vase, [{ ...cab, height: 800 }])
    expect(taller.z).toBe(vase.z + 80)
  })

  it('keeps its last spot when the cabinet is deleted', () => {
    const cab = base()
    const vase = newPlacedModel(vaseModel, { x: 1300, y: 280 }, { cabinets: [cab] })
    expect(resolvePlacement(vase, [])).toEqual(vase)
  })
})

describe('surfaces', () => {
  it('a base cabinet offers its countertop with the overhang', () => {
    const [s] = cabinetSurfaces(base({ ctOverhang: { front: 60 } }), 40)
    expect(s.surface).toBe('countertop')
    expect(s.y1).toBe(280 + 60)
    expect(s.x0).toBe(-300 - 20)
  })

  it('an open shelf offers its top and each shelf', () => {
    const cab = { id: 's1', category: 'wall', subtype: 'Open Shelf', x: 0, y: 0, width: 800, depth: 300, height: 720, elevation: 1400, shelfCount: 2 }
    const ss = cabinetSurfaces(cab)
    const n = shelfCountFor(cab)
    expect(ss.map((s) => s.surface)).toEqual(['top', ...Array.from({ length: n }, (_, i) => `shelf:${i + 1}`), 'bottom'])
    expect(n).toBeGreaterThan(0)
    expect(ss[0].z).toBe(2120)
    const p = { x: 400, y: 150 }
    expect(pickSurface([cab], p).surface).toBe('top')
    const shelf1 = ss.find((s) => s.surface === 'shelf:1')
    expect(pickSurface([cab], p, { heightMm: shelf1.z + 5 }).surface).toBe('shelf:1')
    expect(pickSurface([cab], p, { heightMm: 1450 }).surface).toBe('bottom')
  })

  it('a decor item clamps inside the shelf and stays clear of the sides', () => {
    const cab = { id: 's1', category: 'wall', subtype: 'Open Shelf', x: 0, y: 0, width: 800, depth: 300, height: 720, elevation: 1400, shelfCount: 1 }
    const vase = attachToSurface({ snapshot: { width_mm: 150, depth_mm: 150 }, rotation: 0 }, [cab], { x: 770, y: 150 }, { heightMm: 1780 })
    expect(vase.attach.surface).toBe('shelf:1')
    expect(vase.x).toBeCloseTo(800 - 18 - 75)
  })

  it('outside every cabinet the item drops to the floor', () => {
    const vase = newPlacedModel(vaseModel, { x: 5000, y: 5000 }, { cabinets: [base()] })
    expect(vase.attach).toBeNull()
    expect(vase.z).toBe(0)
  })
})

describe('floor and wall snapping', () => {
  const walls = [wallPx(0, 0, 4000, 0)]

  it('a stool near a wall turns its back to the wall and touches it', () => {
    const s = newPlacedModel(stoolModel, { x: 2000, y: 300 }, { walls })
    expect(s.snapped).toBe('wall')
    expect(s.y).toBeCloseTo(200)
    expect(s.rotation).toBe(0)
  })

  it('a stool near a countertop edge faces the counter', () => {
    const cab = base({ x: 1000, y: 2000 })
    const s = snapFloor({ snapshot: { depth_mm: 400 } }, { x: 1300, y: 2000 + 560 + 40 + 250 }, { cabinets: [cab] })
    expect(s.snapped).toBe('countertop')
    expect(s.y).toBeCloseTo(2000 + 600 + 200)
    expect(s.rotation).toBe(180)
  })

  it('far from walls and counters it stays where dropped', () => {
    const s = newPlacedModel(stoolModel, { x: 2000, y: 2000 }, { walls })
    expect(s.snapped).toBeNull()
    expect([s.x, s.y]).toEqual([2000, 2000])
  })

  it('a wall item snaps to the wall at its set height', () => {
    const h = newPlacedModel(hoodModel, { x: 1500, y: 400 }, { walls: [wallPx(0, 0, 0, 4000), ...walls] })
    expect(h.snapped).toBe('wall')
    expect(h.z).toBe(1600)
    expect(h.y).toBeCloseTo(225)
    const def = snapWall({ snapshot: { depth_mm: 100 } }, { x: 100, y: 2000 }, { walls: [wallPx(0, 0, 0, 4000)] })
    expect(def.z).toBe(1500)
    expect(def.x).toBeCloseTo(50)
    expect(def.rotation).toBe(270)
  })

  it('placeAt routes by mount type', () => {
    const cab = base()
    const it0 = { snapshot: { mount_type: 'surface', width_mm: 100, depth_mm: 100 }, rotation: 0 }
    expect(placeAt(it0, { x: 1300, y: 200 }, { cabinets: [cab] }).attach.surface).toBe('countertop')
  })
})

describe('transforms', () => {
  it('rotating an attached item keeps it relative to its cabinet', () => {
    const cab = base({ rotation: 90 })
    const vase = newPlacedModel(vaseModel, { x: 1300, y: 280 }, { cabinets: [cab] })
    const r = rotateBy(vase, 45, [cab])
    expect(r.rotation).toBe(45)
    expect(r.attach.rotation).toBe(315)
    expect(resolvePlacement(r, [cab]).rotation).toBe(45)
  })

  it('fits each axis to the real size and stands the model on the floor', () => {
    const t = fitTransform({ min: [-0.3, 0.1, -0.2], max: [0.3, 0.95, 0.4] }, { w: 600, h: 1700, d: 1200 })
    expect(t.scale[0]).toBeCloseTo(1)
    expect(t.scale[1]).toBeCloseTo(2)
    expect(t.scale[2]).toBeCloseTo(2)
    expect(t.position[1]).toBeCloseTo(-0.2)
    expect(t.position[2]).toBeCloseTo(-0.2)
  })

  it('footprint follows rotation', () => {
    const fp = placedFootprint({ x: 0, y: 0, rotation: 90, snapshot: { width_mm: 200, depth_mm: 100 } })
    expect(fp[0][0]).toBeCloseTo(50)
    expect(fp[0][1]).toBeCloseTo(-100)
  })

  it('low quality hides decor and share hides items marked hidden', () => {
    const items = [{ id: 1, snapshot: { category: 'decor' } }, { id: 2, snapshot: { category: 'appliance' }, hiddenInShare: true }]
    expect(visiblePlaced(items, { quality: 'low' }).map((i) => i.id)).toEqual([2])
    expect(visiblePlaced(items, { share: true }).map((i) => i.id)).toEqual([1])
  })
})
