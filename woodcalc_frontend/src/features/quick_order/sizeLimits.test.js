import { describe, it, expect } from 'vitest'
import { buildLibrary } from '../kitchen_planner/CabinetCatalog'
import { BUILTIN_HEIGHT_STANDARDS } from '../kitchen_planner/heights'
import { CATALOG_GROUPS, fixedDimension } from './quickOrderAdapter'
import { sizeRange } from './sizeLimits'

describe('Quick Order size limits', () => {
  it('every catalog template, in every height standard, is inside its range', () => {
    for (const standard of BUILTIN_HEIGHT_STANDARDS) {
      const lib = buildLibrary(standard)
      for (const group of CATALOG_GROUPS) for (const tpl of lib[group] || []) {
        for (const dim of ['width', 'height', 'depth']) {
          if (dim === fixedDimension(tpl)) continue
          const range = sizeRange(tpl, dim)
          expect(range, `${tpl.id} ${dim}`).toBeTruthy()
          expect(tpl[dim] >= range[0] && tpl[dim] <= range[1], `${tpl.id} ${dim} ${tpl[dim]} in ${range}`).toBe(true)
        }
      }
    }
  })

  it('has ranges by type', () => {
    expect(sizeRange({ category: 'base', subtype: 'Standard' }, 'height')).toEqual([300, 1000])
    expect(sizeRange({ category: 'tall', subtype: 'Pantry' }, 'height')).toEqual([1200, 2800])
    expect(sizeRange({ category: 'accessories', subtype: 'Filler' }, 'width')).toEqual([10, 600])
    expect(sizeRange({ category: 'accessories', subtype: 'Freestanding Fridge' }, 'width')).toEqual([300, 1500])
  })
})
