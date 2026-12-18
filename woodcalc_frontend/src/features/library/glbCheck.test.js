import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { checkSize, inspectGlb, MAX_FILE_BYTES, proportionWarnings, suggestedSize } from './glbCheck'

const glb = (name) => {
  const b = readFileSync(new URL(`../../../../woodcalc_backend/library/test_models/${name}`, import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
}
const rejected = (fn) => { try { fn() } catch (e) { return { code: e.code, message: e.message } } return null }

describe('GLB checks in the browser', () => {
  it('reads triangles and size like the server', () => {
    const r = inspectGlb(glb('fridge.glb'))
    expect(r.triangles).toBe(12)
    expect(r.bbox_m.map((v) => Math.round(v * 1e4) / 1e4)).toEqual([0.6, 0.85, 0.6])
    expect(r.warnings).toEqual([])
    expect(suggestedSize(r.bbox_m)).toEqual([600, 850, 600])
  })

  it('accepts embedded textures', () => {
    expect(inspectGlb(glb('vase.glb')).textures).toBe(1)
  })

  it('rejects broken files, missing textures and oversized files with the server messages', () => {
    expect(rejected(() => inspectGlb(glb('broken.glb')))).toMatchObject({ code: 'truncated' })
    expect(rejected(() => inspectGlb(glb('missing_texture.glb'))).message).toContain('wood.png')
    expect(rejected(() => inspectGlb(new TextEncoder().encode('{"asset":{}}').buffer)).code).toBe('not_glb')
    expect(rejected(() => checkSize(MAX_FILE_BYTES + 1)).message).toContain('The limit is 5.0 MB')
  })

  it('warns when the real size would stretch the model', () => {
    expect(proportionWarnings([0.6, 0.85, 0.6], 600, 850, 600)).toEqual([])
    expect(proportionWarnings([0.6, 0.85, 0.6], 600, 850, 900)[0].code).toBe('proportions')
  })

  it('guesses the unit of models not exported in metres', () => {
    expect(suggestedSize([60, 85, 60])).toEqual([600, 850, 600])
    expect(suggestedSize([600, 850, 600])).toEqual([600, 850, 600])
  })
})

describe('material names', () => {
  it('names unnamed materials by position like the server', () => {
    expect(inspectGlb(glb('fridge.glb')).materials).toEqual(['Material 1'])
  })
})
