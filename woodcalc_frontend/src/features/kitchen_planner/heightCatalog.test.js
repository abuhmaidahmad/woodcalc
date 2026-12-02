import { describe, it, expect } from 'vitest'
import { buildLibrary } from './CabinetCatalog'
import { buildZonePresets, resolveZonePreset, zonePresetSpec, calculateCabinet, cabinetConfig } from './formulaEngine'
import { cabinetHeightStamp, wallResizeElevation, projectHeightFields, BUILTIN_HEIGHT_STANDARDS } from './heights'
import { cabinetHeights } from './elevations'
import { DEMADERA } from './heightStandards.test'

const byId = (lib, id) => Object.values(lib).filter(Array.isArray).flat().find(i => i.id === id)
const zoneHeights = (presets, id) => presets.find(p => p.id === id).zones.map(z => `${z.type[0]}${z.h}`).join(' ')

describe('buildLibrary(standard)', () => {
  const lib = buildLibrary(DEMADERA)

  it('sizes base and every tall item from the preset', () => {
    expect(lib.base.every(i => i.height === 740)).toBe(true)
    expect(lib.tall.every(i => i.height === 2420)).toBe(true)
    for (const id of ['acc_sidepanel_tall', 'acc_filler_tall_50', 'acc_filler_tall_100', 'acc_filler_tall_150', 'spec_linen', 'spec_coffee']) {
      expect(byId(lib, id).height).toBe(2420)
    }
    expect(byId(lib, 'acc_toppanel_tall').elevation).toBe(2550)
  })

  it('lists one set of wall items per wall height, tops on the 2550 line', () => {
    expect(lib.heights).toEqual({ wall: [360, 540, 720, 1080, 1260], defaultWall: 1080 })
    expect([...new Set(lib.wall.map(i => i.wallHeight))]).toEqual([360, 540, 720, 1080, 1260])
    for (const item of lib.wall) expect(item.elevation + item.height).toBe(2550)
    expect(byId(lib, 'wall_std_600_1080')).toMatchObject({ elevation: 1470, isDefaultHeight: true })
    expect(byId(lib, 'wall_std_600_360')).toMatchObject({ elevation: 2190, isDefaultHeight: false })
    expect(byId(lib, 'wall_std_600_1260').elevation).toBe(1290)
  })

  it('hangs wall fillers, side panels and the Diagonal Wall on the same line', () => {
    for (const id of ['acc_filler_wall_50', 'acc_sidepanel_wall', 'corner_diag']) {
      const item = byId(lib, id)
      expect(item.elevation + item.height).toBe(2550)
    }
    expect(byId(lib, 'acc_toppanel_wall').elevation).toBe(2550)
  })

  it('keeps the built-in catalogs as they were', () => {
    for (const [bh, inc, elev, leg] of [[720, 180, 1470, 150], [800, 200, 1480, 80]]) {
      const old = buildLibrary(bh)
      expect([...new Set(old.wall.map(i => i.wallHeight))]).toEqual([1, 2, 3, 4, 5, 6].map(k => k * inc))
      expect(old.wall.every(i => i.elevation === elev)).toBe(true)
      expect(old.wallElevation).toBe(elev)
      expect(old.base.every(i => i.height === bh)).toBe(true)
      expect(old.tall.every(i => i.height === 2220)).toBe(true)
      expect(byId(old, 'acc_toppanel_tall').elevation).toBe(2220 + leg)
      expect(byId(old, 'acc_toppanel_wall').elevation).toBe(elev + inc * 4)
      expect(byId(old, 'acc_toppanel_hood').elevation).toBe(elev + 850)
      expect(byId(old, 'acc_free_hood').elevation).toBe(elev)
      expect(byId(old, 'corner_diag').height).toBe(inc * 2)
      expect(byId(old, 'acc_filler_wall_50')).toMatchObject({ height: inc, elevation: elev })
    }
  })
})

