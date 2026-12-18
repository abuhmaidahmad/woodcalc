import { describe, expect, it } from 'vitest'
import {
  cabinetBase, ceilingZ, chairSet, dropForClearance, fittableCabinets, itemSize, newPlacedModel, pendantRow, placeAt,
  placedFootprint, resolvePlacement, resolvePlacements, rowMembers, snapFloor, surfaceBelow, visiblePlaced,
} from './placement'
import { applianceSlots, fitWarnings } from './fitting'

const model = (over = {}) => ({ id: 1, name: 'M', category: 'appliance', kind: 'oven', mount_type: 'floor', width_mm: 595, height_mm: 595, depth_mm: 560, unit_price: 300, file: '/m.glb', ...over })
const tower = { id: 'c-ot', x: 1000, y: 0, width: 600, depth: 560, height: 2200, rotation: 0, category: 'tall', subtype: 'Oven Tower', baseHeight: 800 }
const fridge = { id: 'c-fr', x: 2000, y: 0, width: 700, depth: 600, height: 2200, rotation: 90, category: 'tall', subtype: 'Fridge' }
const hobBase = { id: 'c-hob', x: 0, y: 0, width: 800, depth: 560, height: 720, rotation: 0, category: 'base', subtype: 'Drawers', hob: true }
const niche = { id: 'c-ni', x: 3000, y: 0, width: 600, depth: 560, height: 2200, rotation: 0, category: 'tall', subtype: 'Appliance Niche', baseHeight: 800 }
const island = { id: 'c-is', x: 1000, y: 2000, width: 1800, depth: 900, height: 720, rotation: 0, category: 'base', subtype: 'Drawers' }
const near = (a, b, eps = 0.01) => expect(Math.abs(a - b)).toBeLessThan(eps)

describe('appliance fit', () => {
  it('fits an oven into an oven tower at its opening and keeps the cabinet as it is', () => {
    const before = JSON.stringify(tower)
    const item = newPlacedModel(model(), { x: 1300, y: 280 }, { cabinets: [tower] })
    expect(item.attach).toEqual({ cabinetId: 'c-ot', slot: 'oven' })
    expect(item.fitted).toMatchObject({ slot: 'oven', w: 594, h: 595, d: 560, warnings: [] })
    near(item.x, 1300); near(item.y, 280)
    expect(item.z).toBe(cabinetBase(tower) + 800)
    expect(JSON.stringify(tower)).toBe(before)
  })

  it('follows its cabinet when the cabinet moves or turns', () => {
    const item = newPlacedModel(model(), { x: 1300, y: 280 }, { cabinets: [tower] })
    const moved = resolvePlacement(item, [{ ...tower, x: 1500, rotation: 90 }])
    near(moved.x, 1800); near(moved.y, 280)
    expect(moved.rotation).toBe(90)
  })

  it('scales a fridge to the niche of a turned fridge unit and warns when the model is far off', () => {
    const item = newPlacedModel(model({ kind: 'fridge', width_mm: 900, height_mm: 1800, depth_mm: 700 }), { x: 2350, y: 300 }, { cabinets: [fridge] })
    expect(item.fitted).toMatchObject({ slot: 'fridge', w: 700, h: 2200, d: 600 })
    expect(item.fitted.warnings.map((w) => w.dim)).toEqual(['w', 'h'])
    expect(itemSize(item)).toEqual({ w: 700, h: 2200, d: 600 })
  })

  it('sits a hob in the countertop and keeps the hob model height', () => {
    const item = newPlacedModel(model({ kind: 'hob', height_mm: 50, width_mm: 780, depth_mm: 510 }), { x: 400, y: 280 }, { cabinets: [hobBase], countertopThickness: 40 })
    expect(item.fitted).toMatchObject({ slot: 'hob', w: 760, h: 50, d: 510 })
    expect(item.z).toBe(cabinetBase(hobBase) + 720 + 40)
    near(item.x, 400); near(item.y, 280)
  })

  it('stands a small appliance in a niche at its own size and flags one that does not fit', () => {
    const item = newPlacedModel(model({ category: 'small_appliance', kind: 'coffee_machine', width_mm: 300, height_mm: 400, depth_mm: 400 }), { x: 3300, y: 280 }, { cabinets: [niche] })
    expect(item.fitted).toMatchObject({ slot: 'niche', w: 300, h: 400, d: 400, warnings: [] })
    const big = applianceSlots(niche).find((s) => s.slot === 'niche')
    expect(fitWarnings(big, { snapshot: { width_mm: 700, height_mm: 400, depth_mm: 400 } }).map((w) => w.dim)).toEqual(['w'])
  })

  it('lists the units an appliance fits and leaves it on the floor elsewhere', () => {
    const item = newPlacedModel(model(), { x: 5000, y: 5000 }, { cabinets: [tower, fridge, niche] })
    expect(item.attach).toBeNull()
    expect(item.fitted).toBeUndefined()
    expect(fittableCabinets(item, [tower, fridge, niche, hobBase])).toEqual([{ cabinetId: 'c-ot', slot: 'oven' }, { cabinetId: 'c-ni', slot: 'niche' }])
    const fitted = placeAt(item, { x: 1300, y: 280 }, { cabinets: [tower] })
    const out = placeAt(fitted, { x: 5000, y: 5000 }, { cabinets: [tower] })
    expect(out.attach).toBeNull()
    expect(out.fitted).toBeUndefined()
  })

  it('drops the fit when its cabinet changes to a type without that opening', () => {
    const item = newPlacedModel(model(), { x: 1300, y: 280 }, { cabinets: [tower] })
    const out = resolvePlacement(item, [{ ...tower, subtype: 'Pantry' }])
    expect(out.attach).toBeNull()
  })

  it('gives every built-in appliance unit its openings', () => {
    expect(applianceSlots({ ...tower, subtype: 'Double Oven' }).map((s) => [s.slot, s.z])).toEqual([['oven', 450], ['oven2', 1045]])
    expect(applianceSlots({ ...tower, subtype: 'Oven + Microwave' }).map((s) => s.slot)).toEqual(['oven', 'micro'])
    expect(applianceSlots({ ...hobBase, hob: false, subtype: 'Hob + Oven' }).map((s) => s.slot)).toEqual(['oven', 'hob'])
    expect(applianceSlots({ category: 'wall', subtype: 'Appliance', width: 900, height: 850, depth: 450 }).map((s) => s.slot)).toEqual(['hood'])
    expect(applianceSlots({ ...island })).toEqual([])
  })
})

