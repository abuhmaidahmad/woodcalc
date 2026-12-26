import { describe, it, expect } from 'vitest'
import { calculateCabinet, cabinetConfig, ovenTowerShelves } from './formulaEngine'
import { buildMachining } from './machining'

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

describe('oven unit cut list', () => {
  const tower = { category: 'tall', subtype: 'Oven Tower', width: 600, height: 2220, depth: 560, baseHeight: 720, doorStyle: 'Handle' }
  const fixed = (c) => calculateCabinet(cabinetConfig(c)).panels.find(p => p.name === 'Fixed panel')

  it('has a fixed board under and over the oven, sized like the bottom', () => {
    const bottom = calculateCabinet(cabinetConfig(tower)).panels.find(p => p.name === 'Bottom panel')
    expect(fixed(tower)).toMatchObject({ qty: 2, width: 564, depth: bottom.depth })
    expect(fixed({ ...tower, subtype: 'Double Oven' }).qty).toBe(3)
  })

  it('drills the boards at the oven, without errors', () => {
    const { parts, errors } = buildMachining(cabinetConfig(tower))
    expect(errors).toEqual([])
    expect(parts.filter(p => p.source === 'Fixed panel').map(p => p.box.z0)).toEqual([702, 1315])
  })

  it('has the front under the oven of a Hob + Oven unit, banded all round', () => {
    const hob = { category: 'base', subtype: 'Hob + Oven', width: 900, height: 740, depth: 590, baseHeight: 740 }
    const front = (doorStyle) => calculateCabinet(cabinetConfig({ ...hob, doorStyle })).panels.find(p => p.name === 'Front panel (under oven)')
    expect(front('Handle')).toMatchObject({ qty: 1, width: 897, depth: 142, faceMaterial: 'front' })
    expect(front('Gola')).toMatchObject({ width: 897, depth: 115 })
    expect(buildMachining(cabinetConfig({ ...hob, doorStyle: 'Gola' })).errors).toEqual([])
  })
})
