import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { AddPartCard, PartCard, PartsList, PlacementCard } from './BuilderPanels'
import { materialPatch, outlinePatch, partDims } from './builderOps'
import { boardMaterials, errorMessage } from './designApi'
import { evaluate, rectangleSource } from './editorOps'
import { mergePending, replacePart, withoutKeys } from './useFurnitureDesign'

const render = (el) => renderToString(<LanguageProvider>{el}</LanguageProvider>).replace(/<!-- -->/g, '')

const part = {
  id: 7, label: 'Headboard', width: '1200.00', height: '631.20', thickness: '18.00', material: 3, material_name: 'Oak 18',
  grain_direction: 'height', part_role: 'panel', excluded_from_bom: false,
  position: { x: 10, y: 0, z: 0 }, rotation: { x: 0, y: -90, z: 0 }, mirror: { x: false, y: false, z: false },
}
const materials = [
  { id: 3, sku: 'OAK18', name: 'Oak 18', material_type: 'carcass', board_thickness: 18 },
  { id: 4, sku: 'GL', name: 'Glass', material_type: 'glass' },
  { id: 5, sku: 'HDF', name: 'HDF', material_type: 'back', board_thickness: 3 },
]

describe('builder helpers', () => {
  it('formats the cut size', () => {
    expect(partDims(part)).toBe('1200 × 631.2 × 18')
  })

  it('keeps only board materials when there are any', () => {
    expect(boardMaterials(materials).map((m) => m.id)).toEqual([3, 5])
    expect(boardMaterials([{ id: 1, sku: 'X' }])).toEqual([{ id: 1, sku: 'X' }])
  })

  it('reads the first API error message', () => {
    expect(errorMessage({ outline_source: ['The outline crosses itself.'], outline_source_error: { code: 'self_intersecting' } }, 'x'))
      .toBe('The outline crosses itself.')
    expect(errorMessage({ detail: 'Room is locked.' }, 'x')).toBe('Room is locked.')
    expect(errorMessage({ position: { x: ['Not a number.'] } }, 'x')).toBe('Not a number.')
    expect(errorMessage(null, 'fallback')).toBe('fallback')
  })

  it('takes the thickness from the new material', () => {
    expect(materialPatch(materials, 5)).toEqual({
      local: { material: 5, thickness: 3, material_sku: 'HDF', material_name: 'HDF' },
      remote: { material: 5, thickness: 3 },
    })
    expect(materialPatch(materials, null).remote).toEqual({ material: null })
  })

  it('turns an editor result into a local and a saved patch', () => {
    const source = rectangleSource(800, 400)
    const result = evaluate(source)
    const patch = outlinePatch(part, result.source, result)
    expect(patch.local).toMatchObject({ width: 800, height: 400 })
    expect(patch.remote).toEqual({ outline_source: result.source })
    expect(outlinePatch(part, source, { ok: false })).toBeNull()
  })

  it('moves the part when the outline origin shifts', () => {
    const source = rectangleSource(800, 400)
    source.contour = source.contour.map((s) => ({ ...s, to: [s.to[0] - 50, s.to[1]] }))
    const result = evaluate(source)
    expect(result.shift).toEqual([50, 0])
    const patch = outlinePatch({ ...part, rotation: { x: 0, y: 0, z: 0 } }, result.source, result)
    expect(patch.remote.position).toEqual({ x: -40, y: 0, z: 0 })
  })

  it('merges pending saves per part', () => {
    const a = mergePending(new Map(), 1, { position: { x: 1 } })
    const b = mergePending(a, 1, { label: 'L' })
    expect(a.get(1)).toEqual({ position: { x: 1 } })
    expect(b.get(1)).toEqual({ position: { x: 1 }, label: 'L' })
    expect(withoutKeys({ a: 1, b: 2 }, ['a'])).toEqual({ b: 2 })
  })

  it('replaces one part across designs', () => {
    const designs = [{ id: 1, parts: [{ id: 7, label: 'A' }] }, { id: 2, parts: [{ id: 8, label: 'B' }] }]
    const next = replacePart(designs, 8, (p) => ({ ...p, label: 'C' }))
    expect(next[1].parts[0].label).toBe('C')
    expect(next[0]).toBe(designs[0])
  })
})

describe('builder panels', () => {
  it('lists parts with their sizes', () => {
    const html = render(<PartsList parts={[part]} selectedId={7} onSelect={() => {}} />)
    expect(html).toContain('Headboard')
    expect(html).toContain('1200 × 631.2 × 18 mm · Oak 18')
  })

  it('shows typed placement fields with 44 px targets', () => {
    const html = render(<PlacementCard part={part} parts={[part]} onChange={() => {}} gizmo="translate" setGizmo={() => {}} snap setSnap={() => {}} />)
    expect(html).toContain('data-testid="pos-x"')
    expect(html).toContain('value="10"')
    expect(html).toContain('data-testid="rot-y"')
    expect(html).toContain('value="-90"')
    expect(html).toContain('min-height:44px')
    expect(html).toContain('Snap to nearest part')
  })

  it('disables every field when the room is locked', () => {
    const html = render(<PartCard part={part} materials={materials} onChange={() => {}} onDelete={() => {}} readOnly />)
    expect(html).toContain('Cut size 1200 × 631.2 × 18 mm (bounding box)')
    expect(html).not.toContain('Delete part')
    expect((html.match(/disabled=""/g) || []).length).toBeGreaterThanOrEqual(5)
  })

  it('asks for a thickness only when the material has none', () => {
    const html = render(<AddPartCard materials={materials} onAdd={() => {}} />)
    expect(html).toContain('Thickness (mm)')
    expect(html).toContain('Add rectangle')
  })
})
