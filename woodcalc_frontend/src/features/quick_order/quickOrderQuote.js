// Quick Order quote: what the editor shows and what the server checks on send
// (docs/quick-order-spec.md, phase 3). Both run this same code with the same
// inputs -- the order and GET /api/crm/quick-orders/engine-inputs/ (the
// company's materials, drawer systems, accessories and construction flags) --
// the server by running the bundled copy in Node (npm run build:engine).
import { applyEngineFlags } from '../kitchen_planner/engineFlags'
import { cabinetBadges, isCarcassCabinet, setDrawerSystemCatalog } from '../kitchen_planner/formulaEngine'
import { BLIND_FILLER_WIDTH, blindPanelWidth } from '../kitchen_planner/blindCorner'
import { QTY_LIMITS, sizeRange } from './sizeLimits'
import { cabinetPieces, pieceId } from '../kitchen_planner/machining/pieces'
import { hasCatalogPrice, pieceMaterialCost } from '../kitchen_planner/pricingEngine'
import { normalizeProductionPricing } from '../kitchen_planner/productionPricing'
import { textureMapFrom } from '../kitchen_planner/textureMap'
import {
  catalogTemplates, fixedDimension, lineTakesHingeSide, orderCabinets, orderProjectDefaults, orderStandard, priceOrder,
} from './quickOrderAdapter'

const byId = (rows) => Object.fromEntries((rows || []).map(r => [r.id, r]))
const identity = (k) => k

// Lookups over the engine inputs, and the company's construction flags applied
// to the formula engine (the same values the browser loads from Settings).
export function engineContext(inputs = {}) {
  const flags = inputs.flags || {}
  applyEngineFlags(flags)
  setDrawerSystemCatalog(inputs.drawer_systems || [])
  return {
    flags,
    materials: inputs.materials || [],
    materialsById: byId(inputs.materials),
    materialsMap: textureMapFrom(inputs.materials),
    drawerSystems: inputs.drawer_systems || [],
    drawerSystemsById: byId(inputs.drawer_systems),
    accessories: inputs.accessories || [],
    accessoriesById: byId(inputs.accessories),
    heightStandards: { standards: flags.height_standards || [], defaultId: flags.default_height_standard },
    production: flags.production_pricing || {},
  }
}

function cabinetContext(order, ec) {
  const standard = orderStandard(order, ec.heightStandards)
  if (!standard) return null
  return {
    standard,
    ctx: {
      projectDefaults: orderProjectDefaults(order, { materialsById: ec.materialsById, drawerSystemsById: ec.drawerSystemsById, standard }),
      templates: catalogTemplates(standard),
      materialsById: ec.materialsById, drawerSystemsById: ec.drawerSystemsById, accessoriesById: ec.accessoriesById,
    },
  }
}

const positive = (v) => Number(v) > 0
const lineKey = (line) => line.id ?? line.uid
const isEmpty = (v) => v == null || String(v).trim() === ''
const DIMS = ['width', 'height', 'depth']

// What's wrong with a line's own fields (sizes, quantity): checked before a
// draft is saved. [{ code, line, field, params? }].
export function lineFieldIssues(line) {
  const issues = []
  const key = lineKey(line)
  const fixed = fixedDimension(line)
  for (const dim of DIMS) {
    if (dim === fixed) continue
    const v = line[dim]
    if (isEmpty(v) || !positive(v)) { issues.push({ code: 'size_required', line: key, field: dim, params: { dim } }); continue }
    const range = sizeRange(line, dim)
    if (range && (Number(v) < range[0] || Number(v) > range[1])) {
      issues.push({ code: 'size_range', line: key, field: dim, params: { dim, min: range[0], max: range[1] } })
    }
  }
  const qty = Number(line.qty)
  if (isEmpty(line.qty) || !Number.isInteger(qty) || qty < QTY_LIMITS[0] || qty > QTY_LIMITS[1]) {
    issues.push({ code: 'qty_range', line: key, field: 'qty', params: { min: QTY_LIMITS[0], max: QTY_LIMITS[1] } })
  }
  return issues
}

// What stops a draft being saved: no customer, or a line with a missing or
// impossible size or quantity.
export function draftIssues(order) {
  const issues = []
  if (!order.client) issues.push({ code: 'no_client', field: 'client' })
  for (const line of order.lines || []) issues.push(...lineFieldIssues(line))
  return issues
}

