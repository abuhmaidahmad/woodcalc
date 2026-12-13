import { describe, expect, it } from 'vitest'
import { kitchenUnitPanels } from './kitchenPanels'
import { closetUnitPanels } from './closetPanels'
import { defaultDesign } from '../wardrobe/wardrobeEngine'
import { normalizeStandard } from '../wardrobe/wardrobeStandard'
import { cleanOverride } from './panelOverrides'
import { applyPreset, availablePresets, FLUTE_ID, PRESETS, VGROOVE_ID } from './presets'

const vanity = { id: 1, type: 'base', category: 'base', subtype: 'Drawers', width: 600, height: 720, depth: 560, drawers: 3 }
const island = { id: 2, type: 'base', category: 'base', subtype: 'Island', width: 1200, height: 720, depth: 900, doors: 2 }
const std = normalizeStandard(null)

describe('unit presets', () => {
  it('lists presets that fit the unit', () => {
    expect(availablePresets(kitchenUnitPanels(vanity), { cab: vanity })).toEqual(['roundedEnd', 'floatingVanity', 'flutedIslandSide'])
    expect(availablePresets(kitchenUnitPanels({ ...vanity, category: 'wall', type: 'wall' }), { cab: { ...vanity, category: 'wall' } })).not.toContain('floatingVanity')
    expect(availablePresets(closetUnitPanels(defaultDesign(std), std), { scope: 'closet' })).toEqual(['groovedDoor'])
    expect(availablePresets([], { cab: vanity })).toEqual([])
  })

  it('rounds the front corners of the end panel and makes the fronts follow', () => {
    const panels = kitchenUnitPanels(vanity)
    const r = applyPreset('roundedEnd', { panels, overrides: null, params: { side: 'right', radius: 40 } })
    expect(r.error).toBeNull()
    expect(r.overrides['side-right'].source.corner_treatments).toEqual([{ vertex: 0, type: 'round', size: 40 }, { vertex: 3, type: 'round', size: 40 }])
    const followers = Object.keys(r.overrides).filter((k) => r.overrides[k].follows === 'side-right')
    expect(followers.length).toBeGreaterThan(0)
    expect(r.roles).toEqual(['side-right', ...followers])
    const left = applyPreset('roundedEnd', { panels, overrides: null, params: { side: 'left', radius: 40 } })
    expect(left.overrides['side-left'].source.corner_treatments.map((c) => c.vertex)).toEqual([1, 2])
  })

  it('writes ordinary overrides that clean to themselves', () => {
    const panels = kitchenUnitPanels(vanity)
    const r = applyPreset('roundedEnd', { panels, overrides: null, params: { side: 'right', radius: 40 } })
    Object.entries(r.overrides).forEach(([role, ov]) => {
      expect(cleanOverride(ov, role)).toEqual(ov)
    })
  })

  it('keeps edits already on the side', () => {
    const panels = kitchenUnitPanels(island)
    const fluted = applyPreset('flutedIslandSide', { panels, overrides: null, params: { side: 'right' } })
    const both = applyPreset('roundedEnd', { panels, overrides: fluted.overrides, params: { side: 'right', radius: 30 } })
    expect(both.overrides['side-right'].features.map((f) => f.id)).toEqual([FLUTE_ID])
    expect(both.overrides['side-right'].source.corner_treatments).toHaveLength(2)
  })

  it('puts a groove array on the island end at the chosen pitch', () => {
    const panels = kitchenUnitPanels(island)
    const r = applyPreset('flutedIslandSide', { panels, overrides: null, params: { side: 'left', pitch: 40, width: 14, depth: 5 } })
    expect(r.error).toBeNull()
    const f = r.overrides['side-left'].features[0]
    expect(f).toMatchObject({ id: FLUTE_ID, type: 'flute_array', profile: 'round', spacing: 40, width: 14, depth: 5, direction: 'vertical' })
    const again = applyPreset('flutedIslandSide', { panels, overrides: r.overrides, params: { side: 'left', pitch: 20, width: 10, depth: 5 } })
    expect(again.overrides['side-left'].features).toHaveLength(1)
    expect(again.overrides['side-left'].features[0].spacing).toBe(20)
  })

  it('refuses values that cannot be cut and changes nothing', () => {
    const panels = kitchenUnitPanels(island)
    expect(applyPreset('flutedIslandSide', { panels, overrides: null, params: { side: 'left', depth: 30 } }).error.code).toBe('invalid')
    expect(applyPreset('flutedIslandSide', { panels, overrides: null, params: { side: 'left', pitch: 0 } }).error.code).toBe('bad_value')
    expect(applyPreset('roundedEnd', { panels, overrides: null, params: { side: 'right', radius: 5000 } }).error.code).toBe('invalid')
  })

  it('grooves every closet door with a V-groove array, 30 mm by default', () => {
    const design = defaultDesign(std)
    const panels = closetUnitPanels(design, std)
    const doors = panels.filter((p) => p.name === 'Door')
    const r = applyPreset('groovedDoor', { panels, overrides: null, params: {} })
    expect(PRESETS.groovedDoor.defaults.pitch).toBe(30)
    expect(r.error).toBeNull()
    expect(r.roles).toEqual(doors.map((d) => d.role))
    doors.forEach((d) => expect(r.overrides[d.role].features[0]).toMatchObject({ id: VGROOVE_ID, profile: 'v', angle: 90, spacing: 30, depth: 3 }))
  })

  it('makes a floating vanity: floating at 300 mm, rounded end and LED strip on', () => {
    const panels = kitchenUnitPanels(vanity)
    const r = applyPreset('floatingVanity', { cab: vanity, panels, overrides: null, params: {} })
    expect(r.error).toBeNull()
    expect(r.cab).toMatchObject({ floating: true, elevation: 300, ledStripUnder: true })
    expect(r.cab.panelOverrides['side-right'].source.corner_treatments).toHaveLength(2)
    expect(applyPreset('floatingVanity', { cab: { ...vanity, category: 'wall' }, panels, overrides: null, params: {} }).error.code).toBe('no_float')
  })
})

describe('preset list', () => {
  it('shows one button per preset, large enough to tap, and nothing when read only', async () => {
    const React = (await import('react')).default
    const { renderToString } = await import('react-dom/server')
    const { LanguageProvider } = await import('../../i18n/LanguageContext')
    const PresetList = (await import('./PresetList')).default
    const panels = kitchenUnitPanels(vanity)
    const presets = availablePresets(panels, { cab: vanity })
    const html = (readOnly) => renderToString(React.createElement(LanguageProvider, null, React.createElement(PresetList, { presets, panels, onApply: () => ({}), readOnly })))
    const out = html(false)
    presets.forEach((id) => expect(out).toContain(`data-preset="${id}"`))
    expect(out).toContain('min-height:44px')
    expect(html(true)).toBe('')
  })
})

describe('presets and drilling', () => {
  it('refuses a radius that would cut away a hole on the side and keeps the edits as they were', () => {
    const panels = kitchenUnitPanels(vanity)
    const r = applyPreset('roundedEnd', { cab: vanity, panels, overrides: null, params: { side: 'right', radius: 80 } })
    expect(r.error).toEqual({ code: 'cuts_machining', role: 'side-right' })
    expect(r.overrides).toBeNull()
    expect(applyPreset('roundedEnd', { cab: vanity, panels, overrides: null, params: { side: 'right', radius: 60 } }).error).toBeNull()
  })
})
