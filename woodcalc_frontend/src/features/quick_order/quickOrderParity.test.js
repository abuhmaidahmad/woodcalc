import { describe, it, expect } from 'vitest'
import { buildLibrary } from '../kitchen_planner/CabinetCatalog'
import { newPlannerCabinet } from '../kitchen_planner/newCabinet'
import { BUILTIN_HEIGHT_STANDARDS, projectHeightFields } from '../kitchen_planner/heights'
import { libraryMaterial, frontThickness } from '../kitchen_planner/libraryMaterial'
import { calculateCabinet, cabinetConfig, hasSingleDoorWidth, withRoomBackPanel } from '../kitchen_planner/formulaEngine'
import { computeProposalTotals } from '../kitchen_planner/pricingEngine'
import { withAccessoryAdded, accessorySpec } from '../kitchen_planner/accessories'
import { catalogTemplates, orderCabinets, orderProjectDefaults, priceOrder } from './quickOrderAdapter'
import { orderPieces } from './quickOrderQuote'

// The acceptance test for Quick Order's engine reuse (spec §5): the same cabinet
// put in a kitchen through the 3D planner and through a Quick Order line gives
// the identical cut list and the identical price.
const t = (k, vars) => (vars ? `${k} ${JSON.stringify(vars)}` : k)

// Company catalog rows, as /api/inventory/materials/ returns them.
const OAK = { id: 11, sku: 'OAK', name: 'Oak', fallback_hex: '#A07850', finish: 'wood', material_type: 'front', board_thickness: 0, texture_image: 'http://x/oak.jpg', price_per_board: '58.80', price_unit: 'board', board_width: 2800, board_height: 2100, waste_pct: '15.00', core_material: 'mdf' }
const WHT = { id: 12, sku: 'WHT', name: 'White PB', fallback_hex: '#FFFFFF', finish: 'matt', material_type: 'carcass', board_thickness: 18, price_per_board: '24.00', price_unit: 'board', board_width: 2440, board_height: 1220 }
const GRY = { id: 14, sku: 'GRY', name: 'Grey matt', fallback_hex: '#888888', finish: 'matt', material_type: 'front', board_thickness: 18, price_per_board: '40', price_unit: 'board', board_width: 2800, board_height: 2070 }
const BLK = { id: 15, sku: 'BLK', name: 'Black PB', fallback_hex: '#222222', finish: 'matt', material_type: 'carcass', board_thickness: 18, price_per_board: '31.00', price_unit: 'board', board_width: 2440, board_height: 1220 }
const QTZ = { id: 13, sku: 'QTZ', name: 'Quartz', fallback_hex: '#EEEEEE', finish: 'stone', material_type: 'worktop', price_per_board: '120', price_unit: 'lm' }
const materials = [OAK, WHT, GRY, BLK, QTZ]
const materialsById = Object.fromEntries(materials.map(m => [m.id, m]))
const materialsMap = Object.fromEntries(materials.map(m => [m.sku, m]))
const TANDEM = { id: 5, name: 'Tandem', box_construction: 'metal_sided', back_height_mm: 90 }
const drawerSystemsById = { 5: TANDEM }
const PULLOUT = { id: 31, name: 'Pull-out', sku: 'PO-1', category: 'pullout', price: '40', min_width: 300, max_width: 600, compatible_cabinet_types: ['base'] }

const standard = BUILTIN_HEIGHT_STANDARDS[0]
const templates = catalogTemplates(standard)
const production = { waste_pct: 20, overhead_pct: 5 }
const rates = { hinge_pc: 1.5, led_strip_m: 9 }

// ── The planner path: Project Setup → Add Cabinet → properties panel ─────────
// What CabinetCatalog's Project Setup stores after the user picks the carcass
// and front in the material library and a drawer system.
function plannerSetup({ doorStyle = 'Handle' } = {}) {
  const carcass = libraryMaterial(WHT)
  const front = libraryMaterial(OAK)
  return {
    ...projectHeightFields(standard), baseHeight: standard.base_height_mm, doorStyle,
    carcassColor: carcass.hex, carcassMaterial: carcass.finish, carcassMaterialCode: carcass.code, carcassMaterialName: carcass.name, carcassTextureUrl: carcass.textureUrl || null,
    frontColor: front.hex, frontFinish: front.finish, frontMaterialCode: front.code, frontMaterialName: front.name, frontTextureUrl: front.textureUrl || null, frontMaterialThickness: frontThickness(front),
    skirtingMaterial: 'match_countertop', drawerSystem: TANDEM.name, drawerBoxConstruction: TANDEM.box_construction,
  }
}

