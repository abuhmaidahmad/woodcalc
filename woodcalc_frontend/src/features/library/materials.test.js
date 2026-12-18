import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { effectiveLooks, glowMode, lightSlots, lookMaterial, lookProps, looksKey, materialFor, POINT_LIGHT_CAP, shouldGlow, slotName } from './materials'
import { centroid, groupByFile, LOD_DISTANCE_M, wantsLod } from './instancing'

const chair = (over = {}) => ({
  id: 'c1', snapshot: { category: 'chair', file: '/chair.glb', material_slots: [{ name: 'Fabric', preset: 'fabric', color: '#335577' }, { name: 'Legs', preset: '', color: '' }] }, ...over,
})

describe('material looks', () => {
  it('uses the library look unless the room item overrides it', () => {
    expect(effectiveLooks(chair())).toEqual({ Fabric: { preset: 'fabric', color: '#335577' } })
    expect(effectiveLooks(chair({ materials: { Fabric: { color: '#aa0000' }, Legs: { preset: 'chrome' } } }))).toEqual({
      Fabric: { preset: 'fabric', color: '#aa0000' }, Legs: { preset: 'chrome', color: '' },
    })
    expect(effectiveLooks(chair({ materials: { Gone: { preset: 'steel' } } }))).toEqual({ Fabric: { preset: 'fabric', color: '#335577' } })
  })

  it('names unnamed materials by their position', () => {
    expect(slotName({ name: '' }, 2)).toBe('Material 3')
    expect(slotName({ name: ' Seat ' }, 0)).toBe('Seat')
  })

  it('makes one cached physical material per look and leaves others untouched', () => {
    const fabric = new THREE.MeshStandardMaterial({ name: 'Fabric', color: '#ffffff', roughness: 0.5 })
    const legs = new THREE.MeshStandardMaterial({ name: 'Legs' })
    const a = materialFor(fabric, 0, chair(), 'standard', false)
    expect(a).not.toBe(fabric)
    expect(a.isMeshPhysicalMaterial).toBe(true)
    expect(a.sheen).toBe(1)
    expect('#' + a.color.getHexString()).toBe('#335577')
    expect(materialFor(fabric, 0, chair(), 'standard', false)).toBe(a)
    expect(materialFor(legs, 1, chair(), 'standard', false)).toBe(legs)
    expect(fabric.roughness).toBe(0.5)
  })

  it('swaps glass transmission for plain transparency on Low', () => {
    expect(lookProps({ preset: 'glass' }, 'realistic').transmission).toBe(1)
    const low = lookProps({ preset: 'glass' }, 'low')
    expect(low.transmission).toBeUndefined()
    expect(low.opacity).toBe(0.35)
    const textured = new THREE.MeshStandardMaterial({ map: new THREE.Texture() })
    expect(lookMaterial(textured, { look: { preset: 'glass' }, quality: 'realistic' }).map).toBe(null)
  })

  it('does not restyle unlit materials it cannot copy', () => {
    const basic = new THREE.MeshBasicMaterial()
    expect(lookMaterial(basic, { look: { preset: 'steel' } })).toBe(basic)
  })

  it('groups instances by file and look so a recoloured chair is drawn apart', () => {
    const a = chair({ id: 'a' }), b = chair({ id: 'b' }), c = chair({ id: 'c', materials: { Fabric: { color: '#000000' } } })
    const groups = groupByFile([a, b, c], (it) => looksKey(it))
    expect([...groups.values()].map((g) => g.map((i) => i.id))).toEqual([['a', 'b'], ['c']])
    expect([...groupByFile([a, b]).keys()]).toEqual(['/chair.glb'])
  })
})

describe('pendant glow and lights', () => {
  const pendant = (id, over = {}) => ({ id, snapshot: { category: 'light_pendant' }, x: 0, y: 0, z: 1500, ...over })

  it('lights bulb-like or emissive materials of a pendant only', () => {
    expect(shouldGlow({ name: 'Bulb glass', emissive: new THREE.Color(0) }, 0, { pendant: true })).toBe(true)
    expect(shouldGlow({ name: 'Shade', emissive: new THREE.Color('#ff0000') }, 0, { pendant: true })).toBe(true)
    expect(shouldGlow({ name: 'Shade', emissive: new THREE.Color(0) }, 0, { pendant: true })).toBe(false)
    expect(shouldGlow({ name: 'Bulb' }, 0, { pendant: false })).toBe(false)
    const lit = lookMaterial(new THREE.MeshStandardMaterial({ name: 'Bulb' }), { glow: true })
    expect(lit.emissiveIntensity).toBeGreaterThan(1)
  })

  it('lights the whole shade, softer, when the model has no bulb material', () => {
    const shade = { mesh: { material: new THREE.MeshStandardMaterial({ name: 'Shade' }) }, matIndex: 0 }
    const bulb = { mesh: { material: new THREE.MeshStandardMaterial({ name: 'Bulb' }) }, matIndex: 1 }
    expect(glowMode([shade, bulb], true)).toBe('bulb')
    expect(glowMode([shade], true)).toBe('shade')
    expect(glowMode([shade], false)).toBe(null)
    const p = pendant('p')
    expect(materialFor(shade.mesh.material, 0, p, 'standard', 'bulb')).toBe(shade.mesh.material)
    const soft = materialFor(shade.mesh.material, 0, p, 'standard', 'shade')
    const bright = materialFor(bulb.mesh.material, 1, p, 'standard', 'bulb')
    expect(soft.emissiveIntensity).toBeGreaterThan(0)
    expect(soft.emissiveIntensity).toBeLessThan(bright.emissiveIntensity)
  })

  it('caps real lights by quality and skips pendants switched off', () => {
    const items = ['p5', 'p1', 'p3', 'p2', 'p4'].map((id) => pendant(id))
    expect(lightSlots(items, 'low')).toEqual([])
    expect(lightSlots(items, 'standard').map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(lightSlots(items, 'realistic')).toHaveLength(POINT_LIGHT_CAP.realistic)
    expect(lightSlots([pendant('a', { lightOn: false }), pendant('b')], 'standard').map((p) => p.id)).toEqual(['b'])
    expect(lightSlots([{ id: 'x', snapshot: { category: 'chair' } }], 'realistic')).toEqual([])
  })
})

describe('level of detail', () => {
  it('switches to the low-detail copy far away, with a margin, and always on Low', () => {
    expect(wantsLod(LOD_DISTANCE_M - 1, false, 'standard')).toBe(false)
    expect(wantsLod(LOD_DISTANCE_M + 1, false, 'standard')).toBe(true)
    expect(wantsLod(LOD_DISTANCE_M + 0.2, false, 'standard')).toBe(false)
    expect(wantsLod(LOD_DISTANCE_M + 0.2, true, 'standard')).toBe(true)
    expect(wantsLod(1, false, 'low')).toBe(true)
  })

  it('finds the middle of a group in metres', () => {
    expect(centroid([{ x: 1000, y: 2000, z: 0 }, { x: 3000, y: 2000, z: 1000 }])).toEqual([2, 0.5, 2])
  })
})
