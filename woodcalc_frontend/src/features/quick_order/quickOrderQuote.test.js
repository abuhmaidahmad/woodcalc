import { describe, it, expect } from 'vitest'
import { quoteOrder, validateOrder, draftIssues, engineContext, bomCost } from './quickOrderQuote'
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

  it('refuses empty and zero sizes and a quantity under 1, on the field', () => {
    const one = (fields) => validateOrder(withLine(fields), engineContext(INPUTS))
    expect(one({ width: '' })).toEqual([{ code: 'size_required', line: 9, field: 'width', params: { dim: 'width' } }])
    expect(one({ width: 0 })).toEqual([{ code: 'size_required', line: 9, field: 'width', params: { dim: 'width' } }])
    expect(one({ height: null })).toEqual([{ code: 'size_required', line: 9, field: 'height', params: { dim: 'height' } }])
    expect(one({ depth: '0' })).toEqual([{ code: 'size_required', line: 9, field: 'depth', params: { dim: 'depth' } }])
    expect(one({ qty: 0 })).toEqual([{ code: 'qty_range', line: 9, field: 'qty', params: { min: 1, max: 500 } }])
    expect(one({ qty: '' }).map(i => i.code)).toEqual(['qty_range'])
    expect(one({ qty: 1.5 }).map(i => i.code)).toEqual(['qty_range'])
  })

  it('refuses sizes outside the range for the cabinet type, and says the range', () => {
    const one = (fields) => validateOrder(withLine(fields), engineContext(INPUTS))
    expect(one({ width: 60 })).toEqual([{ code: 'size_range', line: 9, field: 'width', params: { dim: 'width', min: 100, max: 1500 } }])
    expect(one({ width: 6000 })[0].params).toEqual({ dim: 'width', min: 100, max: 1500 })
    expect(one({ height: 2200 })[0]).toMatchObject({ code: 'size_range', field: 'height', params: { min: 300, max: 1000 } })
    // A tall cabinet has its own range.
    expect(codes(withLine({ category: 'tall', subtype: 'Pantry', height: 2200, options: { templateId: 'tall_pantry_600' }, hinge_side: 'right' }))).toEqual([])
    expect(one({ width: 100 })).toEqual([])
    expect(one({ width: 1500 })).toEqual([])
  })

  it('says a missing order material once, not again on each line using it', () => {
    const list = validateOrder({ ...ORDER, front_material: null }, engineContext(INPUTS))
    expect(list.map(i => i.code)).toEqual(['no_front'])
  })

  it('checks the order header with the field to mark', () => {
    const fields = validateOrder({ ...ORDER, client: null, carcass_material: null, front_material: null }, engineContext(INPUTS)).filter(i => i.line == null).map(i => i.field)
    expect(fields).toEqual(['client', 'carcass_material', 'front_material'])
  })

  it('a draft can be saved with no hinge or materials yet, but not with a bad size or no customer', () => {
    expect(draftIssues({ ...ORDER, carcass_material: null, lines: [line(1, { hinge_side: '', options: { templateId: 'base_std_600' } })] })).toEqual([])
    expect(draftIssues({ ...ORDER, client: null }).map(i => i.code)).toEqual(['no_client'])
    expect(draftIssues(withLine({ width: '' })).map(i => i.code)).toEqual(['size_required'])
  })

  it('needs a hinge side on single-door cabinets only', () => {
    expect(validateOrder(withLine({ hinge_side: '' }), engineContext(INPUTS))).toEqual([{ code: 'no_hinge', line: 9, field: 'hinge' }])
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

describe('blind corner checks before sending', () => {
  const blind = (options) => ({ ...ORDER, lines: [line(9, { category: 'corner', subtype: 'Blind', width: 1200, options: { templateId: 'base_blind_1200', ...options } })] })
  const issues = (options) => validateOrder(blind(options), engineContext(INPUTS))

  it('needs the blind side chosen (no default)', () => {
    expect(issues({})).toEqual([{ code: 'no_blind_side', line: 9, field: 'blindSide' }])
    expect(issues({ blindSide: 'left' })).toEqual([])
    expect(issues({ blindSide: 'right' })).toEqual([])
  })

  it('takes a blind width that leaves the door at least 100 mm', () => {
    expect(issues({ blindSide: 'left', blindWidth: 700 })).toEqual([])
    const bad = { code: 'bad_blind_width', line: 9, field: 'blindWidth', params: { min: 200, max: 1097 } }
    expect(issues({ blindSide: 'left', blindWidth: 1150 })).toEqual([bad])
    expect(issues({ blindSide: 'left', blindWidth: 100 })).toEqual([bad])
    expect(issues({ blindSide: 'left', blindWidth: -5 })).toEqual([bad])
  })
})