describe('ceiling items', () => {
  const pendant = model({ category: 'light_pendant', kind: 'pendant', mount_type: 'ceiling', width_mm: 300, height_mm: 400, depth_mm: 300, drop_mm: 600 })

  it('hangs from the ceiling by its drop', () => {
    const item = newPlacedModel(pendant, { x: 500, y: 500 }, { roomHeight: 2700 })
    expect(item.z).toBe(2700 - 600 - 400)
    expect(resolvePlacement({ ...item, drop: 800 }, [], 30, { roomHeight: 3000 }).z).toBe(3000 - 800 - 400)
    expect(ceilingZ({ snapshot: { height_mm: 400 } })).toBe(2800 - 700 - 400)
  })

  it('centres over an island along its length and over a table', () => {
    const item = newPlacedModel(pendant, { x: 1300, y: 2250 }, { cabinets: [island], roomHeight: 2700 })
    expect(item.snapped).toBe('island')
    near(item.x, 1300); near(item.y, 2450)
    const table = { ...newPlacedModel(model({ category: 'table', kind: 'table', width_mm: 1600, depth_mm: 900, height_mm: 750 }), { x: 4000, y: 4000 }), rotation: 90 }
    const over = newPlacedModel(pendant, { x: 4100, y: 4300 }, { placed: [table] })
    expect(over.snapped).toBe('table')
    near(over.x, 4000); near(over.y, 4300)
  })

  it('works out the drop for a height above the table or island', () => {
    const item = newPlacedModel(pendant, { x: 1300, y: 2450 }, { cabinets: [island] })
    const below = surfaceBelow(item, { cabinets: [island], countertopThickness: 30 })
    expect(below).toBe(cabinetBase(island) + 720 + 30)
    const drop = dropForClearance(item, 750, below, 2700)
    expect(ceilingZ({ ...item, drop }, 2700) - below).toBe(750)
  })

  it('makes an evenly spaced row along the pendant and keeps the first one', () => {
    const item = { ...newPlacedModel(pendant, { x: 1000, y: 1000 }), rotation: 0 }
    const row = pendantRow(item, 3, 600)
    expect(row.map((r) => [Math.round(r.x), Math.round(r.y)])).toEqual([[400, 1000], [1000, 1000], [1600, 1000]])
    expect(row[0].id).toBe(item.id)
    expect(new Set(row.map((r) => r.id)).size).toBe(3)
    expect(new Set(row.map((r) => r.rowId)).size).toBe(1)
    expect(rowMembers([...row, item], row[1]).length).toBe(3)
  })
})

