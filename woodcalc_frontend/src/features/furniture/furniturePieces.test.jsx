import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { customDesignPieces, cutSize, isIrregularOutline } from './furniturePieces'
import FurnitureCutList from './FurnitureCutList'
import { evaluate, rectangleSource } from './editorOps'
import { roomPieces } from '../rooms/roomPieces'
import { groupPieces } from '../kitchen_planner/machining/pieces'
import { partRows, piecesToGroups } from '../manufacturing/CuttingOptimizerModule'

const headSource = {
  ...rectangleSource(1200, 650),
  contour: [
    { type: 'line', to: [1200, 0] },
    { type: 'line', to: [1200, 650] },
    { type: 'arc', to: [0, 650], center: [600, 2090], clockwise: true },
    { type: 'line', to: [0, 0] },
  ],
  corner_treatments: [0, 1, 2, 3].map((vertex) => ({ vertex, type: 'round', size: 40 })),
  holes: [
    { type: 'slot', cx: 150, cy: 500, length: 120, width: 30 },
    { type: 'slot', cx: 1050, cy: 500, length: 120, width: 30 },
  ],
}
const headOutline = evaluate(headSource).outline
const shelfOutline = evaluate(rectangleSource(800, 300)).outline

const part = (extra) => ({
  id: 1, label: 'Headboard', material_sku: 'OAK18', material_name: 'Oak 18', thickness: '18.00',
  width: '1200.00', height: '631.20', outline: headOutline, edge_banding: {}, grain_direction: 'height',
  part_role: 'panel', excluded_from_bom: false, ...extra,
})

const room = {
  room_type: 'furniture', room_number: 3,
  custom_designs: [
    { id: 10, name: 'Bunk bed', parts: [
      part(),
      part({ id: 2, label: 'Shelf', part_role: 'shelf', width: '800.00', height: '300.00', outline: shelfOutline, grain_direction: 'width' }),
      part({ id: 3, label: 'Shelf', part_role: 'shelf', width: '800.00', height: '300.00', outline: shelfOutline, grain_direction: 'width' }),
      part({ id: 4, label: 'Star', part_role: 'decor', excluded_from_bom: true }),
    ] },
    { id: 11, name: 'Desk', parts: [part({ id: 5, label: 'Top', width: '1000.00', height: '500.00', outline: evaluate(rectangleSource(1000, 500)).outline, grain_direction: 'none', material_sku: null, material_name: null, thickness: '25.00' })] },
  ],
}

describe('irregular outlines', () => {
  it('treats only plain rectangles as regular', () => {
    expect(isIrregularOutline(shelfOutline, 800, 300)).toBe(false)
    expect(isIrregularOutline(headOutline, 1200, 631.2)).toBe(true)
    const holes = evaluate({ ...rectangleSource(800, 300), holes: [{ type: 'circle', cx: 100, cy: 100, diameter: 35 }] })
    expect(isIrregularOutline(holes.outline, 800, 300)).toBe(false)
    const notch = evaluate({ ...rectangleSource(800, 300), corner_treatments: [{ vertex: 0, type: 'chamfer', size: 20 }] })
    expect(isIrregularOutline(notch.outline, 800, 300)).toBe(true)
  })
})

describe('cut sizes', () => {
  it('cuts at the bounding box with the grain along the length', () => {
    expect(cutSize(part())).toEqual({ length: 631.2, width: 1200, thickness: 18, irregular: true, trim: 0, grainLocked: true })
    expect(cutSize(part({ grain_direction: 'width' }))).toMatchObject({ length: 1200, width: 631.2 })
    expect(cutSize(part({ grain_direction: 'none' }))).toMatchObject({ length: 1200, width: 631.2, grainLocked: false })
  })

  it('adds the trim allowance on each side of shaped parts only', () => {
    expect(cutSize(part(), 3)).toMatchObject({ length: 637.2, width: 1206 })
    expect(cutSize(part({ outline: shelfOutline, width: '800.00', height: '300.00' }), 3)).toMatchObject({ length: 300, width: 800 })
  })
})