// What stops an order going to the factory: [{ code, line?, field?, params? }]
// (line = its key, field = the input to mark). Codes are i18n keys under
// quickOrder.issue_<code>; the server sends the same ones.
export function validateOrder(order, ec) {
  const issues = draftIssues(order)
  if (!(order.lines || []).length) issues.push({ code: 'no_lines', field: 'cabinet_search' })
  if (!order.carcass_material || !ec.materialsById[order.carcass_material]) issues.push({ code: 'no_carcass', field: 'carcass_material' })
  if (!order.front_material || !ec.materialsById[order.front_material]) issues.push({ code: 'no_front', field: 'front_material' })
  if (positive(order.countertop_meters) && !ec.materialsById[order.countertop_material]) issues.push({ code: 'no_countertop', field: 'countertop_material' })
  const cc = cabinetContext(order, ec)
  if (!cc) return [...issues, { code: 'no_height_standard', field: 'height_standard' }]
  const badLines = new Set(issues.filter(i => i.line != null).map(i => i.line))
  for (const line of order.lines || []) {
    const key = lineKey(line)
    // A line with a bad size isn't built: its size issues say what to fix.
    if (badLines.has(key)) continue
    for (const ref of ['carcass_material', 'front_material', 'drawer_system']) {
      if (line[ref] && !(ref === 'drawer_system' ? ec.drawerSystemsById : ec.materialsById)[line[ref]]) {
        issues.push({ code: 'unknown_material', line: key, field: ref === 'carcass_material' ? 'carcass' : 'front' })
      }
    }
    const [cab] = orderCabinets({ ...order, lines: [{ ...line, qty: 1 }] }, cc.ctx)
    const codes = isCarcassCabinet(cab) ? [cab.carcassMaterialCode, cab.frontMaterialCode] : [cab.frontMaterialCode]
    // A line on the order's materials while the order has none picked: the
    // header's own issue says it once, not again on every line.
    const headerMissing = issues.some(i => i.code === 'no_carcass' || i.code === 'no_front')
    const ownMaterials = line.carcass_material || line.front_material
    if ((ownMaterials || !headerMissing) && codes.some(code => !code || !ec.materialsMap[code])) {
      issues.push({ code: 'unresolved_material', line: key, field: line.front_material || !line.carcass_material ? 'front' : 'carcass' })
    }
    if (lineTakesHingeSide(line, cc.ctx) && !['left', 'right'].includes(line.hinge_side)) issues.push({ code: 'no_hinge', line: key, field: 'hinge' })
    if (cab.subtype === 'Blind') {
      // Like the hinge side, the blind side has no default: it decides where
      // the blind panel, the fascia and the door go.
      if (!['left', 'right'].includes(line.options?.blindSide)) issues.push({ code: 'no_blind_side', line: key, field: 'blindSide' })
      // The blind section holds the fascia and the side; the door keeps 100 mm.
      const set = line.options?.blindWidth
      const min = BLIND_FILLER_WIDTH + 50
      const max = Math.max(min, Number(cab.width) - 103)
      const bw = blindPanelWidth(cab)
      if ((!isEmpty(set) && !positive(set)) || bw < min || bw > max) {
        issues.push({ code: 'bad_blind_width', line: key, field: 'blindWidth', params: { min, max } })
      }
    }
  }
  return issues
}

// The frozen BOM: every cabinet's pieces, IDs from the work order number.
export function orderPieces(cabinets, ec, woNumber) {
  const badges = cabinetBadges(cabinets)
  const kitchenCarcassSku = cabinets.find(c => isCarcassCabinet(c) && c.carcassMaterialCode)?.carcassMaterialCode || null
  return cabinets.flatMap(cab => {
    const badge = badges.get(cab.id)
    return cabinetPieces(cab, badge, (code) => pieceId(woNumber || 'WO', 0, badge, code),
      { kitchenCarcassSku, drawerSystems: ec.drawerSystems })
      .map(p => ({ ...p, qoLine: cab.qoLine }))
  })
}

// The catalog materials an order uses (its cut pieces, and the countertop when
// it has meters) that have no price of their own and so are quoted at the
// generic rate: [{ id, sku, name }], by SKU. Sending such an order needs a
// cost user's confirmation.
export function unpricedMaterials(order, pieces, ec) {
  const bySku = Object.fromEntries(ec.materials.filter(m => m.sku).map(m => [m.sku, m]))
  const used = new Map()
  for (const p of pieces) if (p.sku && bySku[p.sku]) used.set(p.sku, bySku[p.sku])
  const top = ec.materialsById[order.countertop_material]
  if (top?.sku && Number(order.countertop_meters) > 0) used.set(top.sku, top)
  return [...used.values()].filter(m => !hasCatalogPrice(m))
    .map(m => ({ id: m.id, sku: m.sku, name: m.name }))
    .sort((a, b) => a.sku.localeCompare(b.sku))
}

// { issues, price, vat, cost, lines, pieces? } -- pieces only with woNumber.
export function quoteOrder(order, inputs, { woNumber = null, t = identity } = {}) {
  const ec = engineContext(inputs)
  const issues = validateOrder(order, ec)
  const cc = cabinetContext(order, ec)
  if (!cc) return { issues }
  const cabinets = orderCabinets(order, cc.ctx)
  const priced = priceOrder(order, cabinets, {
    materialsById: ec.materialsById, materialsMap: ec.materialsMap, drawerSystemsCatalog: ec.drawerSystems,
    production: ec.production, standard: cc.standard, t,
  })
  const { totals, ...summary } = priced
  const pieces = orderPieces(cabinets, ec, woNumber || 'WO')
  return {
    issues, ...summary, cabinetCount: cabinets.length, unpriced: unpricedMaterials(order, pieces, ec),
    ...(woNumber ? { pieces } : {}),
    _totals: totals, _cabinets: cabinets,
  }
}

// Cost of a set of BOM pieces at the order's rates, overhead included like the
// order's cost (factory BOM edits are costed as after − before).
export function bomCost(pieces, inputs, rates) {
  const ec = engineContext(inputs)
  const boards = pieceMaterialCost(pieces, { materialsMap: ec.materialsMap, prices: rates, production: ec.production })
  return Math.round(boards * (1 + normalizeProductionPricing(ec.production).overhead_pct / 100) * 100) / 100
}