describe('tables and chairs', () => {
  const table = { ...newPlacedModel(model({ id: 7, category: 'table', kind: 'table', width_mm: 1600, depth_mm: 900, height_mm: 750 }), { x: 2000, y: 2000 }), rotation: 0 }
  const chair = model({ id: 8, category: 'chair', kind: 'chair', width_mm: 450, depth_mm: 500, height_mm: 900, unit_price: 40 })

  it('snaps a chair to a table edge facing the table', () => {
    const item = newPlacedModel(chair, { x: 2100, y: 2600 }, { placed: [table] })
    expect(item.snapped).toBe('table')
    near(item.y, 2450 + 250)
    expect(item.rotation).toBe(180)
  })

  it('places a set evenly round the table, long sides first, all facing in', () => {
    const set = chairSet(table, chair, { count: 6, clearance: 50 })
    expect(set).toHaveLength(6)
    const sides = { top: 0, bottom: 0, left: 0, right: 0 }
    for (const c of set) {
      if (c.y < 1550) sides.top += 1
      else if (c.y > 2450) sides.bottom += 1
      else if (c.x < 1200) sides.left += 1
      else sides.right += 1
    }
    expect(sides).toEqual({ top: 2, bottom: 2, left: 1, right: 1 })
    for (const c of set) {
      const a = (c.rotation * Math.PI) / 180
      const face = { x: -Math.sin(a), y: Math.cos(a) }
      expect(face.x * (2000 - c.x) + face.y * (2000 - c.y)).toBeGreaterThan(0)
    }
    const top = set.filter((c) => c.y < 1550).map((c) => Math.round(c.x)).sort((a, b) => a - b)
    expect(top).toEqual([1600, 2400])
    set.filter((c) => c.y < 1550).forEach((c) => near(c.y, 1550 - 50 - 250))
    expect(new Set(set.map((c) => c.setId)).size).toBe(1)
    expect(set.every((c) => c.modelId === 8 && c.snapshot.unit_price === 40 && c.tableId === table.id)).toBe(true)
  })

  it('keeps a set within its limits', () => {
    expect(chairSet(table, chair, { count: 40 })).toHaveLength(16)
    expect(chairSet(table, chair, { count: 0 })).toHaveLength(1)
  })

  it('leaves a chair loose away from tables and walls', () => {
    expect(snapFloor(newPlacedModel(chair, { x: 0, y: 0 }), { x: 9000, y: 9000 }, { placed: [table] }).snapped).toBeNull()
  })
})

describe('lock and views', () => {
  const a = { id: 'a', snapshot: { category: 'decor' }, hiddenIn: ['plan'] }
  const b = { id: 'b', snapshot: { category: 'chair' }, hiddenIn: ['3d'], hiddenInShare: true }

  it('hides items per view, and the share view only follows its own switch', () => {
    expect(visiblePlaced([a, b], { view: 'plan' }).map((i) => i.id)).toEqual(['b'])
    expect(visiblePlaced([a, b], { view: '3d' }).map((i) => i.id)).toEqual(['a'])
    expect(visiblePlaced([a, b], { share: true }).map((i) => i.id)).toEqual(['a'])
    expect(visiblePlaced([a, b], { view: '3d', quality: 'low' }).map((i) => i.id)).toEqual([])
  })

  it('resolves items without new fields exactly as before', () => {
    const plain = newPlacedModel(model({ category: 'chair', kind: 'chair' }), { x: 10, y: 20 })
    expect(resolvePlacements([plain], [tower])[0]).toBe(plain)
    expect(placedFootprint(plain)).toHaveLength(4)
  })
})