describe('customDesignPieces', () => {
  const pieces = customDesignPieces({ order_number: 'WO-12' }, room)

  it('makes one piece per part, skipping parts left out of the BOM', () => {
    expect(pieces.map((p) => p.id)).toEqual(['WO-12-R3-F1-PN1', 'WO-12-R3-F1-SH1', 'WO-12-R3-F1-SH2', 'WO-12-R3-F2-PN1'])
    expect(pieces[0]).toMatchObject({
      label: 'Headboard', cabinet: 'Bunk bed', length: 631.2, width: 1200, thickness: 18, sku: 'OAK18',
      materialName: 'Oak 18', grainLocked: true, irregular: true, kind: 'carcass', finishedWidth: 1200, finishedHeight: 631.2,
      edgeBanding: { T: 'None', B: 'None', L: 'None', R: 'None' }, errors: [],
    })
    expect(pieces[3]).toMatchObject({ materialName: 'Board 25mm', sku: null, grainLocked: false, irregular: false })
  })

  it('is added to the room pieces and to the optimizer groups', () => {
    expect(roomPieces({ order_number: 'WO-12' }, room, { trimAllowance: 0 })).toEqual(pieces)
    const groups = piecesToGroups(pieces, 'all')
    const oak = groups.find((g) => g.sku === 'OAK18')
    expect(oak.parts[0]).toMatchObject({ label: 'Headboard', width: '631.2', height: '1200', grain_locked: true, irregular: true, piece_id: 'WO-12-R3-F1-PN1' })
    expect(oak.parts[1].irregular).toBeUndefined()
    const rows = partRows(oak.parts)
    expect(rows.map((r) => [r.label, r.ids.length, !!r.irregular])).toEqual([['Headboard', 1, true], ['Shelf', 2, false]])
    expect(groupPieces(pieces).map((g) => [g.label, g.quantity, !!g.irregular])).toEqual([['Headboard', 1, true], ['Shelf', 2, false], ['Top', 1, false]])
  })

  it('leaves kitchen and wardrobe rooms without designs unchanged', () => {
    expect(roomPieces({ order_number: 'WO1' }, { room_type: 'kitchen', planner_data: { cabinets: [] } })).toEqual([])
    expect(customDesignPieces({}, { room_type: 'kitchen' })).toEqual([])
  })
})

describe('FurnitureCutList', () => {
  it('shows finished and cut sizes and flags shaped parts', () => {
    const pieces = customDesignPieces({ order_number: 'WO-12' }, room, { trimAllowance: 2 })
    const html = renderToString(<LanguageProvider><FurnitureCutList pieces={pieces} trimAllowance={2} excludedCount={1} /></LanguageProvider>).replace(/<!-- -->/g, '')
    expect(html).toContain('1200 × 631.2')
    expect(html).toContain('635.2 × 1204 × 18')
    expect(html).toContain('Shaped, never rotated')
    expect(html).toContain('trim allowance of 2 mm per side')
    expect(html).toContain('1 part(s) left out')
    expect(html).not.toContain('data-piece-dxf')
  })

  it('offers a DXF per part and a ZIP per design when downloads are wired', () => {
    const pieces = customDesignPieces(null, room)
    const noop = () => {}
    const html = renderToString(<LanguageProvider><FurnitureCutList pieces={pieces} dxfMode="polyline" onPieceDxf={noop} onDesignDxf={noop} /></LanguageProvider>).replace(/<!-- -->/g, '')
    expect(html.match(/data-piece-dxf=/g)).toHaveLength(pieces.length)
    expect(html).toContain('data-design-dxf="F1"')
    expect(html).toContain('data-design-dxf="F2"')
    expect(html).toContain('DXF (ZIP): Bunk bed')
    expect(html).toContain('DXF outlines: one closed polyline')
  })

  it('shows the groove count and total groove length per part', () => {
    const flutes = { id: 'a1', type: 'flute_array', profile: 'v', angle: 90, depth: 3, spacing: 30, direction: 'vertical' }
    const grooved = { ...room, custom_designs: [{ ...room.custom_designs[1], parts: [part({ id: 5, label: 'Top', width: '1000.00', height: '500.00', outline: evaluate(rectangleSource(1000, 500)).outline, grain_direction: 'none', thickness: '25.00', features: [flutes] })] }] }
    const pieces = customDesignPieces(null, grooved)
    expect(pieces[0]).toMatchObject({ grooveCount: 33, grooveLength: 16500, errors: [] })
    const html = renderToString(<LanguageProvider><FurnitureCutList pieces={[...pieces, ...customDesignPieces(null, room).slice(0, 1)]} /></LanguageProvider>).replace(/<!-- -->/g, '')
    expect(html).toContain('<th')
    expect(html).toContain('>Grooves</th>')
    expect(html).toContain('data-grooves="33"')
    expect(html).toContain('33 · 16500 mm')
    expect(html).toContain('data-grooves="0"')
  })

  it('shows a groove problem on the part row', () => {
    const bad = { id: 'a1', type: 'flute_array', profile: 'v', angle: 90, depth: 30, spacing: 30, direction: 'vertical' }
    const pieces = customDesignPieces(null, { ...room, custom_designs: [{ id: 10, name: 'Bunk bed', parts: [part({ features: [bad] })] }] })
    const html = renderToString(<LanguageProvider><FurnitureCutList pieces={pieces} /></LanguageProvider>).replace(/<!-- -->/g, '')
    expect(html).toContain('Groove array 1: depth 30 mm must be less than the part thickness 18 mm.')
  })
})
