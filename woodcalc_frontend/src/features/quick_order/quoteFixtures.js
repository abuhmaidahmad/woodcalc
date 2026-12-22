// Engine inputs and an order in the API's shapes (GET engine-inputs/ and
// QuickOrderSerializer), for the Quick Order quote tests.
import { BUILTIN_HEIGHT_STANDARDS } from '../kitchen_planner/heights'
import { catalogTemplates } from './quickOrderAdapter'

// The editor fills a new line's height and depth with its cabinet's own, so a
// saved line always has them.
const TEMPLATES = catalogTemplates(BUILTIN_HEIGHT_STANDARDS.find(s => s.id === 'h720'))

export const INPUTS = {
  materials: [
    { id: 11, sku: 'OAK', name: 'Oak', fallback_hex: '#A07850', finish: 'wood', material_type: 'front', board_thickness: 18, price_per_board: '58.80', price_unit: 'board', board_width: 2800, board_height: 2100, waste_pct: '15.00' },
    { id: 12, sku: 'WHT', name: 'White PB', fallback_hex: '#FFFFFF', finish: 'matt', material_type: 'carcass', board_thickness: 18, price_per_board: '24.00', price_unit: 'board', board_width: 2440, board_height: 1220, waste_pct: null },
    { id: 13, sku: 'QTZ', name: 'Quartz', material_type: 'worktop', price_per_board: '120.00', price_unit: 'lm' },
    { id: 14, sku: 'GRY', name: 'Grey', material_type: 'front', board_thickness: 18, price_per_board: '40.00', price_unit: 'board', board_width: 2800, board_height: 2070 },
  ],
  drawer_systems: [{ id: 5, name: 'Tandem', box_construction: 'wood_box' }],
  accessories: [{ id: 31, name: 'Pull-out', sku: 'PO-1', category: 'pullout', price: '40.00', compatible_cabinet_types: ['base'] }],
  flags: {
    height_standards: BUILTIN_HEIGHT_STANDARDS, default_height_standard: 'h720',
    production_pricing: { waste_pct: 20, overhead_pct: 5 },
    back_panel_thickness_mm: 8,
  },
}

export const line = (id, fields) => {
  const tpl = TEMPLATES[fields?.options?.templateId] || {}
  return {
    id, item_type: 'cabinet', category: 'base', subtype: 'Standard', width: 600, height: tpl.height ?? 720, depth: tpl.depth ?? 560, qty: 1,
    hinge_side: '', lighting: 'none', options: {}, carcass_material: null, front_material: null, opening_style: '',
    drawer_system: null, notes: '', accessories: [], ...fields,
  }
}

export const ORDER = {
  id: 1, client: 3, carcass_material: 12, front_material: 11, opening_style: 'handle', drawer_system: 5,
  height_standard_id: 'h720', countertop_material: 13, countertop_meters: '3.00', skirting_meters: '2.00',
  extras: [{ label: 'Delivery', qty: 1, unitPrice: 30 }], rates: { hinge_pc: 1.5 }, margin_pct: '25.00', discount: {},
  lines: [
    line(1, { qty: 2, hinge_side: 'left', options: { templateId: 'base_std_600' }, accessories: [{ accessory: 31, qty: 1, spec: {}, options: {} }] }),
    line(2, { subtype: 'Drawers', options: { templateId: 'base_drw_600' } }),
    line(3, { category: 'tall', subtype: 'Pantry', hinge_side: 'right', lighting: 'interior', options: { templateId: 'tall_pantry_600' } }),
    line(4, { item_type: 'filler', category: 'accessories', subtype: 'Filler', width: 50, options: { templateId: 'acc_filler_50' } }),
  ],
}
