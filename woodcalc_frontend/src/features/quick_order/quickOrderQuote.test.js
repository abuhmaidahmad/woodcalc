import { describe, it, expect } from 'vitest'
import { quoteOrder, validateOrder, engineContext, bomCost } from './quickOrderQuote'
import { hasCatalogPrice } from '../kitchen_planner/pricingEngine'
import { INPUTS, ORDER, line } from './quoteFixtures'
import { roomPieces } from '../rooms/roomPieces'
import { cncExport, pieceDxf } from '../kitchen_planner/machining/cncExport'

const codes = (order) => validateOrder(order, engineContext(INPUTS)).map(i => i.code)
const withLine = (fields) => ({ ...ORDER, lines: [line(9, { options: { templateId: 'base_std_600' }, hinge_side: 'left', ...fields })] })

describe('Quick Order send validation', () => {
  it('passes a complete order', () => {
    expect(codes(ORDER)).toEqual([])
  })

  it('needs a client, lines and resolved materials', () => {
    expect(codes({ ...ORDER, client: null })).toContain('no_client')
    expect(codes({ ...ORDER, lines: [] })).toContain('no_lines')
    expect(codes({ ...ORDER, front_material: null })).toContain('no_front')
    expect(codes({ ...ORDER, carcass_material: 999 })).toContain('no_carcass')
    expect(codes({ ...ORDER, countertop_material: null })).toContain('no_countertop')
    expect(codes({ ...ORDER, countertop_material: null, countertop_meters: '0' })).not.toContain('no_countertop')
    expect(codes(withLine({ front_material: 999 }))).toContain('unknown_material')
  })

  it('catches zero sizes, including a typed 0 the catalog would hide', () => {
    expect(codes(withLine({ width: 0 }))).toEqual(['zero_size'])
    expect(codes(withLine({ height: 0 }))).toEqual(['zero_size'])
    expect(codes(withLine({ depth: '0' }))).toEqual(['zero_size'])
    expect(codes(withLine({ qty: 0 }))).toEqual(['zero_size'])
    expect(codes(withLine({ height: null, depth: '' }))).toEqual([])
  })

  it('needs a hinge side on single-door cabinets only', () => {
    expect(validateOrder(withLine({ hinge_side: '' }), engineContext(INPUTS))).toEqual([{ code: 'no_hinge', line: 9 }])
    expect(codes(withLine({ hinge_side: '', width: 800, options: { templateId: 'base_std_800' } }))).toEqual([])
    expect(codes(withLine({ hinge_side: '', subtype: 'Drawers', options: { templateId: 'base_drw_600' } }))).toEqual([])
  })
})

describe('Quick Order quote', () => {
  it('freezes the pieces of every cabinet with work order IDs', () => {
    const q = quoteOrder(ORDER, INPUTS, { woNumber: 'WO7' })
    expect(q.cabinetCount).toBe(5)
    expect(q.pieces.every(p => p.id.startsWith('WO7-R0-'))).toBe(true)
    expect(new Set(q.pieces.map(p => p.id)).size).toBe(q.pieces.length)
    expect(new Set(q.pieces.map(p => p.qoLine))).toEqual(new Set([1, 2, 3, 4]))
  })

  it('prices accessories from the catalog, not the saved snapshot', () => {
    const tampered = { ...ORDER, lines: ORDER.lines.map(l => (l.id === 1 ? { ...l, accessories: [{ accessory: 31, qty: 1, spec: { name: 'x', price: '0' } }] } : l)) }
    expect(quoteOrder(tampered, INPUTS).price).toBe(quoteOrder(ORDER, INPUTS).price)
  })

  it('costs BOM pieces by area, rate, waste and overhead', () => {
    const piece = { length: 1000, width: 500, sku: 'WHT', kind: 'carcass', name: 'Shelf' }
    // 0.5 m² × 24 / (2.44 × 1.22) per m² × 1.20 waste × 1.05 overhead
    expect(bomCost([piece], INPUTS, {})).toBeCloseTo(0.5 * 24 / (2.44 * 1.22) * 1.2 * 1.05, 2)
    expect(bomCost([piece, piece], INPUTS, {})).toBeCloseTo(2 * bomCost([piece], INPUTS, {}), 1)
  })
})

describe('factory-edited BOM downstream', () => {
  const { pieces } = quoteOrder(ORDER, INPUTS, { woNumber: 'WO7' })
  const door = pieces.find(p => p.name === 'Door')
  // What manufacturing/bom_edit.py stores after a resize: new size, machining dropped.
  const edited = pieces.map(p => (p.id === door.id ? { ...p, length: 999, part: null, edited: true } : p))
  const wo = { id: 1, order_number: 'WO7', source: 'quick_order', bom_pieces: [...edited, { ...edited[0], id: 'WO7-R0-ADD-1', edited: true }] }

  it('is what the optimizer and labels load', () => {
    const loaded = roomPieces(wo, null)
    expect(loaded).toHaveLength(pieces.length + 1)
    expect(loaded.find(p => p.id === door.id).length).toBe(999)
    expect(loaded.some(p => p.id === 'WO7-R0-ADD-1')).toBe(true)
  })

  it('is what the DXF export cuts, at the new size', () => {
    const { files } = cncExport(wo, null)
    expect(files.map(f => f.name)).toContain(`${door.id}.dxf`)
    expect(pieceDxf(loaded(door.id))).toContain('999')
    function loaded(id) { return roomPieces(wo, null).find(p => p.id === id) }
  })
})

describe('materials with no price of their own', () => {
  const withGrey = (grey, order = ORDER) => ({
    inputs: { ...INPUTS, materials: INPUTS.materials.map(m => (m.sku === 'GRY' ? { ...m, ...grey } : m)) },
    order: { ...order, lines: order.lines.map(l => (l.id === 1 ? { ...l, front_material: 14 } : l)) },
  })

  it('lists none for a fully priced order', () => {
    expect(quoteOrder(ORDER, INPUTS).unpriced).toEqual([])
  })

  it('lists a cut material with no price, once', () => {
    const { inputs, order } = withGrey({ price_per_board: null })
    expect(quoteOrder(order, inputs).unpriced).toEqual([{ id: 14, sku: 'GRY', name: 'Grey' }])
  })

  it('treats a per-board price with no board size as no price', () => {
    expect(hasCatalogPrice({ sku: 'A', price_per_board: '40', price_unit: 'board', board_width: 2800, board_height: 2070 })).toBe(true)
    expect(hasCatalogPrice({ sku: 'A', price_per_board: '40', price_unit: 'board', board_width: null, board_height: 2070 })).toBe(false)
    expect(hasCatalogPrice({ sku: 'A', price_per_board: '0', price_unit: 'board', board_width: 2800, board_height: 2070 })).toBe(false)
    expect(hasCatalogPrice({ sku: 'A', price_per_board: '120', price_unit: 'lm' })).toBe(true)
    const { inputs, order } = withGrey({ board_width: null })
    expect(quoteOrder(order, inputs).unpriced.map(m => m.sku)).toEqual(['GRY'])
  })

  it('counts the countertop only when it has meters', () => {
    const inputs = { ...INPUTS, materials: INPUTS.materials.map(m => (m.sku === 'QTZ' ? { ...m, price_per_board: null } : m)) }
    expect(quoteOrder(ORDER, inputs).unpriced.map(m => m.sku)).toEqual(['QTZ'])
    expect(quoteOrder({ ...ORDER, countertop_meters: '0' }, inputs).unpriced).toEqual([])
  })
})
