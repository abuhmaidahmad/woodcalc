import { describe, it, expect } from 'vitest'
import { calculateCabinet, cabinetConfig, shelfCountFor, BLIND_PANEL_WIDTH } from './formulaEngine'
import { buildMachining } from './machining'
import {
  checkAccessoryFit, accessoryMisfits, withAccessoryAdded, withAccessoryRemoved, withAccessoryQty,
  accessoryBomSummary, accessoryCost, acceptsAccessories, cabinetAccessoryKind,
  withAccessoryOptions, liftCeilingClash, liftFrontWeightKg, pickLiftMechanism,
  BLIND_SECTION_MM, blindDoorOpening, accessoryHand, cornerFittingEntry, cornerFittingKind,
  pullOutEntry, pullOutMount, pullOutTiers, wasteBinEntry, sinkMatEntry, cutleryTrayEntry,
} from './accessories'

const STAY_LIFT = {
  id: 1, name: 'Stay lift', sku: 'ACC-LIFT-STAY', category: 'lift_up', subtype: 'stay_lift',
  compatible_cabinet_types: ['wall'], min_width: 300, max_width: 1200, min_height: 300, max_height: 600,
  replaces_hinges: true, hardware_lines: [{ name: 'Stay lift mechanism (pair)', qty: 1 }], price: '40.00',
}
const BIFOLD = { ...STAY_LIFT, id: 2, name: 'Bi-fold lift', sku: 'ACC-LIFT-BIFOLD', subtype: 'bi_fold', min_height: 480, max_height: 1040 }
const HALF_MOON = {
  id: 3, name: 'Half-moon corner', sku: 'ACC-CRN-HALFMOON', category: 'corner', subtype: 'half_moon',
  compatible_cabinet_types: ['blind_corner'], min_width: 900, min_height: 600, min_depth: 500,
  replaces_shelves: true, hardware_lines: [{ name: 'Half-moon tray set (2 trays)', qty: 1 }], price: null,
}
const BOTTLE = {
  id: 4, name: 'Bottle pull-out', sku: 'ACC-BSK-BOTTLE', category: 'bottle_pull_out',
  compatible_cabinet_types: ['base'], fixed_widths: [150, 200, 300], min_depth: 450,
  replaces_shelves: true, hardware_lines: [{ name: 'Full-extension runner pair', qty: 1 }], price: '25',
}
const WIRE = {
  id: 5, name: 'Wire basket pull-out', sku: 'ACC-BSK-WIRE', category: 'pull_out_basket',
  compatible_cabinet_types: ['base'], min_width: 300, max_width: 900, min_depth: 450,
  replaces_shelves: true, hardware_lines: [{ name: 'Full-extension runner pair', qty: 1 }], price: '30',
}

const wall = (extra = {}) => ({ id: 'w', category: 'wall', subtype: 'Standard', width: 600, height: 540, depth: 300, doorStyle: 'Handle', ...extra })
const base = (extra = {}) => ({ id: 'b', category: 'base', subtype: 'Standard', width: 600, height: 720, depth: 560, doorStyle: 'Handle', ...extra })
const blind = (extra = {}) => ({ id: 'c', category: 'corner', subtype: 'Blind', width: 1000, height: 720, depth: 560, doorStyle: 'Handle', ...extra })
const withAcc = (cab, acc) => ({ ...cab, accessories: withAccessoryAdded(cab, acc) })

describe('checkAccessoryFit', () => {
  it('fits a stay lift on a wall cabinet inside its limits', () => {
    expect(checkAccessoryFit(wall(), STAY_LIFT).ok).toBe(true)
  })

  it('gives the reason when the cabinet is too tall or the wrong type', () => {
    const tooTall = checkAccessoryFit(wall({ height: 720 }), STAY_LIFT)
    expect(tooTall.ok).toBe(false)
    expect(tooTall.reasons.map(r => r.key)).toEqual(['heightRange'])
    expect(checkAccessoryFit(base(), STAY_LIFT).reasons.map(r => r.key)).toContain('cabinetType')
  })

  it('treats a base blind cabinet as blind_corner, a tall blind as tall', () => {
    expect(cabinetAccessoryKind(blind())).toBe('blind_corner')
    expect(cabinetAccessoryKind(blind({ category: 'tall' }))).toBe('tall')
    expect(checkAccessoryFit(blind(), HALF_MOON).ok).toBe(true)
    expect(checkAccessoryFit(blind({ width: 800 }), HALF_MOON).reasons.map(r => r.key)).toEqual(['widthMin'])
  })

  it('checks fixed widths for a bottle pull-out', () => {
    expect(checkAccessoryFit(base({ width: 200 }), BOTTLE).ok).toBe(true)
    expect(checkAccessoryFit(base({ width: 250 }), BOTTLE).reasons.map(r => r.key)).toEqual(['widthFixed'])
  })

  it('refuses drawer, open and appliance cabinets', () => {
    expect(acceptsAccessories(base({ subtype: 'Drawers' }), { category: 'pull_out_basket' })).toBe(false)
    expect(acceptsAccessories(wall({ subtype: 'Open Shelf' }))).toBe(false)
    expect(acceptsAccessories(base({ subtype: 'Sink' }))).toBe(true)
  })
})

