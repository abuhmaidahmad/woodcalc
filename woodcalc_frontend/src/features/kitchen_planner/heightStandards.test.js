import { describe, it, expect } from 'vitest'
import {
  BUILTIN_HEIGHT_STANDARDS, setupHeightOptions, projectHeightFields, cabinetHeightStamp, wallElevationFor,
  derivedHeightFields, heightStandardError, roomHeightStandard,
} from './heights'
import { applyProjectDefaults, diffProjectDefaults } from './projectDefaultsApply'

export const DEMADERA = {
  id: 'demadera', name: 'Demadera 740',
  base_height_mm: 740, skirting_height_mm: 130, tall_height_mm: 2420,
  wall_heights_mm: [360, 540, 720, 1080, 1260], default_wall_height_mm: 1080,
  wall_mount: 'top_line', wall_top_mm: 2550,
  drawer_small_mm: 185, drawer_big_mm: 370,
}
const [H720, H800] = BUILTIN_HEIGHT_STANDARDS
const COMPANY = [H720, H800, DEMADERA]

describe('wall hanging', () => {
  it('hangs Demadera walls with their top on the 2550 line', () => {
    expect(wallElevationFor(DEMADERA, 1080)).toBe(1470)
    expect(wallElevationFor(DEMADERA, 360)).toBe(2190)
    expect(wallElevationFor(DEMADERA, 1260)).toBe(1290)
    for (const h of DEMADERA.wall_heights_mm) expect(wallElevationFor(DEMADERA, h) + h).toBe(2550)
  })

  it('keeps the built-ins on their fixed bottom', () => {
    expect(wallElevationFor(H720, 360)).toBe(1470)
    expect(wallElevationFor(H800, 1200)).toBe(1480)
  })
})

describe('Settings helpers', () => {
  it('derives the wall top line and drawers from the heights', () => {
    expect(derivedHeightFields({ base_height_mm: 740, skirting_height_mm: 130, tall_height_mm: 2420 }))
      .toEqual({ wall_top_mm: 2550, drawer_small_mm: 185, drawer_big_mm: 370 })
  })

  it('mirrors the backend validation', () => {
    expect(heightStandardError(DEMADERA)).toBe(null)
    expect(heightStandardError(H720)).toBe(null)
    expect(heightStandardError({ ...DEMADERA, base_height_mm: 740.5 })).toBe('base')
    expect(heightStandardError({ ...DEMADERA, skirting_height_mm: 300 })).toBe('skirting')
    expect(heightStandardError({ ...DEMADERA, wall_heights_mm: [] })).toBe('walls')
    expect(heightStandardError({ ...DEMADERA, default_wall_height_mm: 900 })).toBe('defaultWall')
    expect(heightStandardError({ ...DEMADERA, wall_top_mm: 2000 })).toBe('wallBelowBase')
    expect(heightStandardError({ ...DEMADERA, drawer_small_mm: 371 })).toBe('drawerSmall')
    expect(heightStandardError({ ...DEMADERA, drawer_big_mm: 741 })).toBe('drawerBig')
  })
})

describe('Project Setup height cards', () => {
  it('preselects the company default for a new room', () => {
    const { options, selectedKey } = setupHeightOptions(COMPANY, 'demadera', null)
    expect(options.map(o => o.key)).toEqual(['h720', 'h800', 'demadera'])
    expect(selectedKey).toBe('demadera')
  })

  it('shows the built-ins when the company has none loaded', () => {
    expect(setupHeightOptions([], 'h720', null).options.map(o => o.key)).toEqual(['h720', 'h800'])
  })

  it('preselects the room\'s own preset on reopening', () => {
    const room = { ...projectHeightFields(H800), doorStyle: 'Handle' }
    expect(setupHeightOptions(COMPANY, 'demadera', room).selectedKey).toBe('h800')
  })

  it('matches a room saved before presets by its base height', () => {
    expect(setupHeightOptions(COMPANY, 'demadera', { baseHeight: 720 }).selectedKey).toBe('h720')
    expect(setupHeightOptions(COMPANY, 'demadera', { baseHeight: 800 }).selectedKey).toBe('h800')
  })

  it('keeps the room\'s own preset as a card when the company no longer has it as-is', () => {
    const { options, selectedKey } = setupHeightOptions([DEMADERA], 'demadera', { baseHeight: 720 })
    expect(selectedKey).toBe('room:h720')
    expect(options[0]).toMatchObject({ roomOnly: true, standard: H720 })
    // Edited since the room was set up: the room keeps its snapshot.
    const room = projectHeightFields(DEMADERA)
    const edited = { ...DEMADERA, tall_height_mm: 2400, wall_top_mm: 2530 }
    const res = setupHeightOptions([edited], 'demadera', room)
    expect(res.selectedKey).toBe('room:demadera')
    expect(res.options[0].standard.tall_height_mm).toBe(2420)
  })
})

