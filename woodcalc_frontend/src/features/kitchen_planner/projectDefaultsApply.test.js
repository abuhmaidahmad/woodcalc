import { describe, it, expect } from 'vitest'
import { diffProjectDefaults, planProjectDefaultsApply, applyProjectDefaults, backfillOverrideFlags } from './projectDefaultsApply'

const OAK = { frontColor: '#B08A5E', frontFinish: 'wood', frontMaterialCode: 'H1180_ST37', frontMaterialThickness: 18 }
const VISON = { frontColor: '#C9C2B8', frontMaterial: 'gloss', frontMaterialCode: '623', frontMaterialName: 'HG Vison 623', frontMaterialThickness: 18 }

const prevDefaults = {
  baseHeight: 720, doorStyle: 'Handle', golaColor: 'black', handlePos: 'bottom',
  carcassColor: '#F5F0E8', carcassMaterial: 'matt', carcassMaterialCode: null,
  ...OAK, drawerSystem: 'Local Bearing', drawerBoxConstruction: 'wood_box', skirtingMaterial: 'match_countertop',
}

// A room with mixed fronts, as loaded (no flags yet -> backfill).
const loadRoom = () => backfillOverrideFlags([
  { id: 1, category: 'base', height: 720, frontColor: OAK.frontColor, frontMaterial: 'wood', frontMaterialCode: 'H1180_ST37', carcassColor: '#F5F0E8', doorStyle: 'Handle' },
  { id: 2, category: 'wall', height: 720, ...VISON, carcassColor: '#F5F0E8', doorStyle: 'Handle' },
  { id: 3, category: 'wall', height: 720, ...VISON, carcassColor: '#F5F0E8', doorStyle: 'Handle' },
  { id: 4, category: 'accessory', subtype: 'Side Panel', ...VISON, carcassColor: '#F5F0E8' },
  { id: 5, category: 'base', height: 720, frontColor: OAK.frontColor, frontMaterialCode: 'H1180_ST37', carcassColor: '#F5F0E8', drawerSystem: 'Blum', drawerSystemOverridden: true },
], prevDefaults)

const plywood = { carcassColor: '#FFFFFF', carcassMaterial: 'wood', carcassMaterialCode: 'wh.pw.18', carcassMaterialName: 'white plywood', carcassTextureUrl: null }

describe('backfillOverrideFlags', () => {
  it('marks cabinets whose front differs from the default as overridden', () => {
    const cabs = loadRoom()
    expect(cabs.map(c => !!c.frontOverridden)).toEqual([false, true, true, true, false])
    expect(cabs.some(c => c.carcassOverridden)).toBe(false)
  })
  it('leaves explicit flags alone and is a no-op without defaults', () => {
    const c = [{ id: 1, frontMaterialCode: 'X', frontOverridden: false }]
    expect(backfillOverrideFlags(c, prevDefaults)[0].frontOverridden).toBe(false)
    expect(backfillOverrideFlags(c, null)).toBe(c)
  })
})

describe('carcass-only change', () => {
  const next = { ...prevDefaults, ...plywood }
  it('diff contains only the carcass group', () => {
    const d = diffProjectDefaults(prevDefaults, next)
    expect(d).toMatchObject({ carcass: true, front: false, doorStyle: false, drawer: false, baseHeight: false, handlePos: false, golaColor: false, skirtingMaterial: false })
  })
  it('writes plywood carcass to all cabinets and leaves every front untouched', () => {
    const before = loadRoom()
    const after = applyProjectDefaults(prevDefaults, next, before)
    for (const [i, c] of after.entries()) {
      expect(c.carcassMaterialCode).toBe('wh.pw.18')
      expect(c.carcassMaterialName).toBe('white plywood')
      for (const k of ['frontColor', 'frontMaterial', 'frontMaterialCode', 'frontMaterialName', 'frontMaterialThickness', 'frontTextureUrl', 'doorStyle', 'golaColor', 'handlePosition', 'drawerSystem']) {
        expect(c[k]).toEqual(before[i][k])
      }
    }
    expect(after[1].frontMaterialCode).toBe('623')
  })
  it('plan reports carcass count and no front change', () => {
    const p = planProjectDefaultsApply(prevDefaults, next, loadRoom())
    expect(p).toMatchObject({ total: 5, carcassCount: 5, frontCount: 0 })
  })
  it('does not see missing old fields as changes', () => {
    const sparse = { baseHeight: 720, doorStyle: 'Handle', carcassColor: '#F5F0E8', frontColor: '#FFFFFF' }
    const filled = { ...sparse, golaColor: 'black', handlePos: 'bottom', carcassMaterial: 'matt', frontFinish: 'matt', frontMaterialThickness: 18, drawerSystem: 'Local Bearing', drawerBoxConstruction: 'wood_box', skirtingMaterial: 'match_countertop', carcassMaterialCode: null }
    expect(Object.values(diffProjectDefaults(sparse, filled)).some(Boolean)).toBe(false)
  })
})