const BIN = { id: 6, name: 'Waste bin', sku: 'ACC-BIN-WASTE', category: 'waste_bin', subtype: 'waste_bin', compatible_cabinet_types: ['base'] }
const MAT = { id: 7, name: 'Under-sink mat', sku: 'ACC-MAT-SINK', category: 'other', subtype: 'under_sink_mat', compatible_cabinet_types: ['base'] }
const TRAY = { id: 8, name: 'Cutlery tray', sku: 'ACC-CUT-TRAY', category: 'cutlery_insert', subtype: 'cutlery_tray', compatible_cabinet_types: ['base'] }

describe('inserts: waste bin, under-sink mat, cutlery tray', () => {
  it('finds each insert on a base cabinet', () => {
    const cab = withAcc(withAcc(base({ subtype: 'Sink' }), BIN), MAT)
    expect(wasteBinEntry(cab).spec.sku).toBe('ACC-BIN-WASTE')
    expect(sinkMatEntry(cab).spec.sku).toBe('ACC-MAT-SINK')
    expect(cutleryTrayEntry(cab)).toBeNull()
  })

  it('matches on category, then on subtype', () => {
    expect(wasteBinEntry(withAcc(base(), { ...BIN, subtype: 'twin_bin' }))).not.toBeNull()
    expect(cutleryTrayEntry(withAcc(base(), { ...TRAY, subtype: 'oak_insert' }))).not.toBeNull()
    expect(cutleryTrayEntry(withAcc(base(), { ...TRAY, category: 'other' }))).not.toBeNull()
    expect(sinkMatEntry(withAcc(base(), { ...MAT, subtype: 'shelf_liner' }))).toBeNull()
  })

  it('only on base cabinets', () => {
    expect(wasteBinEntry(withAcc(wall(), BIN))).toBeNull()
  })

  it('lets drawer cabinets take drawer inserts only', () => {
    const drw = base({ subtype: 'Drawers' })
    expect(acceptsAccessories(drw)).toBe(true)
    expect(checkAccessoryFit(drw, BIN).ok).toBe(true)
    expect(checkAccessoryFit(drw, TRAY).ok).toBe(true)
    expect(checkAccessoryFit(drw, MAT).ok).toBe(false)
    expect(checkAccessoryFit(drw, WIRE).ok).toBe(false)
  })
})

describe('adding and editing accessories', () => {
  it('keeps one accessory per category: a second lift replaces the first', () => {
    const cab = withAcc(wall({ height: 600 }), STAY_LIFT)
    const next = withAccessoryAdded(cab, BIFOLD)
    expect(next.map(a => a.spec.sku)).toEqual(['ACC-LIFT-BIFOLD'])
  })

  it('removes and sets quantity by uid', () => {
    const cab = withAcc(base(), WIRE)
    const uid = cab.accessories[0].uid
    expect(withAccessoryQty(cab, uid, 3)[0].qty).toBe(3)
    expect(withAccessoryQty(cab, uid, 0)[0].qty).toBe(1)
    expect(withAccessoryRemoved(cab, uid)).toEqual([])
  })

  it('keeps an accessory that no longer fits after a resize and reports it', () => {
    const cab = { ...withAcc(base(), WIRE), width: 1000 }
    expect(cab.accessories).toHaveLength(1)
    expect(accessoryMisfits(cab).map(m => m.fit.reasons[0].key)).toEqual(['widthRange'])
  })

  it('snapshots the catalog entry so later catalog edits do not change the cabinet', () => {
    const catalogEntry = { ...WIRE }
    const cab = withAcc(base(), catalogEntry)
    catalogEntry.price = '99'
    expect(cab.accessories[0].spec.price).toBe('30')
  })
})