describe('stamping the preset', () => {
  it('puts every height on projectDefaults', () => {
    expect(projectHeightFields(DEMADERA)).toMatchObject({
      baseHeight: 740, skirtingHeight: 130, tallHeight: 2420, heightStandardId: 'demadera',
      wallMount: 'top_line', wallTop: 2550, heightStandard: DEMADERA,
    })
    const h720 = projectHeightFields(H720)
    expect(h720).toMatchObject({ baseHeight: 720, skirtingHeight: 150, wallMount: 'fixed_bottom', wallElevation: 1470 })
    expect(h720.wallTop).toBeUndefined()
    expect(roomHeightStandard(projectHeightFields(DEMADERA))).toEqual(DEMADERA)
  })

  it('stamps cabinets and moves units still at the old heights when the preset changes', () => {
    const prev = { ...projectHeightFields(H720), doorStyle: 'Handle' }
    const next = { ...projectHeightFields(DEMADERA), doorStyle: 'Handle' }
    const cabs = [
      { id: 1, category: 'base', height: 720, baseHeight: 720 },
      { id: 2, category: 'tall', height: 2220, baseHeight: 720 },
      { id: 3, category: 'tall', height: 2000, baseHeight: 720 },            // sized by hand
      { id: 4, category: 'wall', height: 720, elevation: 1470, baseHeight: 720 },
      { id: 5, category: 'wall', height: 360, elevation: 1600, baseHeight: 720 }, // hung by hand
      { id: 6, category: 'accessories', subtype: 'Top Panel', height: 18, elevation: 2370 },
      { id: 7, category: 'accessories', subtype: 'Filler', height: 2220 },
    ]
    expect(diffProjectDefaults(prev, next).heights).toBe(true)
    const out = applyProjectDefaults(prev, next, cabs)
    for (const c of out) expect(c).toMatchObject(cabinetHeightStamp(DEMADERA))
    expect(out.map(c => c.height)).toEqual([740, 2420, 2000, 720, 360, 18, 2420])
    expect(out[3].elevation).toBe(2550 - 720)
    expect(out[4].elevation).toBe(1600)
    expect(out[5].elevation).toBe(2550)
  })

  it('keeps old drawer layouts when a room saved before presets re-confirms the same built-in', () => {
    const prev = { baseHeight: 720, doorStyle: 'Handle' }
    const next = { ...projectHeightFields(H720), doorStyle: 'Handle' }
    const cabs = [{ id: 1, category: 'base', subtype: 'Drawers', height: 600, baseHeight: 720 }]
    const [out] = applyProjectDefaults(prev, next, cabs)
    expect(out).toMatchObject({ baseHeight: 720, skirtingHeight: 150, tallHeight: 2220, heightStandardId: 'h720', height: 600 })
    expect(out.drawerSmall).toBeUndefined()
    // Switching to another preset does stamp them.
    expect(applyProjectDefaults(prev, { ...projectHeightFields(DEMADERA), doorStyle: 'Handle' }, cabs)[0].drawerSmall).toBe(185)
  })

  it('leaves cabinets alone when a room without presets re-confirms the same base height', () => {
    const prev = { baseHeight: 720, doorStyle: 'Handle' }
    const cabs = [{ id: 1, category: 'base', height: 720, baseHeight: 720 }]
    expect(applyProjectDefaults(prev, { ...prev }, cabs)).toEqual(cabs)
  })
})
