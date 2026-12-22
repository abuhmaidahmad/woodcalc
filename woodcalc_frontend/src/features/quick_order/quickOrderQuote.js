// Quick Order quote: what the editor shows and what the server checks on send
// (docs/quick-order-spec.md, phase 3). Both run this same code with the same
// inputs -- the order and GET /api/crm/quick-orders/engine-inputs/ (the
// company's materials, drawer systems, accessories and construction flags) --
// the server by running the bundled copy in Node (npm run build:engine).
import { applyEngineFlags } from '../kitchen_planner/engineFlags'
import { cabinetBadges, isCarcassCabinet, setDrawerSystemCatalog } from '../kitchen_planner/formulaEngine'
import { cabinetPieces, pieceId } from '../kitchen_planner/machining/pieces'
import { hasCatalogPrice, pieceMaterialCost } from '../kitchen_planner/pricingEngine'
import { normalizeProductionPricing } from '../kitchen_planner/productionPricing'
import { textureMapFrom } from '../kitchen_planner/textureMap'
import {
  catalogTemplates, lineTakesHingeSide, orderCabinets, orderProjectDefaults, orderStandard, priceOrder,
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

// What stops an order going to the factory: [{ code, line? }] (line = its key).
// Codes are i18n keys under quickOrder.issue_<code>.
export function validateOrder(order, ec) {
  const issues = []
  if (!order.client) issues.push({ code: 'no_client' })
  if (!(order.lines || []).length) issues.push({ code: 'no_lines' })
  if (!order.carcass_material || !ec.materialsById[order.carcass_material]) issues.push({ code: 'no_carcass' })
  if (!order.front_material || !ec.materialsById[order.front_material]) issues.push({ code: 'no_front' })
  if (positive(order.countertop_meters) && !ec.materialsById[order.countertop_material]) issues.push({ code: 'no_countertop' })
  const cc = cabinetContext(order, ec)
  if (!cc) return [...issues, { code: 'no_height_standard' }]
  for (const line of order.lines || []) {
    const key = lineKey(line)
    // A typed 0 would quietly fall back to the catalog size, so it's caught
    // here; an empty height/depth means the catalog's.
    const zero = !positive(line.width) || !positive(line.qty)
      || (line.height != null && line.height !== '' && !positive(line.height))
      || (line.depth != null && line.depth !== '' && !positive(line.depth))
    if (zero) { issues.push({ code: 'zero_size', line: key }); continue }
    for (const ref of ['carcass_material', 'front_material', 'drawer_system']) {
      if (line[ref] && !(ref === 'drawer_system' ? ec.drawerSystemsById : ec.materialsById)[line[ref]]) {
        issues.push({ code: 'unknown_material', line: key })
      }
    }
    const [cab] = orderCabinets({ ...order, lines: [{ ...line, qty: 1 }] }, cc.ctx)
    if (!(cab.width > 0 && cab.height > 0 && cab.depth > 0)) issues.push({ code: 'zero_size', line: key })
    const codes = isCarcassCabinet(cab) ? [cab.carcassMaterialCode, cab.frontMaterialCode] : [cab.frontMaterialCode]
    if (codes.some(code => !code || !ec.materialsMap[code])) issues.push({ code: 'unresolved_material', line: key })
    if (lineTakesHingeSide(line, cc.ctx) && !['left', 'right'].includes(line.hinge_side)) issues.push({ code: 'no_hinge', line: key })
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