describe('Demadera cabinets end to end', () => {
  const stamp = cabinetHeightStamp(DEMADERA)
  const wall = (h) => ({ ...stamp, category: 'wall', subtype: 'Standard', width: 600, depth: 300, height: h, wallHeight: h, elevation: 2550 - h, doorStyle: 'Handle' })

  it('puts the 1080 wall at 1470 with its top at 2550, and the 360 / 1260 tops on the same line', () => {
    expect(cabinetHeights(wall(1080))).toMatchObject({ bottom: 1470, top: 2550 })
    expect(cabinetHeights(wall(360))).toMatchObject({ bottom: 2190, top: 2550 })
    expect(cabinetHeights(wall(1260))).toMatchObject({ bottom: 1290, top: 2550 })
    expect(cabinetHeights({ ...stamp, category: 'tall', subtype: 'Pantry', height: 2420 }).top).toBe(2550)
  })

  it('cuts wall sides at each unit\'s own height and tall sides at 2420', () => {
    for (const h of [360, 1080, 1260]) {
      expect(calculateCabinet(cabinetConfig(wall(h))).panels.find(p => p.name === 'Side panel').width).toBe(h)
    }
    const tall = { ...stamp, category: 'tall', subtype: 'Pantry', width: 600, depth: 560, height: 2420, doorStyle: 'Handle' }
    expect(calculateCabinet(cabinetConfig(tall)).panels.find(p => p.name === 'Side panel').width).toBe(2420)
  })

  it('keeps a resized wall unit\'s top on the line unless it was hung by hand', () => {
    const room = projectHeightFields(DEMADERA)
    expect(wallResizeElevation(wall(1080), 720, room)).toBe(1830)
    expect(wallResizeElevation(wall(360), 540, room)).toBe(2010)
    expect(wallResizeElevation({ ...wall(1080), elevationEdited: true }, 720, room)).toBe(null)
    expect(wallResizeElevation({ ...wall(1080), elevation: 1400 }, 720, room)).toBe(null)
    expect(wallResizeElevation({ ...stamp, category: 'base', height: 740, elevation: 0 }, 700, room)).toBe(null)
    // Built-in rooms hang from a fixed bottom: resizing never moves the unit.
    const h720 = projectHeightFields(BUILTIN_HEIGHT_STANDARDS[0])
    expect(wallResizeElevation({ category: 'wall', height: 720, elevation: 1470 }, 360, h720)).toBe(null)
  })

  it('offers 185 / 370 / 555 drawer layouts on a 740 base', () => {
    const presets = buildZonePresets({ height: 740, drawerSmall: 185, drawerBig: 370 })
    expect(zoneHeights(presets, '4_drawers')).toBe('d185 d185 d185 d185')
    expect(zoneHeights(presets, '2_drawers')).toBe('d370 d370')
    expect(zoneHeights(presets, '1_small_drawer_1_door')).toBe('d185 d555')
    expect(zoneHeights(presets, '2_small_1_door')).toBe('d185 d185 d370')
    expect(zoneHeights(presets, '2_small_1_big_drawer')).toBe('d185 d185 d370')
    expect(zoneHeights(presets, '1_big_drawer')).toBe('d740')
    const drawers = { ...stamp, category: 'base', subtype: 'Drawers', width: 600, depth: 560, height: 740 }
    expect(zonePresetSpec(drawers)).toEqual({ height: 740, drawerSmall: 185, drawerBig: 370 })
    expect(resolveZonePreset(drawers).zones.map(z => z.h)).toEqual([185, 185, 185, 185])
  })

  it('cuts Gola 185 drawers like the other small drawers (15 mm short)', () => {
    const drawers = { ...stamp, category: 'base', subtype: 'Drawers', width: 600, depth: 560, height: 740, doorStyle: 'Gola' }
    const res = calculateCabinet(cabinetConfig(drawers))
    expect(res.drawerFronts.map(d => d.height)).toEqual([170, 170, 170, 170])
    // 185 is this cabinet's small drawer: same LEGRABOX class as a 180 on H720.
    const legra = { drawerSystem: 'LEGRABOX', drawerBoxConstruction: 'metal_sided' }
    const old = calculateCabinet(cabinetConfig({ category: 'base', subtype: 'Drawers', width: 600, depth: 560, height: 720, baseHeight: 720, doorStyle: 'Gola', ...legra }))
    const demadera = calculateCabinet(cabinetConfig({ ...drawers, ...legra }))
    expect(demadera.drawerFronts.map(d => d.runnerSize)).toEqual(old.drawerFronts.map(d => d.runnerSize))
  })

  it('splits a Gola tall door at the 740 base line (710 + 1677)', () => {
    const tall = { ...stamp, category: 'tall', subtype: 'Pantry', width: 600, depth: 560, height: 2420, doorStyle: 'Gola', doorCount: 2 }
    const heights = calculateCabinet(cabinetConfig(tall)).doors.map(d => d.height)
    expect(heights).toContain(710)
    expect(heights).toContain(2420 - 740 - 3)
  })
})

describe('saved rooms keep today\'s drawer layouts', () => {
  it('snaps an unstamped cabinet to H720 / H800 as before', () => {
    expect(zoneHeights(buildZonePresets(720), '1_small_drawer_1_door')).toBe('d180 d540')
    expect(zoneHeights(buildZonePresets(800), '1_small_drawer_1_door')).toBe('d200 d600')
    expect(zoneHeights(buildZonePresets(800), '2_small_1_door')).toBe('d200 d200 d400')
    expect(zonePresetSpec({ subtype: 'Drawers', height: 720, baseHeight: 720 })).toBe(720)
    expect(resolveZonePreset({ subtype: 'Drawers', height: 740, baseHeight: 740 }).zones.map(z => z.h)).toEqual([180, 180, 180, 180])
  })
})