function plannerCabinet(templateId, edit = {}, id = 1) {
  const setup = plannerSetup(edit.setup)
  const cab = newPlannerCabinet(templates[templateId], setup, setup.baseHeight, { id })
  // The properties panel edits.
  for (const k of ['width', 'height', 'depth', 'hingeSide', 'ledStripInterior', 'ledStripUnder', 'legDepth', 'blindSide', 'blindWidth']) {
    if (edit[k] !== undefined) cab[k] = edit[k]
  }
  if (edit.front) {
    const m = libraryMaterial(edit.front)
    Object.assign(cab, { frontColor: m.hex, frontMaterial: m.finish, frontMaterialCode: m.code, frontMaterialName: m.name, frontTextureUrl: m.textureUrl || null, frontMaterialThickness: frontThickness(m) })
  }
  if (edit.carcass) {
    const m = libraryMaterial(edit.carcass)
    Object.assign(cab, { carcassColor: m.hex, carcassMaterial: m.finish, carcassMaterialCode: m.code, carcassMaterialName: m.name, carcassTextureUrl: m.textureUrl || null })
  }
  if (edit.accessory) cab.accessories = withAccessoryAdded(cab, edit.accessory)
  return cab
}

// ── The Quick Order path ────────────────────────────────────────────────────
function order(lines, extra = {}) {
  return {
    carcass_material: WHT.id, front_material: OAK.id, opening_style: 'handle', drawer_system: TANDEM.id,
    countertop_material: QTZ.id, countertop_meters: 0, skirting_meters: 0, rates, margin_pct: 30, extras: [],
    lines, ...extra,
  }
}
const ctxFor = (o) => ({ projectDefaults: orderProjectDefaults(o, { materialsById, drawerSystemsById, standard }), templates, materialsById, drawerSystemsById })

const bom = (cab) => withRoomBackPanel(null, () => calculateCabinet(cabinetConfig(cab)))
const strip = ({ id, qoLine, accessories, ...rest }) => ({ ...rest, accessories: (accessories || []).map(({ uid, ...a }) => a) })

const CASES = [
  ['base door, left hinge', 'base_std_400', { hingeSide: 'left' }, { hinge_side: 'left' }],
  ['base door, right hinge', 'base_std_400', { hingeSide: 'right' }, { hinge_side: 'right' }],
  ['base door, resized', 'base_std_600', { width: 650, depth: 580 }, { width: 650, depth: 580 }],
  ['two-door base', 'base_std_800', {}, {}],
  ['drawers on a metal system', 'base_drw_600', {}, {}],
  ['2 drawers + door', 'base_dd_600', {}, {}],
  ['sink', 'base_sink_900', {}, {}],
  ['wall door with under-cabinet LED', 'wall_std_600_720', { ledStripUnder: true, hingeSide: 'left' }, { lighting: 'under', hinge_side: 'left' }],
  ['tall pantry with interior LED', 'tall_pantry_600', { ledStripInterior: true }, { lighting: 'interior' }],
  ['L-shape corner', 'corner_l_900', { legDepth: 590 }, { options: { templateId: 'corner_l_900', legDepth: 590 } }],
  ['blind corner, blind side left', 'base_blind_1000', { blindSide: 'left' }, { options: { templateId: 'base_blind_1000', blindSide: 'left' } }],
  ['blind corner, blind side right', 'base_blind_1000', { blindSide: 'right' }, { options: { templateId: 'base_blind_1000', blindSide: 'right' } }],
  ['blind corner, own blind width', 'base_blind_1200', { blindSide: 'right', blindWidth: 700 }, { options: { templateId: 'base_blind_1200', blindSide: 'right', blindWidth: 700 } }],
  ['open box', 'base_open_600', {}, {}],
  ['filler', 'acc_filler_50', {}, {}],
  ['side panel', 'acc_sidepanel_base', {}, {}],
  ['own front material', 'base_std_600', { front: GRY }, { front_material: GRY.id }],
  ['own carcass and front material', 'base_drw_600', { carcass: BLK, front: GRY }, { carcass_material: BLK.id, front_material: GRY.id }],
  ['with an accessory', 'base_std_400', { accessory: PULLOUT }, { accessories: [{ accessory: PULLOUT.id, qty: 1, spec: accessorySpec(PULLOUT) }] }],
]

function qoLine(templateId, fields) {
  const tpl = templates[templateId]
  return {
    id: 7, item_type: 'cabinet', category: tpl.category, subtype: tpl.subtype, qty: 1, hinge_side: '', lighting: 'none',
    width: fields.width ?? tpl.width, height: null, depth: fields.depth ?? null,
    ...fields, options: { templateId, ...(fields.options || {}) },
  }
}

