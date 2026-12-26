import { describe, it, expect } from 'vitest'
import { calculateCabinet, cabinetConfig, ovenTowerShelves } from './formulaEngine'

describe('oven tower shelves', () => {
  it('keeps the standard count in full-height towers', () => {
    expect(ovenTowerShelves({ subtype: 'Oven Tower', height: 2220, baseHeight: 720 })).toEqual({ lower: 1, upper: 2 })
    expect(ovenTowerShelves({ subtype: 'Oven Tower', height: 2220, baseHeight: 800 })).toEqual({ lower: 1, upper: 2 })
    expect(ovenTowerShelves({ subtype: 'Double Oven', height: 2220, baseHeight: 720 })).toEqual({ lower: 0, upper: 1 })
  })
  it('puts none in a section too short for one', () => {
    expect(ovenTowerShelves({ subtype: 'Oven Tower', height: 1500, baseHeight: 740 })).toEqual({ lower: 1, upper: 0 })
  })
  it('cuts the 2020 oven housing fronts: 737 under the oven, 162 above', () => {
    const res = calculateCabinet(cabinetConfig({ category: 'tall', subtype: 'Oven Tower', width: 600, height: 1500, depth: 590, baseHeight: 740, doorStyle: 'Gola', doorCount: 1 }))
    expect(res.doors.map(d => d.height)).toEqual([737, 162])
  })
})
