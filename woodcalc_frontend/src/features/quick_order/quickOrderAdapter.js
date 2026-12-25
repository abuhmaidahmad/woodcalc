// Quick Order → planner cabinets (docs/quick-order-spec.md §5).
//
// Quick Order has no BOM or pricing of its own. Every line becomes a "virtual
// cabinet" built exactly the way the 3D planner builds one -- the same catalog
// template (buildLibrary), the same newPlannerCabinet() defaults, the same
// project defaults a room's setup stores -- and then goes through the planner's
// own cabinetConfig()/calculateCabinet() and pricingEngine.js.
//
// What Quick Order does differently, because it has no room layout:
//  - countertop running meters come from the order (countertop_meters), not from
//    measuring the cabinets and their overhangs;
//  - skirting meters come from the order (skirting_meters); no corner elbows;
//  - no backsplash;
//  - the company's back panel / drawer settings are always used (a confirmed
//    room would use its frozen ones).
import { buildLibrary } from '../kitchen_planner/cabinetLibrary'
import { newPlannerCabinet } from '../kitchen_planner/newCabinet'
import { projectHeightFields } from '../kitchen_planner/heights'
import { libraryMaterial, frontThickness } from '../kitchen_planner/libraryMaterial'
import { calculateCabinet, cabinetConfig, hasSingleDoorWidth, isCarcassCabinet, nonCarcassPieceDims, withRoomBackPanel } from '../kitchen_planner/formulaEngine'
import { computeProposalTotals } from '../kitchen_planner/pricingEngine'
import { accessorySpec } from '../kitchen_planner/accessories'

export const OPENING_DOOR_STYLE = { gola: 'Gola', handle: 'Handle', push: 'Push' }

// Catalog groups Quick Order offers, in picker order.
export const CATALOG_GROUPS = ['base', 'wall', 'tall', 'corner', 'vanity', 'accessories']

const PANEL_THICKNESS_SUBTYPES = { 'Side Panel': 'width', 'Top Panel': 'height' }

// Planner fields a line may carry in `options` and pass straight to its cabinet.
const PASSTHROUGH_OPTIONS = [
  'doorCount', 'zonePreset', 'legDepth', 'blindSide', 'blindWidth', 'hob', 'shelves', 'shelfMaterial', 'shelfDouble',
  'openBoxMaterialSource', 'nicheLowerDoorH', 'nicheUpperDoorH', 'hoodFrontH', 'hoodShelfH', 'floating',
]

export function itemTypeFor(template) {
  if (template.subtype === 'Side Panel' || template.subtype === 'Panel') return 'side_panel'
  if (template.subtype === 'Filler') return 'filler'
  if (template.isCustom) return 'custom'
  return 'cabinet'
}

// The company height standard an order uses: its own pick, else the default.
export function orderStandard(order, heightStandards) {
  const { standards = [], defaultId } = heightStandards || {}
  return standards.find(s => s.id === order.height_standard_id)
    || standards.find(s => s.id === defaultId) || standards[0]
}

// Every catalog template for a height standard, flat, keyed by id.
export function catalogTemplates(standard) {
  const lib = buildLibrary(standard)
  const out = {}
  CATALOG_GROUPS.forEach(g => (lib[g] || []).forEach(t => { out[t.id] = t }))
  return out
}

function carcassFields(mat) {
  if (!mat) return {}
  const m = libraryMaterial(mat)
  return { carcassColor: m.hex, carcassMaterial: m.finish, carcassMaterialCode: m.code, carcassMaterialName: m.name, carcassTextureUrl: m.textureUrl || null }
}

function frontFields(mat, finishKey) {
  if (!mat) return {}
  const m = libraryMaterial(mat)
  return { frontColor: m.hex, [finishKey]: m.finish, frontMaterialCode: m.code, frontMaterialName: m.name, frontTextureUrl: m.textureUrl || null, frontMaterialThickness: frontThickness(m) }
}