describe('front default change', () => {
  const white = { frontColor: '#FFFFFF', frontFinish: 'matt', frontMaterialCode: 'W980', frontMaterialName: 'Platinum White', frontTextureUrl: 'w.jpg', frontMaterialThickness: 18 }
  const next = { ...prevDefaults, ...white }
  it('only non-overridden cabinets get the new front', () => {
    const after = applyProjectDefaults(prevDefaults, next, loadRoom())
    expect(after.map(c => c.frontMaterialCode)).toEqual(['W980', '623', '623', '623', 'W980'])
    expect(after[0]).toMatchObject({ frontMaterial: 'matt', frontMaterialName: 'Platinum White', frontTextureUrl: 'w.jpg' })
    expect(after[4].drawerSystem).toBe('Blum')
  })
  it('resetFronts applies to all and clears the flag', () => {
    const after = applyProjectDefaults(prevDefaults, next, loadRoom(), { resetFronts: true })
    expect(after.every(c => c.frontMaterialCode === 'W980' && c.frontOverridden === false)).toBe(true)
    expect(planProjectDefaultsApply(prevDefaults, next, loadRoom(), { resetFronts: true }).frontCount).toBe(5)
  })
  it('plan counts kept custom fronts', () => {
    expect(planProjectDefaultsApply(prevDefaults, next, loadRoom())).toMatchObject({ frontCount: 2, frontKeptCount: 3 })
  })
})

describe('other fields', () => {
  it('carcass override is respected', () => {
    const cabs = [{ id: 1, carcassMaterialCode: 'grey', carcassOverridden: true }, { id: 2 }]
    const after = applyProjectDefaults(prevDefaults, { ...prevDefaults, ...plywood }, cabs)
    expect(after.map(c => c.carcassMaterialCode)).toEqual(['grey', 'wh.pw.18'])
  })
  it('base height change resizes base cabinets only; unchanged leaves heights alone', () => {
    const cabs = [{ id: 1, category: 'base', height: 700 }, { id: 2, category: 'wall', height: 720 }]
    const same = applyProjectDefaults(prevDefaults, { ...prevDefaults }, cabs)
    expect(same.map(c => c.height)).toEqual([700, 720])
    const changed = applyProjectDefaults(prevDefaults, { ...prevDefaults, baseHeight: 800 }, cabs)
    expect(changed.map(c => [c.height, c.baseHeight])).toEqual([[800, 800], [720, 800]])
  })
  it('door style / handle position only written when changed', () => {
    const cabs = [{ id: 1, doorStyle: 'Push', handlePosition: 'top' }]
    expect(applyProjectDefaults(prevDefaults, { ...prevDefaults, ...plywood }, cabs)[0]).toMatchObject({ doorStyle: 'Push', handlePosition: 'top' })
    expect(applyProjectDefaults(prevDefaults, { ...prevDefaults, handlePos: 'top', doorStyle: 'Gola' }, cabs)[0]).toMatchObject({ doorStyle: 'Gola', handlePosition: 'top', handlePos: 'top' })
  })
})