describe('BOM and formula engine', () => {
  it('a shelf-replacing accessory drops the shelves from the cut list', () => {
    const plain = base()
    const withBasket = withAcc(base(), WIRE)
    expect(shelfCountFor(plain)).toBeGreaterThan(0)
    expect(shelfCountFor(withBasket)).toBe(0)
    const shelfParts = (c) => calculateCabinet(cabinetConfig(c)).panels.filter(p => /shelf/i.test(p.name))
    expect(shelfParts(plain).length).toBeGreaterThan(0)
    expect(shelfParts(withBasket)).toEqual([])
    expect(calculateCabinet(cabinetConfig(withBasket)).hardware.shelf_pins).toBe(0)
  })

  it('a lift-up removes the hinges', () => {
    const plain = calculateCabinet(cabinetConfig(wall()))
    const lifted = calculateCabinet(cabinetConfig(withAcc(wall(), STAY_LIFT)))
    expect(plain.hardware.hinges).toBeGreaterThan(0)
    expect(lifted.hardware.hinges).toBe(0)
    expect(lifted.doors.every(d => d.hinges === 0)).toBe(true)
  })

  it('cabinets without accessories calculate exactly as before', () => {
    const before = calculateCabinet(cabinetConfig(base()))
    const after = calculateCabinet(cabinetConfig({ ...base(), accessories: [] }))
    expect(after).toEqual(before)
  })

  it('sums accessory sets and their hardware across the room', () => {
    const a = withAcc(base(), WIRE)
    const b = { ...withAcc(base({ id: 'b2' }), WIRE) }
    b.accessories = withAccessoryQty(b, b.accessories[0].uid, 2)
    const bottle = withAcc(base({ id: 'b3', width: 300 }), BOTTLE)
    const bom = accessoryBomSummary([a, b, bottle, base({ id: 'none' })])
    expect(bom.sets.find(s => s.sku === 'ACC-BSK-WIRE').qty).toBe(3)
    // Wire baskets count per basket (2 by default): 1 + 2 sets x 2 baskets, plus the bottle's 1.
    expect(bom.hardware.find(h => h.name === 'Full-extension runner pair').qty).toBe(2 * 3 + 1)
  })

  it('prices per set and flags accessories with no price', () => {
    const priced = accessoryCost(withAcc(base(), WIRE))
    expect(priced.total).toBe(60) // 30 per basket x 2 baskets
    const unpriced = accessoryCost(withAcc(blind(), HALF_MOON))
    expect(unpriced.total).toBe(0)
    expect(unpriced.unpriced).toEqual(['Half-moon corner'])
  })
})