function drawerFields(system) {
  return system ? { drawerSystem: system.name, drawerBoxConstruction: system.box_construction || 'wood_box' } : {}
}

// The order's defaults in the shape a planner room's Project Setup stores them.
export function orderProjectDefaults(order, { materialsById = {}, drawerSystemsById = {}, standard }) {
  return {
    ...projectHeightFields(standard),
    baseHeight: standard.base_height_mm,
    doorStyle: OPENING_DOOR_STYLE[order.opening_style] || 'Handle',
    ...carcassFields(materialsById[order.carcass_material]),
    ...frontFields(materialsById[order.front_material], 'frontFinish'),
    ...drawerFields(drawerSystemsById[order.drawer_system]),
    skirtingMaterial: 'match_countertop',
  }
}

// The catalog template a line was picked from, with the line's own type.
export function lineTemplate(line, templates) {
  const found = templates[line.options?.templateId]
  if (found) return found
  return { category: line.category || 'base', subtype: line.subtype || 'Standard', width: line.width, height: line.height, depth: line.depth }
}

// One line (one copy of it) as a planner cabinet.
export function lineToPlannerCabinet(line, ctx, copy = 0) {
  const { projectDefaults, templates, materialsById = {}, drawerSystemsById = {} } = ctx
  const t = lineTemplate(line, templates)
  const overrides = {
    ...carcassFields(materialsById[line.carcass_material]),
    ...frontFields(materialsById[line.front_material], 'frontMaterial'),
    ...drawerFields(drawerSystemsById[line.drawer_system]),
    ...(line.opening_style ? { doorStyle: OPENING_DOOR_STYLE[line.opening_style] } : {}),
  }
  // A line's own picks are set on the cabinet afterwards, as the planner's
  // properties panel sets them (no fallback to the order's for empty fields).
  const cab = Object.assign(newPlannerCabinet(t, projectDefaults, projectDefaults.baseHeight,
    { id: `qo-${line.id ?? line.uid}-${copy}` }), overrides)
  // Sizes typed on the line, as the planner's properties panel would set them
  // (a panel's thickness side stays the material's).
  const fixed = PANEL_THICKNESS_SUBTYPES[cab.subtype]
  for (const dim of ['width', 'height', 'depth']) {
    const v = Number(line[dim])
    if (v > 0 && dim !== fixed) cab[dim] = v
  }
  const options = line.options || {}
  PASSTHROUGH_OPTIONS.forEach(k => { if (options[k] !== undefined && options[k] !== null) cab[k] = options[k] })
  if (hasSingleDoorWidth(cab)) cab.hingeSide = line.hinge_side === 'right' ? 'right' : 'left'
  else delete cab.hingeSide
  if (line.lighting === 'interior' || line.lighting === 'both') cab.ledStripInterior = true
  if (line.lighting === 'under' || line.lighting === 'both') cab.ledStripUnder = true
  const accessories = (line.accessories || []).map((a, i) => ({
    uid: `qoa-${line.id ?? line.uid}-${i}`, accessoryId: a.accessory, qty: Math.max(1, Number(a.qty) || 1),
    // Priced from the accessory's current catalog entry when there is one, so
    // the browser and the server price the same spec (the saved snapshot is the
    // fallback for an accessory since removed from the catalog).
    options: a.options || {}, spec: ctx.accessoriesById?.[a.accessory] ? accessorySpec(ctx.accessoriesById[a.accessory]) : (a.spec || {}),
  }))
  if (accessories.length) cab.accessories = accessories
  return cab
}

// A line's sizes as its cabinet gets them, for the editor to fill in when a
// line is added (or an older draft left one empty): the planner also fixes a
// cabinet's sizes when it's dropped in a room. A panel's thickness side is the
// material's and isn't the line's to set.
export function lineSizes(line, ctx) {
  const cab = lineToPlannerCabinet({ ...line, qty: 1 }, ctx)
  return { width: cab.width, height: cab.height, depth: cab.depth }
}

