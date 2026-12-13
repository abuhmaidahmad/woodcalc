import { describe, expect, it } from 'vitest'
import { faceToPart, isMirrored, kitchenUnitPanels, partToFace, FACE_MAPS } from './kitchenPanels'
import { closetUnitPanels } from './closetPanels'
import { defaultDesign } from '../wardrobe/wardrobeEngine'
import { normalizeStandard } from '../wardrobe/wardrobeStandard'

const BASE = { id: 1, category: 'base', subtype: 'Drawers', width: 600, height: 720, depth: 560, baseHeight: 720 }

describe('kitchen unit panels', () => {
  it('lists the sides, bottom and fronts of a base unit with their face sizes', () => {
    const panels = kitchenUnitPanels(BASE)
    const roles = panels.map((p) => p.role)
    expect(roles).toEqual(expect.arrayContaining(['side-left', 'side-right', 'bottom']))
    expect(roles.some((r) => r.startsWith('drawer-front-'))).toBe(true)
    const side = panels.find((p) => p.role === 'side-left')
    expect(side.size).toEqual({ width: side.width, height: side.length })
    const bottom = panels.find((p) => p.role === 'bottom')
    expect(bottom.size).toEqual({ width: bottom.length, height: bottom.width })
  })

  it('lists one panel for a side panel item and nothing for appliances', () => {
    expect(kitchenUnitPanels({ id: 2, subtype: 'Side Panel', width: 18, height: 870, depth: 581, category: 'accessories' }).map((p) => p.role)).toEqual(['panel'])
    expect(kitchenUnitPanels({ id: 3, subtype: 'Fridge', width: 600, height: 2000, depth: 600 })).toEqual([])
  })

  it('maps face and part coordinates both ways', () => {
    Object.values(FACE_MAPS).forEach((map) => {
      const there = faceToPart(map, 720, 560)
      const back = partToFace(map, 720, 560)
      expect(back(there([10, 20]))).toEqual([10, 20])
    })
    expect(faceToPart(FACE_MAPS.sideLeft, 720, 560)([0, 0])).toEqual([720, 560])
    expect(isMirrored(FACE_MAPS.sideLeft)).toBe(true)
    expect(isMirrored(FACE_MAPS.up)).toBe(false)
  })
})

describe('closet unit panels', () => {
  it('names each carcass and front piece by section and code', () => {
    const std = normalizeStandard(null)
    const panels = closetUnitPanels(defaultDesign(std), std)
    const roles = panels.map((p) => p.role)
    expect(new Set(roles).size).toBe(roles.length)
    expect(roles.some((r) => /\/SD\d+$/.test(r))).toBe(true)
    expect(panels.every((p) => p.size.width > 0 && p.size.height > 0)).toBe(true)
    expect(panels.some((p) => p.name === 'Drawer side')).toBe(false)
  })
})