describe('lift-up fronts (Phase B)', () => {
  const wide = (extra = {}) => wall({ width: 800, height: 600, ...extra })
  const MECH_TABLE = [
    { name: 'HK size A', sku: 'A1', min_height: 300, max_height: 450, min_weight: 0, max_weight: 4, price: 35 },
    { name: 'HK size B', sku: 'B1', min_height: 300, max_height: 600, min_weight: 0, max_weight: 12, price: null },
  ]

  it('gives a stay lift one full-width front with no hinges, even on a two-door width', () => {
    const plain = calculateCabinet(cabinetConfig(wide()))
    const lifted = calculateCabinet(cabinetConfig(withAcc(wide(), STAY_LIFT)))
    expect(plain.doors.length).toBe(2)
    expect(lifted.doors.map(d => [d.width, d.height, d.hinges])).toEqual([[797, 597, 0]])
    expect(lifted.hardware.handles).toBe(1)
  })

  it('splits a bi-fold into two stacked fronts with the pull on the lower one', () => {
    const cab = withAcc(wide({ height: 720 }), BIFOLD)
    const r = calculateCabinet(cabinetConfig(cab))
    expect(r.doors.map(d => [d.width, d.height, d.handle])).toEqual([[797, 357, false], [797, 357, true]])
    const uid = cab.accessories[0].uid
    const lowerBig = { ...cab, accessories: withAccessoryOptions(cab, uid, { splitPct: 60 }) }
    const heights = calculateCabinet(cabinetConfig(lowerBig)).doors.map(d => d.height)
    expect(heights).toEqual([285.6, 428.4])
    expect(heights[0] + heights[1] + 3).toBeCloseTo(717, 3)
  })

  it('bores no hinge cups on lift-up fronts', () => {
    const cups = (c) => buildMachining(cabinetConfig(c)).parts
      .filter(p => p.source === 'Door')
      .flatMap(p => p.machining_ops.filter(o => o.rule === 'hinge'))
    expect(cups(wide()).length).toBeGreaterThan(0)
    expect(cups(withAcc(wide(), STAY_LIFT))).toEqual([])
  })

  it('warns when the opened front would reach the ceiling', () => {
    const vertical = { ...STAY_LIFT, id: 9, sku: 'V', subtype: 'vertical_lift' }
    const low = withAcc(wall({ height: 400, elevation: 1450 }), vertical)
    expect(liftCeilingClash(low, 2800)).toBe(null)
    const high = withAcc(wall({ height: 540, elevation: 1800 }), vertical)
    expect(liftCeilingClash(high, 2800)).toEqual({ reachMm: 2880, ceilingMm: 2800 })
    expect(liftCeilingClash(withAcc(wall({ height: 540, elevation: 1800 }), BIFOLD), 2800)).toBe(null)
    // Open, the bi-fold's joint rises above the top: 720 tall at 2000 -> 2720 + ~142.
    expect(liftCeilingClash(withAcc(wall({ height: 720, elevation: 2000 }), BIFOLD), 2800)).toEqual({ reachMm: 2862, ceilingMm: 2800 })
  })

  it('weighs the front from its material and picks the mechanism size', () => {
    const materials = { F1: { sku: 'F1', board_thickness: 18, core_material: 'mdf' } }
    const cab = withAcc(wall({ width: 600, height: 400, frontMaterialCode: 'F1' }), { ...STAY_LIFT, mechanism_table: MECH_TABLE })
    expect(liftFrontWeightKg(cab, materials)).toBeCloseTo(3.2, 1)
    expect(pickLiftMechanism(cab, cab.accessories[0], materials).row.sku).toBe('A1')
    const heavy = { ...materials, F1: { ...materials.F1, density_kg_m3: 1400 } }
    expect(pickLiftMechanism(cab, cab.accessories[0], heavy).row.sku).toBe('B1')
    const tooTall = { ...cab, height: 700 }
    expect(pickLiftMechanism(tooTall, cab.accessories[0], materials).none).toBe(true)
  })

  it('lists the picked size instead of the generic mechanism line, and prices it', () => {
    const materials = { F1: { sku: 'F1', board_thickness: 18, core_material: 'mdf' } }
    const cab = withAcc(wall({ width: 600, height: 400, frontMaterialCode: 'F1' }), { ...STAY_LIFT, mechanism_table: MECH_TABLE })
    const bom = accessoryBomSummary([cab], { materialsMap: materials })
    expect(bom.hardware.map(h => h.name)).toEqual(['HK size A · A1'])
    expect(accessoryCost(cab, { materialsMap: materials }).total).toBe(35)
    expect(accessoryBomSummary([cab]).hardware.map(h => h.name)).toEqual(['HK size A · A1'])
    const noTable = withAcc(wall({ width: 600, height: 400 }), STAY_LIFT)
    expect(accessoryBomSummary([noTable]).hardware.map(h => h.name)).toEqual(['Stay lift mechanism (pair)'])
    expect(accessoryCost(noTable).total).toBe(40)
  })
})

describe('half-moon (Phase C)', () => {
  const HM = { ...HALF_MOON, min_width: null, min_door_opening: 400 }

  it('uses the same blind section as the formula engine', () => {
    expect(BLIND_SECTION_MM).toBe(BLIND_PANEL_WIDTH)
  })

  it('checks the door opening, not just the total width', () => {
    expect(blindDoorOpening(blind({ width: 1000 }))).toBe(350)
    const narrow = checkAccessoryFit(blind({ width: 1000 }), HM)
    expect(narrow.reasons).toEqual([{ key: 'doorOpening', params: { min: 400, has: 350 } }])
    expect(checkAccessoryFit(blind({ width: 1100 }), HM).ok).toBe(true)
    expect(blindDoorOpening(base())).toBe(null)
  })

  it('takes its hand from the blind side unless the user picks one', () => {
    const left = withAcc(blind({ width: 1100 }), HM)
    expect(accessoryHand(left, left.accessories[0])).toBe('left')
    const right = withAcc(blind({ width: 1100, blindSide: 'right' }), HM)
    expect(accessoryHand(right, right.accessories[0])).toBe('right')
    const picked = { ...left, accessories: withAccessoryOptions(left, left.accessories[0].uid, { hand: 'right' }) }
    expect(accessoryHand(picked, picked.accessories[0])).toBe('right')
  })

  it('lists left- and right-hand sets separately in the BOM', () => {
    const a = withAcc(blind({ id: 'a', width: 1100 }), HM)
    const b = withAcc(blind({ id: 'b', width: 1100 }), HM)
    const c = withAcc(blind({ id: 'c', width: 1100, blindSide: 'right' }), HM)
    const sets = accessoryBomSummary([a, b, c]).sets.map(s => [s.name, s.qty])
    expect(sets).toEqual([['Half-moon corner (left hand)', 2], ['Half-moon corner (right hand)', 1]])
  })
})

