import { describe, expect, it } from 'vitest'
import { DEFAULT_PART_COLOR, partFinish } from './partLook'

describe('part look', () => {
  it('uses the material texture and its real size', () => {
    const map = { OAK18: { sku: 'OAK18', fallback_hex: '#b08850', texture_image: 'https://x/oak.jpg', texture_physical_width_mm: 1300, texture_physical_height_mm: 2800, finish: 'wood' } }
    expect(partFinish({ material_sku: 'OAK18' }, map)).toMatchObject({ hex: '#b08850', imageUrl: 'https://x/oak.jpg', physW: 1300, physH: 2800, finish: 'wood' })
  })

  it('falls back to a plain colour without a material', () => {
    expect(partFinish({ material_sku: null }, {})).toEqual({ hex: DEFAULT_PART_COLOR, imageUrl: null })
    expect(partFinish({ material_sku: 'MISSING' }, {})).toEqual({ hex: DEFAULT_PART_COLOR, imageUrl: null })
  })

  it('the 3D modules compile and export their components', async () => {
    const scene = await import('./DesignScene')
    const part = await import('./DesignPart3D')
    expect(typeof scene.default).toBe('function')
    expect(typeof part.default).toBe('function')
  })
})