describe('Quick Order ↔ planner parity', () => {
  it.each(CASES)('%s: same cabinet, same BOM', (_, templateId, plannerEdit, lineFields) => {
    const planner = plannerCabinet(templateId, plannerEdit)
    const o = order([qoLine(templateId, lineFields)])
    const [virtual] = orderCabinets(o, ctxFor(o))
    if (hasSingleDoorWidth(planner) && !planner.hingeSide) planner.hingeSide = 'left'
    expect(strip(virtual)).toEqual(strip(planner))
    expect(bom(virtual)).toEqual(bom(planner))
  })

  it.each(CASES)('%s: same price', (_, templateId, plannerEdit, lineFields) => {
    const planner = plannerCabinet(templateId, plannerEdit)
    const o = order([qoLine(templateId, lineFields)])
    const virtual = orderCabinets(o, ctxFor(o))
    const args = { prices: rates, margin: 30, materialsMap, drawerSystemsCatalog: [TANDEM], production, t }
    const p = withRoomBackPanel(null, () => computeProposalTotals({ ...args, cabinets: [planner] }))
    const q = withRoomBackPanel(null, () => computeProposalTotals({ ...args, cabinets: virtual }))
    expect(q.pricedCabinets[0].pricing).toEqual(p.pricedCabinets[0].pricing)
    expect(q.grandTotal).toBe(p.grandTotal)
  })

  it('a whole order prices like the same kitchen in the planner', () => {
    const lines = CASES.map(([, id, , f], i) => ({ ...qoLine(id, f), id: i + 1, qty: i % 3 === 0 ? 2 : 1 }))
    const o = order(lines, { countertop_meters: 4.2, skirting_meters: 3, extras: [{ label: 'Delivery', qty: 1, unitPrice: 30 }], discount: { type: 'percent', value: 5 } })
    const virtual = orderCabinets(o, ctxFor(o))
    expect(virtual).toHaveLength(lines.reduce((s, l) => s + l.qty, 0))

    let n = 0
    const kitchen = CASES.flatMap(([, id, edit], i) => Array.from({ length: i % 3 === 0 ? 2 : 1 }, () => {
      const c = plannerCabinet(id, edit, ++n)
      if (hasSingleDoorWidth(c) && !c.hingeSide) c.hingeSide = 'left'
      return c
    }))
    const planner = withRoomBackPanel(null, () => computeProposalTotals({
      cabinets: kitchen, prices: rates, margin: 30, materialsMap, drawerSystemsCatalog: [TANDEM], production, t,
      extras: [{ id: 1, label: 'Delivery', qty: 1, unitPrice: 30 }], discount: { type: 'percent', value: 5 },
      countertopMat: { code: 'QTZ' }, countertopLm: 4.2,
      skirting: { quick_order: { meters: 3, elbows: 0 } }, skirtingHeight: standard.skirting_height_mm,
    }))
    const priced = priceOrder(o, virtual, { materialsById, materialsMap, drawerSystemsCatalog: [TANDEM], production, standard, t })
    expect(priced.price).toBe(Math.round(planner.grandTotal * 100) / 100)
    expect(priced.totals.costSubtotal).toBe(planner.costSubtotal)
    expect(priced.totals.countertopCost).toBeCloseTo(4.2 * 120, 6)
    // Line shares add back up to the order.
    const sum = Object.values(priced.lines).reduce((s, l) => s + l.price, 0) + priced.orderItemsPrice
    expect(Math.abs(sum - priced.price)).toBeLessThan(0.01 * (lines.length + 1))
  })
})

// Blind corners: the side and the blind width reach the cut list the same way
// they do from the planner.
describe('Quick Order blind corner', () => {
  const blindBom = (side, extra = {}) => {
    const o = order([qoLine('base_blind_1000', { options: { templateId: 'base_blind_1000', blindSide: side, ...extra } })])
    const [cab] = orderCabinets(o, ctxFor(o))
    return { cab, result: bom(cab) }
  }
  const panel = (r, name) => r.panels.find(p => p.name === name)

  it.each(['left', 'right'])('blind side %s goes into the virtual cabinet and the cutting notes', (side) => {
    const { cab, result } = blindBom(side)
    expect(cab.blindSide).toBe(side)
    expect(panel(result, 'Blind panel').notes).toBe(`Closes the blind section on the ${side.toUpperCase()}, no edge banding`)
    expect(panel(result, 'Blind filler').notes).toBe(`150mm fascia on the ${side.toUpperCase()} of the door (blind side), door height`)
  })

  it.each(['left', 'right'])('the frozen cut list says the blind side (%s) on the blind pieces', (side) => {
    const o = order([qoLine('base_blind_1000', { options: { templateId: 'base_blind_1000', blindSide: side } })])
    const pieces = orderPieces(orderCabinets(o, ctxFor(o)), { drawerSystems: [] }, 'WO1')
    const blindPieces = pieces.filter(p => p.name.startsWith('Blind'))
    expect(blindPieces.map(p => p.name).sort()).toEqual(['Blind filler', 'Blind panel', 'Blind stile', 'Blind stile'])
    expect(new Set(blindPieces.map(p => p.note))).toEqual(new Set([side === 'right' ? 'Blind side RIGHT / الجهة العمياء يمين' : 'Blind side LEFT / الجهة العمياء يسار']))
    expect(pieces.filter(p => !p.name.startsWith('Blind')).every(p => p.note === undefined)).toBe(true)
  })

  it('the blind width is 650 unless the line sets its own; it changes the blind panel and the door', () => {
    const std = blindBom('left').result
    const wide = blindBom('left', { blindWidth: 700 }).result
    expect(panel(std, 'Blind panel').width).toBe(650 - 36)
    expect(panel(wide, 'Blind panel').width).toBe(700 - 36)
    expect(std.doors[0].width).toBe(1000 - 650 - 3)
    expect(wide.doors[0].width).toBe(1000 - 700 - 3)
    expect(panel(wide, 'Blind filler')).toEqual(panel(std, 'Blind filler'))
  })
})