describe('LeMans corner', () => {
  const LEMANS = {
    id: 7, name: 'LeMans corner', sku: 'ACC-CRN-LEMANS', category: 'corner', subtype: 'lemans',
    compatible_cabinet_types: ['blind_corner'], min_door_opening: 450, replaces_shelves: true,
    hardware_lines: [{ name: 'LeMans tray set (2 kidney trays)', qty: 1 }], price: null,
  }
  const HM = { ...HALF_MOON, min_width: null, min_door_opening: 400 }

  it('fits blind corners by door opening and drops the shelves', () => {
    expect(checkAccessoryFit(blind({ width: 1100 }), LEMANS).ok).toBe(true)
    expect(checkAccessoryFit(blind({ width: 1000 }), LEMANS).reasons.map(r => r.key)).toEqual(['doorOpening'])
    expect(shelfCountFor(withAcc(blind({ width: 1100 }), LEMANS))).toBe(0)
  })

  it("is the cabinet's corner fitting, drawn as LeMans, and replaces a half-moon", () => {
    const cab = withAcc(withAcc(blind({ width: 1100 }), HM), LEMANS)
    expect(cab.accessories.map(a => a.spec.sku)).toEqual(['ACC-CRN-LEMANS'])
    expect(cornerFittingKind(cornerFittingEntry(cab))).toBe('lemans')
    expect(cornerFittingKind(cornerFittingEntry(withAcc(blind({ width: 1100 }), HM)))).toBe('half_moon')
  })

  it('accepts the type key in any case', () => {
    const typed = withAcc(blind({ width: 1100 }), { ...LEMANS, subtype: ' Lemans ' })
    expect(cornerFittingKind(cornerFittingEntry(typed))).toBe('lemans')
  })

  it('lists its hand in the BOM', () => {
    const cab = withAcc(blind({ width: 1100, blindSide: 'right' }), LEMANS)
    expect(accessoryBomSummary([cab]).sets.map(s => s.name)).toEqual(['LeMans corner (right hand)'])
  })
})

describe('pull-outs (Phase D)', () => {
  const WIRE_PER_BASKET = { ...WIRE, hardware_lines: [{ name: 'Wire basket', qty: 1 }, { name: 'Full-extension runner pair', qty: 1 }], price: '30' }

  it('defaults: bottle pull-out on a front, wire basket behind the door, 2 baskets', () => {
    const bottle = withAcc(base({ width: 300 }), BOTTLE)
    const basket = withAcc(base(), WIRE_PER_BASKET)
    expect([pullOutMount(pullOutEntry(bottle)), pullOutTiers(pullOutEntry(bottle))]).toEqual(['front', 2])
    expect([pullOutMount(pullOutEntry(basket)), pullOutTiers(pullOutEntry(basket))]).toEqual(['door', 2])
  })

  it('a pull-out front replaces the hinged doors with one hingeless front', () => {
    const bottle = withAcc(base({ width: 300 }), BOTTLE)
    const r = calculateCabinet(cabinetConfig(bottle))
    expect(r.doors.map(d => [d.width, d.hinges])).toEqual([[297, 0]])
    expect(r.hardware.hinges).toBe(0)
    const behindDoor = calculateCabinet(cabinetConfig(withAcc(base(), WIRE_PER_BASKET)))
    expect(behindDoor.hardware.hinges).toBeGreaterThan(0)
  })

  it('switching a wire basket to a pull-out front changes the cut list', () => {
    const cab = withAcc(base({ width: 600 }), WIRE_PER_BASKET)
    const front = { ...cab, accessories: withAccessoryOptions(cab, cab.accessories[0].uid, { mount: 'front' }) }
    expect(calculateCabinet(cabinetConfig(front)).doors.length).toBe(1)
  })

  it('counts wire basket hardware and price per basket', () => {
    const cab = withAcc(base(), WIRE_PER_BASKET)
    const three = { ...cab, accessories: withAccessoryOptions(cab, cab.accessories[0].uid, { tiers: 3 }) }
    expect(accessoryBomSummary([three]).hardware).toEqual([
      { name: 'Wire basket', qty: 3 }, { name: 'Full-extension runner pair', qty: 3 }])
    expect(accessoryCost(three).total).toBe(90)
    const bottle = withAcc(base({ width: 300 }), { ...BOTTLE, price: '25' })
    const bottle3 = { ...bottle, accessories: withAccessoryOptions(bottle, bottle.accessories[0].uid, { tiers: 3 }) }
    expect(accessoryCost(bottle3).total).toBe(25)
  })
})