export function fixedDimension(line) {
  return PANEL_THICKNESS_SUBTYPES[line?.subtype] || null
}

// A blind corner line: its blind side (left/right, no default) and blind width
// (the planner's 650 mm unless the line sets its own) go into options.
export function isBlindLine(line, templates) {
  return lineTemplate(line, templates).subtype === 'Blind'
}

// Whether the line's cabinet takes a hinge side (one door across its width).
export function lineTakesHingeSide(line, ctx) {
  return hasSingleDoorWidth(lineToPlannerCabinet({ ...line, accessories: [] }, ctx))
}

// Every line × qty as planner cabinets, each tagged with its line key.
export function orderCabinets(order, ctx) {
  return (order.lines || []).flatMap(line => {
    const n = Math.max(1, Number(line.qty) || 1)
    return Array.from({ length: n }, (_, k) => ({ ...lineToPlannerCabinet(line, ctx, k), qoLine: line.id ?? line.uid }))
  })
}

// The cut list of each virtual cabinet, from the planner's formula engine with
// the company's construction settings.
export function orderBom(cabinets) {
  return withRoomBackPanel(null, () => cabinets.map(c => ({
    id: c.id,
    qoLine: c.qoLine,
    result: isCarcassCabinet(c) ? calculateCabinet(cabinetConfig(c)) : null,
    piece: isCarcassCabinet(c) ? null : nonCarcassPieceDims(c),
  })))
}

// Price and cost of the order with the planner's own pricing engine.
// Cost = materials, hardware, services and extras plus overhead; price = the
// proposal's grand total (margin, discount, VAT 16%). Each line gets its share
// of the price in proportion to its cost; order-level items (countertop,
// skirting, extras) go in orderItemsPrice.
export function priceOrder(order, cabinets, { materialsById = {}, materialsMap = {}, drawerSystemsCatalog = [], production, standard, t }) {
  const countertop = materialsById[order.countertop_material]
  const skirtingM = Number(order.skirting_meters) || 0
  const totals = withRoomBackPanel(null, () => computeProposalTotals({
    cabinets,
    prices: order.rates || {},
    margin: Number(order.margin_pct ?? 30),
    extras: (order.extras || []).map((e, i) => ({ id: i + 1, label: e.label || '', qty: Number(e.qty) || 0, unitPrice: Number(e.unitPrice) || 0 })),
    discount: order.discount && Object.keys(order.discount).length ? order.discount : null,
    materialsMap, drawerSystemsCatalog,
    countertopMat: countertop ? { code: countertop.sku } : null,
    countertopLm: Number(order.countertop_meters) || 0,
    skirting: skirtingM > 0 ? { quick_order: { meters: skirtingM, elbows: 0 } } : {},
    skirtingHeight: standard?.skirting_height_mm || 0,
    production, t,
  }))
  const cost = totals.costSubtotal + totals.overheadAmount
  const lineCost = {}
  totals.pricedCabinets.forEach(c => { lineCost[c.qoLine] = (lineCost[c.qoLine] || 0) + c.pricing.total })
  const scale = totals.costSubtotal > 0 ? totals.grandTotal / totals.costSubtotal : 0
  const lines = {}
  Object.entries(lineCost).forEach(([key, c]) => {
    lines[key] = { cost: round2(c * (1 + totals.overheadPct / 100)), price: round2(c * scale) }
  })
  return {
    totals,
    price: round2(totals.grandTotal),
    vat: round2(totals.vatAmount),
    cost: round2(cost),
    margin: round2(totals.afterDiscount - cost),
    marginPct: totals.afterDiscount > 0 ? round2((totals.afterDiscount - cost) / totals.afterDiscount * 100) : 0,
    lines,
    // Countertop, skirting, extras and cutting not tied to a cabinet: priced
    // with the same mark-up, shown on the order rather than on a line.
    orderItemsPrice: round2((totals.costSubtotal - totals.cabinetsSubtotal) * scale),
  }
}

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100
}
