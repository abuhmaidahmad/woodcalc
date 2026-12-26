import { describe, it, expect } from 'vitest'
import { legHeightFor, roomSkirtingHeight } from './heights'
import { cabinetHeights } from './elevations'
import { calculateCabinet, cabinetConfig } from './formulaEngine'

const demaderaBase = { category: 'base', subtype: 'Standard', width: 600, depth: 560, height: 740, baseHeight: 740, skirtingHeight: 130, doorStyle: 'Handle' }

describe('legHeightFor', () => {
  it('uses the cabinet\'s own skirting height', () => {
    expect(legHeightFor({ baseHeight: 740, skirtingHeight: 130 })).toBe(130)
    expect(legHeightFor({ baseHeight: 720, skirtingHeight: 0 })).toBe(0)
    expect(legHeightFor({ baseHeight: 720, skirtingHeight: '130' })).toBe(130)
  })

  it('keeps today\'s rule for saved rooms without skirtingHeight', () => {
    expect(legHeightFor({ baseHeight: 720 })).toBe(150)
    expect(legHeightFor({ baseHeight: 800 })).toBe(80)
    expect(legHeightFor({ baseHeight: 720, skirtingHeight: null })).toBe(150)
    expect(legHeightFor({})).toBe(80)
    expect(legHeightFor(undefined)).toBe(80)
  })
})

describe('Demadera 740 / 130 skirting', () => {
  it('puts the base carcass top at 870 in elevations', () => {
    expect(cabinetHeights(demaderaBase)).toEqual({ bottom: 130, top: 870, leg: 130 })
  })

  it('puts a 2420 tall top at 2550', () => {
    expect(cabinetHeights({ ...demaderaBase, category: 'tall', subtype: 'Pantry', height: 2420 }).top).toBe(2550)
  })

  it('gives the cut list 740 sides and 130 legs (no snapping to a preset)', () => {
    const res = calculateCabinet(cabinetConfig(demaderaBase))
    expect(res.summary.legH).toBe(130)
    expect(res.summary.toeKickH).toBe(130)
    const side = res.panels.find(p => p.name === 'Side panel')
    expect(side.width).toBe(740)
  })

  it('makes the skirting BOM strip 130 high', () => {
    const cabs = [{ ...demaderaBase, skirtingSides: ['front'] }]
    expect(roomSkirtingHeight(cabs, { baseHeight: 740 })).toBe(130)
    // No skirted cabinet yet: the room's own setup decides.
    expect(roomSkirtingHeight([], { baseHeight: 740, projectDefaults: { skirtingHeight: 130 } })).toBe(130)
  })

  it('leaves saved rooms without skirtingHeight at 150 / 80', () => {
    const old720 = { ...demaderaBase, height: 720, baseHeight: 720, skirtingHeight: undefined, skirtingSides: ['front'] }
    const old800 = { ...old720, height: 800, baseHeight: 800 }
    expect(cabinetHeights(old720).leg).toBe(150)
    expect(cabinetHeights(old800).leg).toBe(80)
    expect(calculateCabinet(cabinetConfig(old720)).summary.legH).toBe(150)
    expect(calculateCabinet(cabinetConfig(old800)).summary.legH).toBe(80)
    expect(roomSkirtingHeight([old720], { baseHeight: 720 })).toBe(150)
    expect(roomSkirtingHeight([old800], { baseHeight: 800 })).toBe(80)
    expect(roomSkirtingHeight([], { baseHeight: 720 })).toBe(150)
  })
})

describe('L-shape legDepth via cabinetConfig', () => {
  it('uses legDepth 590 for side depth and door width (BFC90, 740 carcass)', () => {
    const cab = {
      category: 'corner', subtype: 'L-Shape',
      width: 900, height: 740, depth: 900,
      legDepth: 590, doorStyle: 'Handle',
    }
    const res = calculateCabinet(cabinetConfig(cab))
    const side = res.panels.find(p => p.name === 'Side panel')
    expect(side.depth).toBe(590)
    expect(side.width).toBe(740)
    expect(res.doors[0].width).toBe(289)
  })
})

describe('adjustable legs', () => {
  const legs = (cab) => calculateCabinet(cabinetConfig({ width: 600, height: 720, depth: 560, doorStyle: 'Handle', ...cab })).hardware.legs
  it('keeps 4 legs on base, tall and corner units', () => {
    expect(legs({ category: 'base', subtype: 'Standard' })).toBe(4)
    expect(legs({ category: 'tall', subtype: 'Pantry', height: 2220 })).toBe(4)
    expect(legs({ category: 'corner', subtype: 'L-Shape', width: 900, depth: 900 })).toBe(4)
  })
  it('has none on wall units', () => {
    expect(legs({ category: 'wall', subtype: 'Standard', depth: 320, elevation: 1470 })).toBe(0)
  })
})
