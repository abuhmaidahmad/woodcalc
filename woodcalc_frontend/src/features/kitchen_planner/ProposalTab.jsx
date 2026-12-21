import React, { useState, useMemo, useEffect } from 'react'
import { proposalItemLines, itemsSubtotal as sumItemLines } from '../library/pricing'
import { countertopRunMm } from './countertopOverhang'
import { calculateCabinet, cabinetBadges, isCarcassCabinet, cabinetConfig, nonCarcassPieceDims, fillerCleatDims, APPLIANCE_SUBTYPES, isBackPanel, panelFace, edgeBandingByMaterialMm, flatPieceEdgeBanding, glassShelfSpec, ledStripMetersFor, getCompanyGlassDoor, resolveDrawerMaterials } from './formulaEngine'
import { useCompanyStandards, useProductionPricing, useCompanyBranding } from '../../api/companySettings'
import { ASSEMBLY_CATEGORIES, normalizeProductionPricing, cuttingCost, assemblyCost, assemblyCategory, wastePctFor } from './productionPricing'
import { kitchenEdits, withEditedPanels } from '../unitPanels/pricing'
import { useTranslation } from '../../i18n/LanguageContext'
import { getRole } from '../../api/auth'
import { accessoryCost } from './accessories'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const NO_PLACED = []

// ─── Default price list (JD) ───────────────────────────────────────────────
export const DEFAULT_PRICES = {
  sheet18_m2:       12.00,  // 18mm particleboard per m² -- fallback when a piece has no specific catalog material priced
  sheet18_ply_m2:   18.00,  // 18mm plywood per m² -- fallback
  sheet18_mdf_m2:   14.00,  // 18mm MDF per m² -- fallback
  hdf8_m2:           4.50,  // 8mm HDF back panel per m² (generic -- no per-material picker for this piece)
  glass_m2:         18.00,
  glass_door_m2:    60.00,  // aluminium-framed glass door per m² of outer size -- fallback when the company's door material has no catalog price  // tempered glass shelf per m² -- fallback when the company's glass material has no catalog price
  board12_m2:       13.00,  // 12mm drawer box board (sides/back) per m² -- fallback
  worktop_m2:       45.00,  // worktop/backsplash slab per m² -- fallback when no specific countertop material is priced
  drawer_runner_pc: 8.00,   // fallback per drawer-set when the selected drawer system has no catalog price
  edge_banding_m:    0.25,  // per meter
  hinge_pc:          1.20,  // Blum hinge per piece
  leg_pc:            0.80,  // adjustable leg per piece
  hanging_rail_m:    6.00,
  hanging_bracket_pc: 2.50,
  confirmat_pc:      0.10,  // per piece
  dowel_pc:          0.05,  // per piece
  back_screw_pc:     0.05,  // per piece
  handle_pc:         3.50,  // per handle
  soft_close_pc:     2.00,  // tip-on per piece
  vent_grille_pc:    3.55,
  led_strip_m:       8.00,  // LED strip lighting per meter: aluminium profile + diffuser + strip
  skirting_pvc_m:    3.50,
  skirting_elbow_pc: 1.50,
  countertop_lm:    85.00,  // per linear meter (installed)
  electric_point:   25.00,  // per electrical point
  delivery:         30.00,  // flat delivery fee
  installation_cab:  8.00,  // installation per cabinet
}
// Cutting & edge banding, assembly and overhead are company settings now (see
// productionPricing.js). Proposals saved before that still carry machining_cab /
// labor_cab in their prices -- harmless, nothing reads them any more.

const USD_RATE = 0.71  // 1 USD = x JD (editable)

const ZERO_COST = { materialCost: 0, hardwareCost: 0, total: 0, breakdown: [], cutParts: [] }

// A cut board part's area, attributed to the catalog material it's cut from (or,
// with no catalog material, the generic board type's price key) -- summed per
// material to count the boards that cutting & edge banding is charged on.
const cutPart = (code, genericKey, m2) => ({ code: code || null, genericKey, m2 })

function boardRow(label, netM2, unit, wastePct, t) {
  const grossM2 = netM2 * (1 + wastePct / 100)
  const cost = parseFloat((grossM2 * unit).toFixed(3))
  const fullLabel = wastePct > 0 && netM2 > 0
    ? `${label} · ${t('proposalTab.plusWaste', { net: netM2.toFixed(3), pct: +wastePct.toFixed(2) })}`
    : label
  return { cost, row: { label: fullLabel, qty: grossM2.toFixed(3) + ' ' + t('proposalTab.unitM2'), unit, cost } }
}

function boardMatKey(material) {
  return material?.toLowerCase().includes('plywood') ? 'sheet18_ply_m2'
    : material?.toLowerCase().includes('mdf') ? 'sheet18_mdf_m2' : 'sheet18_m2'
}

// Depth a countertop strip is cut at -- base cabinets (560) plus front overhang.
// Used to turn a per-linear-meter quote into per-m² (backsplash) and to count how
// many countertop strips one slab yields.
const COUNTERTOP_DEPTH_MM = 600

// A catalog material's price as entered, plus what it's quoted per (see the
// Material.price_unit field): 'board' (a whole board_width x board_height sheet),
// 'lm' (one running meter at the supplier's slab depth) or 'm2'.
function catalogPrice(code, materialsMap) {
  const mat = code ? materialsMap[code] : null
  if (!mat || mat.price_per_board == null || mat.price_per_board === '') return { mat, price: null, unit: null }
  const price = Number(mat.price_per_board)
  return { mat, price: Number.isFinite(price) && price > 0 ? price : null, unit: mat.price_unit || 'board' }
}

// Resolves a real per-m² price for a specific catalog material (front/carcass/
// worktop, looked up by its code/sku in materialsMap -- the same map KitchenPlanner3D
// already builds via useMaterialTextureMap, so this needs no extra fetch). Falls
// back to the generic board-type rate (by the material's own core_material, or the
// cabinet's plain `material` string) when the code isn't set or has no catalog price.
function materialPricePerM2(code, materialsMap, prices, fallbackType, fallbackKey = null) {
  const { mat, price, unit } = catalogPrice(code, materialsMap)
  if (price != null) {
    if (unit === 'm2') return price
    if (unit === 'lm') return price / (COUNTERTOP_DEPTH_MM / 1000)
    if (mat.board_width && mat.board_height) {
      const boardM2 = (mat.board_width * mat.board_height) / 1e6
      if (boardM2 > 0) return price / boardM2
    }
  }
  return prices[fallbackKey || boardMatKey(mat?.core_material || fallbackType)]
}

// Countertop price per running meter. A per-meter quote is used as-is; a per-m²
// quote is scaled by the strip depth; a per-board slab yields
// floor(board_height / 600) strips of board_width length each (e.g. a 3000x1400
// quartz slab = 2 strips = 6 running meters), so its price is spread over all of
// them rather than assuming one strip per slab. Falls back to the flat
// countertop_lm rate when the selected countertop has no catalog price set
// (e.g. a built-in preset slab).
function materialPricePerLm(code, materialsMap, fallback) {
  const { mat, price, unit } = catalogPrice(code, materialsMap)
  if (price != null) {
    if (unit === 'lm') return price
    if (unit === 'm2') return price * (COUNTERTOP_DEPTH_MM / 1000)
    if (mat.board_width) {
      const strips = Math.max(1, Math.floor((mat.board_height || COUNTERTOP_DEPTH_MM) / COUNTERTOP_DEPTH_MM))
      const lm = price / (strips * mat.board_width / 1000)
      if (Number.isFinite(lm) && lm > 0) return lm
    }
  }
  return fallback
}

// Which cabinets actually carry a countertop slab -- mirrors the exact rule
// KitchenPlanner3D's Cabinet component uses to decide whether to render one
// ((isBase && !isShelf) || a base-height Filler), so the quoted linear meters
// always match what's visually sitting on top of the design.
// The board a proposal line is made of, for its Material column: flat pieces
// (side panels, fillers, panels) and open boxes / glass-door cabinets whose Box
// Color is the front material are all front board; everything else is listed
// under its carcass material.
export function proposalMaterialName(cab) {
  const front = cab.frontMaterialName || cab.frontColor
  const allFront = !isCarcassCabinet(cab) && !APPLIANCE_SUBTYPES.includes(cab.subtype)
    || (['Open Shelf', 'Glass Door'].includes(cab.subtype) && cab.openBoxMaterialSource === 'front')
  return (allFront && front) || cab.carcassMaterialName || cab.material
}

function hasCountertop(cab) {
  const isBase  = cab.category === 'base' || cab.category === 'vanity' || cab.category === 'corner' || cab.subtype === 'Freestanding Dishwasher'
  const isShelf = cab.subtype === 'Shelf' || cab.subtype === 'Open Shelf' || cab.subtype === 'Filler' || cab.subtype === 'Panel' || cab.subtype === 'Toe Kick'
  return (isBase && !isShelf) || (cab.subtype === 'Filler' && cab.height === cab.baseHeight)
}

// Fillers/Panels/Toe Kicks/Shelves are real cut boards -- just a single flat piece
// at its own size, not a full box -- so they're priced as board area only. No
// hardware, no CNC/labor line (those price a full cabinet's box+door job, not a
// one-piece cut), matching how the master cut list treats them too. They're a
// single visible piece with no separate carcass/back -- priced by front material.
function priceFlatPiece(cab, prices, materialsMap, t, wasteDefault = 0) {
  const { width, depth } = nonCarcassPieceDims(cab)
  const pricePerM2 = materialPricePerM2(cab.frontMaterialCode, materialsMap, prices, cab.material)
  const m2 = (width * depth) / 1e6
  const piece = boardRow(t('proposalTab.breakdownPieceBoard'), m2, pricePerM2, wastePctFor(cab.frontMaterialCode, materialsMap, wasteDefault), t)
  const boardCost = piece.cost
  const breakdown = [piece.row]
  let materialCost = boardCost
  const cutParts = [cutPart(cab.frontMaterialCode, boardMatKey(cab.material), m2)]

  // Fillers and Side Panels are banded all round in the front color, matching
  // the master cut list (flatPieceEdgeBanding).
  if (Object.keys(flatPieceEdgeBanding(cab)).length > 0) {
    const pieceEbM = 2 * (width + depth) / 1000
    const pieceEbCost = parseFloat((pieceEbM * prices.edge_banding_m).toFixed(3))
    breakdown.push({ label: t('proposalTab.breakdownEdgeBand'), qty: pieceEbM.toFixed(2) + ' ' + t('proposalTab.unitM'), unit: prices.edge_banding_m, cost: pieceEbCost })
    materialCost = parseFloat((materialCost + pieceEbCost).toFixed(3))
  }

  // A Filler also needs its fixing cleat (see fillerCleatDims) -- carcass-material
  // board plus a front edge band matching the filler's own front. Matches the
  // master cut list's "Filler Fixing Cleat" piece so cut list and cost agree.
  if (cab.subtype === 'Filler') {
    const cleat = fillerCleatDims(cab)
    const cleatPricePerM2 = materialPricePerM2(cab.carcassMaterialCode, materialsMap, prices, cab.material)
    const cleatM2 = (cleat.width * cleat.depth) / 1e6
    const cleatLine = boardRow(t('proposalTab.breakdownFillerCleatBoard'), cleatM2, cleatPricePerM2, wastePctFor(cab.carcassMaterialCode, materialsMap, wasteDefault), t)
    const cleatCost = cleatLine.cost
    const ebLengthM = cleat.width / 1000
    const ebCost = parseFloat((ebLengthM * prices.edge_banding_m).toFixed(3))
    breakdown.push(
      cleatLine.row,
      { label: t('proposalTab.breakdownFillerCleatEdge'), qty: ebLengthM.toFixed(2) + ' ' + t('proposalTab.unitM'), unit: prices.edge_banding_m, cost: ebCost },
    )
    materialCost = parseFloat((materialCost + cleatCost + ebCost).toFixed(3))
    cutParts.push(cutPart(cab.carcassMaterialCode, boardMatKey(cab.material), cleatM2))
  }

  return { materialCost, hardwareCost: 0, total: parseFloat(materialCost.toFixed(2)), breakdown, cutParts }
}

// A wood-box drawer system needs manufactured board (sides/back at 12mm, base at
// 8mm HDF) priced like any other cut part; an integrated metal-sided system (LEGRABOX/
// TANDEMBOX) has no wood parts at all -- either way, the runner hardware itself is
// priced per the specific drawer system's own catalog rate (falling back to a generic
// rate when that system has no price set yet).
function priceDrawerBox(result, drawerSystemsCatalog, prices, t, materialsMap = {}, wasteDefault = 0) {
  if (!result.drawerBox || result.drawerFronts.length === 0) return { cost: 0, rows: [], cutParts: [] }
  const rows = []
  const cutParts = []
  const box = result.drawerBox
  const sysEntry = drawerSystemsCatalog.find(s => s.name === box.system)
  const runnerSizes = result.hardware.runner_sizes
  let runnerCost = 0

  if (runnerSizes && (runnerSizes.M > 0 || runnerSizes.C > 0)) {
    // Metal-sided (LEGRABOX-style) box: M and C are different runner heights with
    // different prices -- fall back size-by-size to the system's flat price, then
    // to the generic default, rather than pricing every runner the same.
    const fallback = sysEntry?.price_per_set != null ? Number(sysEntry.price_per_set) : prices.drawer_runner_pc
    const priceM = sysEntry?.price_per_set_m != null ? Number(sysEntry.price_per_set_m) : fallback
    const priceC = sysEntry?.price_per_set_c != null ? Number(sysEntry.price_per_set_c) : fallback
    if (runnerSizes.M > 0) {
      const mCost = parseFloat((priceM * runnerSizes.M).toFixed(3))
      rows.push({ label: t('proposalTab.breakdownDrawerRunnersM', { system: box.system }), qty: runnerSizes.M + ' ' + t('proposalTab.unitPcs'), unit: priceM, cost: mCost })
      runnerCost += mCost
    }
    if (runnerSizes.C > 0) {
      const cCost = parseFloat((priceC * runnerSizes.C).toFixed(3))
      rows.push({ label: t('proposalTab.breakdownDrawerRunnersC', { system: box.system }), qty: runnerSizes.C + ' ' + t('proposalTab.unitPcs'), unit: priceC, cost: cCost })
      runnerCost += cCost
    }
  } else {
    const perSet = sysEntry?.price_per_set != null ? Number(sysEntry.price_per_set) : prices.drawer_runner_pc
    runnerCost = parseFloat((perSet * box.count).toFixed(3))
    rows.push({ label: t('proposalTab.breakdownDrawerRunners', { system: box.system }), qty: box.count + ' ' + t('proposalTab.unitPcs'), unit: perSet, cost: runnerCost })
  }
  let cost = runnerCost

  if (box.parts_per_drawer) {
    const drawerMats = resolveDrawerMaterials()
    box.parts_per_drawer.forEach(p => {
      const m2 = p.width * p.depth * p.qty / 1e6 * box.count
      cutParts.push(p.role === 'bottom' || p.name.includes('HDF')
        ? cutPart(drawerMats.bottom.materialCode, 'hdf8_m2', m2)
        : cutPart(drawerMats.box.materialCode, 'board12_m2', m2))
    })
    const boardParts = box.parts_per_drawer.filter(p => !p.name.includes('HDF'))
    const hdfParts = box.parts_per_drawer.filter(p => p.name.includes('HDF'))
    if (boardParts.length > 0) {
      const m2_12 = boardParts.reduce((s, p) => s + (p.width * p.depth * p.qty / 1e6), 0) * box.count
      const line = boardRow(t('proposalTab.breakdownDrawerBoxBoard'), m2_12, prices.board12_m2, wastePctFor(drawerMats.box.materialCode, materialsMap, wasteDefault), t)
      rows.push(line.row)
      cost += line.cost
    }
    if (hdfParts.length > 0) {
      const m2_8 = hdfParts.reduce((s, p) => s + (p.width * p.depth * p.qty / 1e6), 0) * box.count
      const line = boardRow(t('proposalTab.breakdownDrawerBoxHdf'), m2_8, prices.hdf8_m2, wastePctFor(drawerMats.bottom.materialCode, materialsMap, wasteDefault), t)
      rows.push(line.row)
      cost += line.cost
    }
  }
  return { cost, rows, cutParts }
}

// ─── Price a single cabinet ────────────────────────────────────────────────
function priceCabinet(cab, prices, materialsMap, drawerSystemsCatalog, t, wasteDefault = 0) {
  if (!isCarcassCabinet(cab)) {
    // Purchased appliances (Fridge, Freestanding Oven/Fridge/Dishwasher/Hood, wall
    // Appliance) aren't sold through WoodCalc today -- design/space-planning
    // placeholders only, no cost. Oven Tower/Double Oven are NOT in this branch
    // (isCarcassCabinet is true for them) -- their carcass is fabricated and
    // priced like any tall cabinet below; only the oven unit itself is unpriced.
    if (APPLIANCE_SUBTYPES.includes(cab.subtype)) return ZERO_COST
    return priceFlatPiece(cab, prices, materialsMap, t, wasteDefault)
  }

  let result
  try {
    // cabinetConfig() carries doorStyle/doorCount/subtype/zonePreset through so
    // subtype-specific front rules (Blind's narrower door, Hob + Oven's no-wood-
    // door front, a Drawers cabinet's chosen interior layout, etc.) price the
    // same way they're cut.
    result = calculateCabinet(cabinetConfig(cab))
  } catch { return ZERO_COST }

  const breakdown = []

  // Material cost -- split three ways: carcass panels price by the selected carcass
  // material, front-facing panels (doors, drawer fronts, and any fixed "Front panel"
  // pieces -- visible, not structural) price by the selected front material, and the HDF back prices by
  // its own stock material (company default or the cabinet's override), falling back to the generic HDF rate.
  const carcassPricePerM2 = materialPricePerM2(cab.carcassMaterialCode, materialsMap, prices, cab.material)
  const frontPricePerM2   = materialPricePerM2(cab.frontMaterialCode, materialsMap, prices, cab.material)
  const panels18 = result.panels.filter(p => p.thickness === 18 && panelFace(p) === 'carcass')
  const frontPanels18 = result.panels.filter(p => p.thickness === 18 && panelFace(p) === 'front')
  const panels8  = result.panels.filter(isBackPanel)
  const m2_18 = panels18.reduce((s, p) => s + (p.width * p.depth * p.qty / 1e6), 0)
  const m2_8  = panels8.reduce((s,  p) => s + (p.width * p.depth * p.qty / 1e6), 0)
  const frontPanelM2 = frontPanels18.reduce((s, p) => s + (p.width * p.depth * p.qty / 1e6), 0)
  const woodDoors = result.doors.filter(d => !d.glassDoor)
  const glassDoors = result.doors.filter(d => d.glassDoor)
  const doorM2 = woodDoors.reduce((s, d) => s + (d.width * d.height / 1e6), 0)
  const drawerFrontM2 = result.drawerFronts.reduce((s, d) => s + (d.width * d.height / 1e6), 0)

  const carcassLine = boardRow(t('proposalTab.breakdownCarcassBoard'), m2_18, carcassPricePerM2, wastePctFor(cab.carcassMaterialCode, materialsMap, wasteDefault), t)
  const frontLine   = boardRow(t('proposalTab.breakdownDoorPanel'), doorM2 + drawerFrontM2 + frontPanelM2, frontPricePerM2, wastePctFor(cab.frontMaterialCode, materialsMap, wasteDefault), t)
  const boardCost   = carcassLine.cost
  const doorMatCost = frontLine.cost
  const hdfGrossM2  = panels8.reduce((s, p) => s
    + (p.width * p.depth * p.qty / 1e6) * (1 + wastePctFor(p.materialCode, materialsMap, wasteDefault) / 100), 0)
  const hdfCost     = parseFloat(panels8.reduce((s, p) => s
    + (p.width * p.depth * p.qty / 1e6) * (1 + wastePctFor(p.materialCode, materialsMap, wasteDefault) / 100)
    * materialPricePerM2(p.materialCode, materialsMap, prices, 'hdf', 'hdf8_m2'), 0).toFixed(3))
  const hdfUnit     = hdfGrossM2 > 0 ? parseFloat((hdfCost / hdfGrossM2).toFixed(3)) : prices.hdf8_m2
  const hdfWastePct = m2_8 > 0 ? (hdfGrossM2 / m2_8 - 1) * 100 : 0
  const hdfLine     = boardRow(t('proposalTab.breakdownHdf8'), m2_8, hdfUnit, hdfWastePct, t)

  // One edge band line per band: the carcass material and the cabinet's front material.
  const edgeRows = Object.entries(edgeBandingByMaterialMm(result, cab.doorStyle,
    cab.carcassMaterialName || cab.carcassColor || 'Carcass', cab.frontMaterialName || cab.frontColor || 'Front'))
    .map(([mat, mm]) => ({ mat, m: mm / 1000, cost: parseFloat((mm / 1000 * prices.edge_banding_m).toFixed(3)) }))
  const edgeCost = edgeRows.reduce((s, r) => s + r.cost, 0)

  const { cost: drawerBoxCost, rows: drawerBoxRows, cutParts: drawerCutParts } = priceDrawerBox(result, drawerSystemsCatalog, prices, t, materialsMap, wasteDefault)

  const cutParts = [
    cutPart(cab.carcassMaterialCode, boardMatKey(cab.material), m2_18),
    cutPart(cab.frontMaterialCode, boardMatKey(cab.material), doorM2 + drawerFrontM2 + frontPanelM2),
    ...panels8.map(p => cutPart(p.materialCode, 'hdf8_m2', p.width * p.depth * p.qty / 1e6)),
    ...drawerCutParts,
  ]

  // Glass shelves (wall cabinets / open boxes) -- priced by the company's glass
  // material, same pieces the master cut list lists. Rooms saved before glass
  // had a price carry no glass_m2, so fall back to the default rate.
  const glass = glassShelfSpec(cab)
  const glassM2 = glass ? glass.qty * glass.width * glass.depth / 1e6 : 0
  const glassPricePerM2 = materialPricePerM2(glass?.materialCode, materialsMap,
    { glass_m2: prices.glass_m2 ?? DEFAULT_PRICES.glass_m2 }, 'glass', 'glass_m2')
  const glassCost = parseFloat((glassM2 * glassPricePerM2).toFixed(3))

  // Aluminium glass doors: the supplier quotes per m² of outer door size, profile included.
  const glassDoorM2 = glassDoors.reduce((s, d) => s + (d.width * d.height / 1e6), 0)
  const glassDoorPricePerM2 = materialPricePerM2(getCompanyGlassDoor().materialCode, materialsMap,
    { glass_door_m2: prices.glass_door_m2 ?? DEFAULT_PRICES.glass_door_m2 }, 'glass', 'glass_door_m2')
  const glassDoorCost = parseFloat((glassDoorM2 * glassDoorPricePerM2).toFixed(3))

  const materialCost = boardCost + hdfCost + doorMatCost + edgeCost + drawerBoxCost + glassCost + glassDoorCost
  breakdown.push(carcassLine.row)
  breakdown.push({ ...hdfLine.row, cost: hdfCost })
  breakdown.push(frontLine.row)
  edgeRows.forEach(r => breakdown.push({ label: `${t('proposalTab.breakdownEdgeBand')} · ${r.mat}`, qty: r.m.toFixed(2) + ' ' + t('proposalTab.unitM'), unit: prices.edge_banding_m, cost: r.cost }))
  drawerBoxRows.forEach(r => breakdown.push(r))
  if (glassDoors.length) breakdown.push({ label: t('proposalTab.breakdownGlassDoors', { count: glassDoors.length }), qty: glassDoorM2.toFixed(3) + ' ' + t('proposalTab.unitM2'), unit: glassDoorPricePerM2, cost: glassDoorCost })
  if (glass) breakdown.push({ label: t('proposalTab.breakdownGlassShelves', { count: glass.qty }), qty: glassM2.toFixed(3) + ' ' + t('proposalTab.unitM2'), unit: glassPricePerM2, cost: glassCost })

  // Hardware cost
  const h = result.hardware
  const hingeCost    = parseFloat(((h.hinges || 0)     * prices.hinge_pc).toFixed(3))
  const legCost      = parseFloat(((h.legs || 0)       * prices.leg_pc).toFixed(3))
  const confirmCost  = parseFloat(((h.confirmats || 0) * prices.confirmat_pc).toFixed(3))
  const dowelCost    = parseFloat(((h.dowels || 0)     * prices.dowel_pc).toFixed(3))
  const screwCost    = parseFloat(((h.back_screws || 0)* prices.back_screw_pc).toFixed(3))
  const handleCost   = parseFloat(((h.handles || 0)    * prices.handle_pc).toFixed(3))
  const softCost     = parseFloat(((h.tip_on || 0)     * prices.soft_close_pc).toFixed(3))
  const grillePrice  = prices.vent_grille_pc ?? DEFAULT_PRICES.vent_grille_pc
  const grilleCost   = parseFloat(((h.vent_grilles || 0) * grillePrice).toFixed(3))
  // LED strip lighting (interior, under-cabinet, under-shelf), priced per meter.
  // Rooms saved before LEDs had a price carry no led_strip_m: use the default.
  const railPrice = prices.hanging_rail_m ?? DEFAULT_PRICES.hanging_rail_m
  const bracketPrice = prices.hanging_bracket_pc ?? DEFAULT_PRICES.hanging_bracket_pc
  const railCost = parseFloat(((h.hanging_rail_m || 0) * railPrice).toFixed(3))
  const bracketCost = parseFloat(((h.hanging_brackets || 0) * bracketPrice).toFixed(3))
  const ledM = ledStripMetersFor(cab)
  const ledPrice = prices.led_strip_m ?? DEFAULT_PRICES.led_strip_m
  const ledCost = parseFloat((ledM * ledPrice).toFixed(3))
  // Accessories (lift-ups, corner fittings, pull-outs) priced per set from the
  // snapshot taken when they were added to the cabinet.
  const acc = accessoryCost(cab, { materialsMap })
  const hardwareCost = hingeCost + legCost + confirmCost + dowelCost + screwCost + handleCost + softCost + grilleCost + ledCost + railCost + bracketCost + acc.total

  breakdown.push({ label: t('proposalTab.breakdownHinges'),      qty: (h.hinges || 0)     + ' ' + t('proposalTab.unitPcs'), unit: prices.hinge_pc,     cost: hingeCost })
  breakdown.push({ label: t('proposalTab.breakdownLegs'),        qty: (h.legs || 0)       + ' ' + t('proposalTab.unitPcs'), unit: prices.leg_pc,       cost: legCost })
  breakdown.push({ label: t('proposalTab.breakdownConfirmats'),  qty: (h.confirmats || 0) + ' ' + t('proposalTab.unitPcs'), unit: prices.confirmat_pc, cost: confirmCost })
  breakdown.push({ label: t('proposalTab.breakdownHandles'),     qty: (h.handles || 0)    + ' ' + t('proposalTab.unitPcs'), unit: prices.handle_pc,    cost: handleCost })
  if (h.hanging_brackets) {
    breakdown.push({ label: t('proposalTab.breakdownHangingRail'), qty: (h.hanging_rail_m || 0).toFixed(2) + ' ' + t('proposalTab.unitM'), unit: railPrice, cost: railCost })
    breakdown.push({ label: t('proposalTab.breakdownHangingBrackets'), qty: h.hanging_brackets + ' ' + t('proposalTab.unitPcs'), unit: bracketPrice, cost: bracketCost })
  }
  if (ledM > 0) breakdown.push({ label: t('proposalTab.breakdownLedStrip'), qty: ledM.toFixed(2) + ' ' + t('proposalTab.unitM'), unit: ledPrice, cost: ledCost })
  if (h.vent_grilles) breakdown.push({ label: t('proposalTab.breakdownVentGrilles'), qty: h.vent_grilles + ' ' + t('proposalTab.unitPcs'), unit: grillePrice, cost: grilleCost })
  acc.rows.forEach(r => breakdown.push({
    label: r.unpriced ? `${r.name} (${t('accessories.noPrice')})` : r.name,
    qty: r.qty + ' ' + t('accessories.sets'), unit: r.unit, cost: r.cost,
  }))

  // Cutting & edge banding (per board) and assembly (per cabinet) are priced for
  // the whole room in computeProposalTotals, not here.
  let total = parseFloat((materialCost + hardwareCost).toFixed(2))
  if (!Number.isFinite(total)) {
    return ZERO_COST
  }
  return { materialCost: parseFloat(materialCost.toFixed(2)), hardwareCost: parseFloat(hardwareCost.toFixed(2)), total, breakdown, cutParts, assembled: true }
}

// ─── Section header ────────────────────────────────────────────────────────
// ─── Whole-proposal totals ─────────────────────────────────────────────────
// Pure so KitchenPlannerModule can compute the same grand total without this tab
// being mounted -- the saved room total (shown on the project's room cards) must
// match what the Proposal tab shows even when the room is saved from another tab.
export function defaultProposalExtras(t, cabinetCount) {
  return [
    { id: 3, label: t('extras.delivery'),     qty: 1, unitPrice: DEFAULT_PRICES.delivery },
    { id: 4, label: t('extras.installation'), qty: cabinetCount || 1, unitPrice: DEFAULT_PRICES.installation_cab },
  ]
}

// Labels for parts cut from a generic board type (no catalog material picked).
const GENERIC_BOARD_LABEL = {
  sheet18_m2: 'proposalTab.particleboard18', sheet18_ply_m2: 'proposalTab.plywood18',
  sheet18_mdf_m2: 'proposalTab.mdf18', hdf8_m2: 'proposalTab.hdf8', board12_m2: 'proposalTab.board12',
}

// Total cut part area per material across every priced cabinet.
function cutAreasByMaterial(pricedCabinets, materialsMap, t) {
  const areas = {}
  pricedCabinets.forEach(c => (c.pricing.cutParts || []).forEach(p => {
    if (!(p.m2 > 0)) return
    const key = p.code || `generic:${p.genericKey}`
    const label = p.code ? (materialsMap[p.code]?.name || p.code) : t(GENERIC_BOARD_LABEL[p.genericKey] || 'proposalTab.particleboard18')
    if (!areas[key]) areas[key] = { code: p.code, label, m2: 0 }
    areas[key].m2 += p.m2
  }))
  return areas
}

// Folds the room's cutting & edge banding (charged per board) and assembly
// (charged per cabinet) into each cabinet's own price. Cutting is shared by
// each cabinet's cut part area; any rounding remainder goes on the cabinet with
// the most area so the shares add up to the board total exactly.
function allocateProductionServices(pricedCabinets, cutting, productionPricing, t) {
  const areaOf = c => (c.pricing.cutParts || []).reduce((s, p) => s + (p.m2 > 0 ? p.m2 : 0), 0)
  const areas = pricedCabinets.map(areaOf)
  const totalArea = areas.reduce((s, a) => s + a, 0)
  const shares = areas.map(a => totalArea > 0 ? Math.round(cutting.total * a / totalArea * 100) / 100 : 0)
  if (totalArea > 0) {
    const remainder = Math.round((cutting.total - shares.reduce((s, v) => s + v, 0)) * 100) / 100
    if (remainder !== 0) {
      const largest = areas.indexOf(Math.max(...areas))
      shares[largest] = Math.round((shares[largest] + remainder) * 100) / 100
    }
  }
  const ratePerM2 = totalArea > 0 ? cutting.total / totalArea : 0

  const cabinets = pricedCabinets.map((cab, i) => {
    const cuttingShare = shares[i]
    const assemblyCost = cab.pricing.assembled
      ? productionPricing.assembly_cab * productionPricing.category_multipliers[assemblyCategory(cab)]
      : 0
    if (!(cuttingShare > 0) && !(assemblyCost > 0)) return { ...cab, pricing: { ...cab.pricing, cuttingCost: 0, assemblyCost: 0, productionCost: 0 } }
    const breakdown = [...cab.pricing.breakdown]
    if (cuttingShare > 0) breakdown.push({ label: t('proposalTab.breakdownCuttingShare'), qty: areas[i].toFixed(3) + ' ' + t('proposalTab.unitM2'), unit: ratePerM2, cost: cuttingShare })
    if (assemblyCost > 0) breakdown.push({ label: t('proposalTab.breakdownAssembly'), qty: '1 ' + t('proposalTab.unitPcs'), unit: assemblyCost, cost: assemblyCost })
    const productionCost = Math.round((cuttingShare + assemblyCost) * 100) / 100
    return { ...cab, pricing: { ...cab.pricing, breakdown, cuttingCost: cuttingShare, assemblyCost, productionCost,
      total: Math.round((cab.pricing.total + productionCost) * 100) / 100 } }
  })
  const allocated = shares.reduce((s, v) => s + v, 0)
  return { cabinets, unallocatedCutting: Math.round((cutting.total - allocated) * 100) / 100 }
}

// prices: the proposal's own material/hardware price overrides (saved with the
// room). production: the company's cutting/assembly/overhead settings.
// sheetUsage: actual sheets from the room's optimized cutting jobs, if any.
export function computeProposalTotals({ cabinets, prices: savedPrices, margin = 30, extras = [], materialsMap = {}, drawerSystemsCatalog = [], countertopMat, backsplashLm = 0, backsplashHeight = 0, skirting = {}, skirtingHeight = 0, production, sheetUsage = [], discount = null, placedItems = [], t }) {
  // Older saved proposals may lack newer price keys -- fill them from the defaults.
  const prices = { ...DEFAULT_PRICES, ...(savedPrices || {}) }
  const productionPricing = normalizeProductionPricing(production)
  const badgeNums = cabinetBadges(cabinets)
  const baseCabinets = cabinets.map(cab => {
    const pricing = priceCabinet(cab, prices, materialsMap, drawerSystemsCatalog, t, productionPricing.waste_pct)
    if (!cab.panelOverrides) return { ...cab, num: badgeNums.get(cab.id), pricing }
    const rateFor = (face) => {
      const code = face === 'front' ? cab.frontMaterialCode : cab.carcassMaterialCode
      return { rate: materialPricePerM2(code, materialsMap, prices, cab.material), wastePct: wastePctFor(code, materialsMap, productionPricing.waste_pct) }
    }
    return { ...cab, num: badgeNums.get(cab.id), pricing: withEditedPanels(pricing, kitchenEdits(cab), { rateFor, production: productionPricing, t }) }
  })

  const cutting  = cuttingCost(cutAreasByMaterial(baseCabinets, materialsMap, t), materialsMap, productionPricing, sheetUsage)
  const assembly = assemblyCost(baseCabinets.filter(c => c.pricing.assembled), productionPricing)
  const { cabinets: pricedCabinets, unallocatedCutting } = allocateProductionServices(baseCabinets, cutting, productionPricing, t)

  // Backsplash: real board area (linear meters drawn × chosen height) priced by
  // the countertop's own material (same slab it's cut from), falling back to a
  // generic worktop rate when that material has no specific catalog price.
  const backsplashPricePerM2 = materialPricePerM2(countertopMat?.code, materialsMap, prices, null, 'worktop_m2')
  const backsplashM2   = backsplashLm * (backsplashHeight / 1000)
  const backsplashCost = parseFloat((backsplashM2 * backsplashPricePerM2).toFixed(2))

  // Countertop: linear meters = combined width of every base/vanity/corner
  // cabinet and base-height filler (see hasCountertop), priced per running
  // meter at the selected countertop material's catalog rate (see
  // materialPricePerLm) -- not a flat guessed quantity/price.
  const countertopLm         = cabinets.filter(hasCountertop).reduce((s, c) => s + countertopRunMm(c), 0) / 1000
  const countertopPricePerLm = materialPricePerLm(countertopMat?.code, materialsMap, prices.countertop_lm)
  const countertopCost       = parseFloat((countertopLm * countertopPricePerLm).toFixed(2))

  const skirtingEntries = Object.entries(skirting || {})
  const isPvcSkirting   = k => k.startsWith('pvc_')
  const skirtingPvcM    = skirtingEntries.filter(([k]) => isPvcSkirting(k)).reduce((s, [, d]) => s + (d.meters || 0), 0)
  const skirtingElbows  = skirtingEntries.filter(([k]) => isPvcSkirting(k)).reduce((s, [, d]) => s + (d.elbows || 0), 0)
  const skirtingCtM     = skirtingEntries.filter(([k]) => !isPvcSkirting(k)).reduce((s, [, d]) => s + (d.meters || 0), 0)
  const skirtingLm      = skirtingPvcM + skirtingCtM
  const skirtingCost    = parseFloat((
    skirtingPvcM * prices.skirting_pvc_m +
    skirtingElbows * prices.skirting_elbow_pc +
    skirtingCtM * (skirtingHeight / 1000) * backsplashPricePerM2
  ).toFixed(2))

  const cabinetsSubtotal = pricedCabinets.reduce((s, c) => s + c.pricing.total, 0)
  const extrasSubtotal   = extras.reduce((s, e) => s + (e.qty * e.unitPrice), 0)
  const itemLines        = proposalItemLines(placedItems)
  const itemsSubtotal    = sumItemLines(itemLines)
  const costSubtotal     = cabinetsSubtotal + unallocatedCutting + extrasSubtotal + itemsSubtotal + backsplashCost + countertopCost + skirtingCost
  const overheadPct      = productionPricing.overhead_pct
  const overheadAmount   = costSubtotal * (overheadPct / 100)
  const marginBase       = costSubtotal + overheadAmount
  const marginAmount     = marginBase * (margin / 100)
  const afterMargin      = marginBase + marginAmount
  const discountType     = discount?.type === 'amount' ? 'amount' : 'percent'
  const discountValue    = Math.max(0, Number(discount?.value) || 0)
  const discountAmount   = Math.min(afterMargin, discountType === 'percent' ? afterMargin * Math.min(discountValue, 100) / 100 : discountValue)
  const afterDiscount    = afterMargin - discountAmount
  const vatAmount        = afterDiscount * 0.16
  const grandTotal       = afterDiscount + vatAmount
  return {
    pricedCabinets, backsplashM2, backsplashPricePerM2, backsplashCost,
    countertopLm, countertopPricePerLm, countertopCost, cutting, assembly, unallocatedCutting,
    skirtingLm, skirtingElbows, skirtingCost,
    cabinetsSubtotal, extrasSubtotal, itemLines, itemsSubtotal, costSubtotal, overheadPct, overheadAmount,
    marginAmount, afterMargin, discountType, discountValue, discountAmount, afterDiscount, vatAmount, grandTotal,
  }
}

function SectionTitle({ children }) {
  return (
    <div style={{ fontSize: 11, fontWeight: 700, color: '#999', textTransform: 'uppercase',
      letterSpacing: '0.08em', marginBottom: 10, marginTop: 20, paddingBottom: 6,
      borderBottom: '1px solid #F0EBE5' }}>
      {children}
    </div>
  )
}

// ─── Editable price row ────────────────────────────────────────────────────
function PriceRow({ label, value, onChange, unit = 'JD' }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '5px 0', borderBottom: '1px solid #F7F4F0' }}>
      <span style={{ fontSize: 11, color: '#555' }}>{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <input type="number" value={value} step="0.01" min="0"
          onChange={e => onChange(parseFloat(e.target.value) || 0)}
          style={{ width: 64, padding: '3px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
            fontSize: 11, textAlign: 'right', outline: 'none', color: DARK }} />
        <span style={{ fontSize: 10, color: '#aaa', minWidth: 24 }}>{unit}</span>
      </div>
    </div>
  )
}

function NumInput({ value, onChange, width = 56, step = '0.01' }) {
  return (
    <input type="number" value={value} step={step} min="0"
      onChange={e => onChange(parseFloat(e.target.value) || 0)}
      style={{ width, padding: '3px 5px', border: '1.5px solid #E0DAD4', borderRadius: 5,
        fontSize: 11, textAlign: 'right', outline: 'none', color: DARK }} />
  )
}

// One-line breakdowns under a Summary row: boards per size x rate, and
// cabinets per assembly category x rate. Shared by the tab and the PDF/Excel.
function cuttingLines(cutting, t, fmt) {
  return cutting.bySize.map(s => {
    const size = `${s.board.width}×${s.board.height}`
    const actual = s.materials.some(m => m.source === 'cutting_job')
    const line = t(s.fromTable ? 'proposalTab.cuttingSizeLine' : 'proposalTab.cuttingSizeLineM2', { boards: s.boards, size, rate: fmt(s.rate) })
    return { text: actual ? `${line} · ${t('proposalTab.fromCuttingJob')}` : line, cost: s.cost,
      detail: s.materials.map(m => `${m.label} (${m.boards})`).join(', ') }
  })
}

// ─── Extra line item ───────────────────────────────────────────────────────
function ExtraItem({ item, onChange, onDelete }) {
  const { t } = useTranslation()
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
      <input value={item.label} onChange={e => onChange({ ...item, label: e.target.value })}
        placeholder={t('proposalTab.descriptionPlaceholder')}
        style={{ flex: 1, padding: '5px 7px', border: '1.5px solid #E0DAD4', borderRadius: 5,
          fontSize: 11, outline: 'none', color: DARK }} />
      <input type="number" value={item.qty} min="0" step="0.1"
        onChange={e => onChange({ ...item, qty: parseFloat(e.target.value) || 0 })}
        style={{ width: 50, padding: '5px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
          fontSize: 11, textAlign: 'right', outline: 'none', color: DARK }} />
      <input type="number" value={item.unitPrice} min="0" step="0.01"
        onChange={e => onChange({ ...item, unitPrice: parseFloat(e.target.value) || 0 })}
        style={{ width: 64, padding: '5px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
          fontSize: 11, textAlign: 'right', outline: 'none', color: DARK }} />
      <span style={{ fontSize: 10, color: '#aaa' }}>JD</span>
      <button onClick={onDelete}
        style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#E74C3C',
          borderRadius: 5, cursor: 'pointer', padding: '3px 7px', fontSize: 12, fontWeight: 700 }}>×</button>
    </div>
  )
}

// ─── Main component ────────────────────────────────────────────────────────
export default function ProposalTab({ cabinets, countertopMat, materialsMap = {}, drawerSystemsCatalog = [], backsplashLm = 0, backsplashHeight = 0, skirting = {}, skirtingHeight = 0, projectName, initialSettings = null, onSettingsChange, sheetUsage = [], clientInfo = null, placedItems = NO_PLACED }) {
  const { t, language } = useTranslation()
  const dir = language === 'ar' ? 'rtl' : 'ltr'
  const locale = language === 'ar' ? 'ar' : 'en-GB'
  // Seeded from the project's own saved data (initialSettings, restored via the
  // project's normal Save/Load) when this project already has proposal settings
  // saved; otherwise falls back to hardcoded defaults for a brand-new proposal.
  const [prices, setPrices]           = useState(() => ({ ...DEFAULT_PRICES, ...(initialSettings?.prices || {}) }))
  const [margin, setMargin]           = useState(initialSettings?.margin ?? 30)
  const [usdRate, setUsdRate]         = useState(initialSettings?.usdRate ?? USD_RATE)
  const [discount, setDiscount]       = useState(() => ({ type: 'percent', value: 0, ...(initialSettings?.discount || {}) }))
  // id 1 was previously a hardcoded "Countertop (installed)" placeholder row
  // (flat qty 3 x 85) -- the countertop is now its own computed line below,
  // priced off the real design and the selected material's catalog rate, so
  // that stale placeholder is dropped from both fresh and previously-saved
  // proposals (addExtra always mints ids via Date.now(), never 1).
  const [extras, setExtras]           = useState((initialSettings?.extras || defaultProposalExtras(t, cabinets.length)).filter(e => e.id !== 1))
  const [customer, setCustomer]       = useState(initialSettings?.customer || { name: '', phone: '', address: '', notes: '' })
  useEffect(() => {
    if (!clientInfo) return
    setCustomer(c => {
      const next = { ...c }
      let changed = false
      for (const key of ['name', 'phone', 'address']) {
        if (!(c[key] || '').trim() && clientInfo[key]) { next[key] = clientInfo[key]; changed = true }
      }
      return changed ? next : c
    })
  }, [clientInfo])
  const [expandedCab, setExpandedCab] = useState(null)
  const [showPrices, setShowPrices]   = useState(false)
  const [showProduction, setShowProduction] = useState(false)
  const [currency, setCurrency]       = useState('JD')

  // Push every settings change up to the parent, which includes it in the
  // project's normal planner_data payload -- so the top toolbar's own Save
  // button persists these overrides like it does cabinets/room/etc., instead
  // of them living only in this component's state and resetting on reload.
  useEffect(() => {
    if (onSettingsChange) onSettingsChange({ prices, margin, usdRate, extras, customer, discount })
  }, [prices, margin, usdRate, extras, customer, discount])

  const companyStandards = useCompanyStandards()
  const branding = useCompanyBranding()
  const brandName = branding.profile?.name || ''
  // Cutting/assembly/overhead rates are company settings shared by every
  // proposal -- edited here, saved to the company (not to this room).
  const { pricing: productionRaw, update: updateProductionRaw, saving: productionSaving, error: productionError } = useProductionPricing()
  const production = normalizeProductionPricing(productionRaw)
  // Company-wide rates: only the owner or an admin may change them (the server
  // refuses anyone else), so they are read-only here for other roles.
  const canEditProduction = ['owner', 'admin'].includes(getRole())
  const updateProduction = (patch) => { if (canEditProduction) updateProductionRaw({ ...production, ...patch }) }
  const updateBoardRate = (i, patch) => updateProduction({ board_rates: production.board_rates.map((r, j) => j === i ? { ...r, ...patch } : r) })
  const updatePrice = (key, val) => setPrices(p => ({ ...p, [key]: val }))
  const updateExtra = (id, data) => setExtras(p => p.map(e => e.id === id ? data : e))
  const deleteExtra = (id) => setExtras(p => p.filter(e => e.id !== id))
  const addExtra = () => setExtras(p => [...p, { id: Date.now(), label: '', qty: 1, unitPrice: 0 }])

  const {
    pricedCabinets, backsplashM2, backsplashPricePerM2, backsplashCost,
    countertopLm, countertopPricePerLm, countertopCost,
    skirtingLm, skirtingCost,
    cutting, assembly, unallocatedCutting, cabinetsSubtotal, extrasSubtotal, itemLines, itemsSubtotal, costSubtotal, overheadPct, overheadAmount,
    marginAmount, afterMargin, discountType, discountValue, discountAmount, afterDiscount, vatAmount, grandTotal,
  } = useMemo(() => computeProposalTotals({
    cabinets, prices, margin, extras, materialsMap, drawerSystemsCatalog, countertopMat, backsplashLm, backsplashHeight, skirting, skirtingHeight, t,
    production: productionRaw, sheetUsage, discount, placedItems,
  }), [cabinets, prices, margin, extras, materialsMap, drawerSystemsCatalog, countertopMat, backsplashLm, backsplashHeight, skirting, skirtingHeight, t, companyStandards, productionRaw, sheetUsage, discount, placedItems])
  const discountLabel = discountType === 'percent' ? t('proposalTab.discountPercent', { pct: discountValue }) : t('proposalTab.discount')
  const grandTotalUSD    = grandTotal / usdRate


  const fmt = (n) => n.toFixed(2)
  const fmtC = (n) => currency === 'JD' ? `${fmt(n)} JD` : `$${fmt(n / usdRate)}`

  return (
    <div dir={dir} className="m-split" style={{ flex: 1, display: 'flex', overflow: 'hidden', background: '#F7F4F0' }}>

      {/* ── LEFT: Settings ── */}
      <div className="m-split-side" style={{ width: 260, background: '#fff', borderInlineEnd: '1px solid #E0DAD4',
        overflowY: 'auto', flexShrink: 0, padding: 16 }}>

        <div style={{ fontSize: 13, fontWeight: 700, color: DARK, marginBottom: 4 }}>{t('proposalTab.pricingSettings')}</div>
        <div style={{ fontSize: 11, color: '#999', marginBottom: 12 }}>{t('proposalTab.allPricesInJd')}</div>

        <button onClick={() => setShowPrices(p => !p)}
          style={{ width: '100%', padding: '7px', background: '#F7F4F0', border: '1.5px solid #E0DAD4',
            borderRadius: 7, cursor: 'pointer', fontSize: 11, fontWeight: 600, color: '#555',
            marginBottom: 10, textAlign: 'start' }}>
          {showPrices ? '▾' : '▸'} {t('proposalTab.materialHardwarePrices')}
        </button>

        {showPrices && <>
          <SectionTitle>{t('proposalTab.boardPerM2')}</SectionTitle>
          <PriceRow label={t('proposalTab.particleboard18')} value={prices.sheet18_m2}     onChange={v => updatePrice('sheet18_m2', v)} />
          <PriceRow label={t('proposalTab.plywood18')}        value={prices.sheet18_ply_m2} onChange={v => updatePrice('sheet18_ply_m2', v)} />
          <PriceRow label={t('proposalTab.mdf18')}            value={prices.sheet18_mdf_m2} onChange={v => updatePrice('sheet18_mdf_m2', v)} />
          <PriceRow label={t('proposalTab.hdf8')}             value={prices.hdf8_m2}        onChange={v => updatePrice('hdf8_m2', v)} />
          <PriceRow label={t('proposalTab.glassM2')}          value={prices.glass_m2 ?? DEFAULT_PRICES.glass_m2} onChange={v => updatePrice('glass_m2', v)} />
          <PriceRow label={t('proposalTab.glassDoorM2')}      value={prices.glass_door_m2 ?? DEFAULT_PRICES.glass_door_m2} onChange={v => updatePrice('glass_door_m2', v)} />
          <PriceRow label={t('proposalTab.board12')}          value={prices.board12_m2}     onChange={v => updatePrice('board12_m2', v)} />
          <PriceRow label={t('proposalTab.worktopFallback')}  value={prices.worktop_m2}     onChange={v => updatePrice('worktop_m2', v)} />
          <PriceRow label={t('proposalTab.countertopLmFallback')} value={prices.countertop_lm} onChange={v => updatePrice('countertop_lm', v)} unit="JD/m" />
          <SectionTitle>{t('proposalTab.finishingPerM')}</SectionTitle>
          <PriceRow label={t('proposalTab.edgeBanding')}        value={prices.edge_banding_m} onChange={v => updatePrice('edge_banding_m', v)} />
          <PriceRow label={t('proposalTab.ledStrip')}           value={prices.led_strip_m ?? DEFAULT_PRICES.led_strip_m} onChange={v => updatePrice('led_strip_m', v)} />
          <PriceRow label={t('proposalTab.skirtingPvcM')}       value={prices.skirting_pvc_m ?? DEFAULT_PRICES.skirting_pvc_m} onChange={v => updatePrice('skirting_pvc_m', v)} />
          <SectionTitle>{t('proposalTab.hardwarePerPc')}</SectionTitle>
          <PriceRow label={t('proposalTab.blumHinge')}          value={prices.hinge_pc}       onChange={v => updatePrice('hinge_pc', v)} />
          <PriceRow label={t('proposalTab.adjustableLeg')}      value={prices.leg_pc}         onChange={v => updatePrice('leg_pc', v)} />
          <PriceRow label={t('proposalTab.hangingRailM')} value={prices.hanging_rail_m ?? DEFAULT_PRICES.hanging_rail_m} onChange={v => updatePrice('hanging_rail_m', v)} />
          <PriceRow label={t('proposalTab.hangingBracketPc')} value={prices.hanging_bracket_pc ?? DEFAULT_PRICES.hanging_bracket_pc} onChange={v => updatePrice('hanging_bracket_pc', v)} />
          <PriceRow label={t('proposalTab.confirmat')}          value={prices.confirmat_pc}   onChange={v => updatePrice('confirmat_pc', v)} />
          <PriceRow label={t('proposalTab.dowel')}              value={prices.dowel_pc}       onChange={v => updatePrice('dowel_pc', v)} />
          <PriceRow label={t('proposalTab.handle')}             value={prices.handle_pc}      onChange={v => updatePrice('handle_pc', v)} />
          <PriceRow label={t('proposalTab.softCloseTipOn')}     value={prices.soft_close_pc}  onChange={v => updatePrice('soft_close_pc', v)} />
          <PriceRow label={t('proposalTab.ventGrille')}         value={prices.vent_grille_pc ?? DEFAULT_PRICES.vent_grille_pc} onChange={v => updatePrice('vent_grille_pc', v)} />
          <PriceRow label={t('proposalTab.skirtingElbowPc')}    value={prices.skirting_elbow_pc ?? DEFAULT_PRICES.skirting_elbow_pc} onChange={v => updatePrice('skirting_elbow_pc', v)} />
          <PriceRow label={t('proposalTab.drawerRunnerFallback')} value={prices.drawer_runner_pc} onChange={v => updatePrice('drawer_runner_pc', v)} />
        </>}

        <button onClick={() => setShowProduction(p => !p)}
          style={{ width: '100%', padding: '7px', background: '#F7F4F0', border: '1.5px solid #E0DAD4',
            borderRadius: 7, cursor: 'pointer', fontSize: 11, fontWeight: 600, color: '#555',
            marginBottom: 10, textAlign: 'start' }}>
          {showProduction ? '▾' : '▸'} {t('proposalTab.productionServices')}
        </button>

        {showProduction && <>
          <div style={{ fontSize: 10, color: productionError ? '#E74C3C' : '#999', marginBottom: 4 }}>
            {productionError ? t('proposalTab.settingsSaveFailed', { error: productionError })
              : productionSaving ? t('proposalTab.savingSettings')
              : canEditProduction ? t('proposalTab.productionSettingsNote') : t('proposalTab.productionSettingsAdminOnly')}
          </div>
          <fieldset disabled={!canEditProduction} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <SectionTitle>{t('proposalTab.cuttingBandingPerBoard')}</SectionTitle>
          <div style={{ display: 'flex', gap: 4, fontSize: 10, color: '#aaa', marginBottom: 4 }}>
            <span style={{ flex: 1 }}>{t('proposalTab.boardSizeMm')}</span>
            <span style={{ width: 70, textAlign: 'end' }}>{t('proposalTab.ratePerBoard')}</span>
            <span style={{ width: 22 }} />
          </div>
          {production.board_rates.map((r, i) => (
            <div key={i} style={{ display: 'flex', gap: 4, alignItems: 'center', marginBottom: 5 }}>
              <NumInput value={r.width} width={48} step="1" onChange={v => updateBoardRate(i, { width: v })} />
              <span style={{ fontSize: 10, color: '#aaa' }}>×</span>
              <NumInput value={r.height} width={48} step="1" onChange={v => updateBoardRate(i, { height: v })} />
              <span style={{ flex: 1 }} />
              <NumInput value={r.rate} width={50} onChange={v => updateBoardRate(i, { rate: v })} />
              <button onClick={() => updateProduction({ board_rates: production.board_rates.filter((_, j) => j !== i) })}
                style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#E74C3C',
                  borderRadius: 5, cursor: 'pointer', padding: '2px 6px', fontSize: 11, fontWeight: 700 }}>×</button>
            </div>
          ))}
          <button onClick={() => updateProduction({ board_rates: [...production.board_rates, { width: 0, height: 0, rate: 0 }] })}
            style={{ marginBottom: 6, padding: '4px 10px', background: '#F7F4F0', border: '1.5px solid #E0DAD4',
              borderRadius: 6, cursor: 'pointer', fontSize: 10, fontWeight: 600, color: '#666' }}>
            {t('proposalTab.addBoardSize')}
          </button>
          <PriceRow label={t('proposalTab.fallbackRateM2')} value={production.fallback_rate_m2} onChange={v => updateProduction({ fallback_rate_m2: v })} unit="JD/m²" />
          <PriceRow label={t('proposalTab.wastePercent')}   value={production.waste_pct}        onChange={v => updateProduction({ waste_pct: v })} unit="%" />
          <SectionTitle>{t('proposalTab.assemblyPerCabinet')}</SectionTitle>
          <PriceRow label={t('proposalTab.assemblyRate')} value={production.assembly_cab} onChange={v => updateProduction({ assembly_cab: v })} />
          {ASSEMBLY_CATEGORIES.map(c => (
            <PriceRow key={c} label={t('proposalTab.multiplierFor', { category: t(`proposalTab.assemblyCat_${c}`) })}
              value={production.category_multipliers[c]} unit="×"
              onChange={v => updateProduction({ category_multipliers: { ...production.category_multipliers, [c]: v } })} />
          ))}
          <SectionTitle>{t('proposalTab.overheadSection')}</SectionTitle>
          <PriceRow label={t('proposalTab.overheadPercentLabel')} value={production.overhead_pct} onChange={v => updateProduction({ overhead_pct: v })} unit="%" />
          <SectionTitle>{t('unitPanels.cncSection')}</SectionTitle>
          <PriceRow label={t('unitPanels.cncRateHour')} value={production.cnc_rate_hour} onChange={v => updateProduction({ cnc_rate_hour: v })} unit="JD/h" />
          <PriceRow label={t('unitPanels.cncCutFeed')} value={production.cnc_cut_feed_m_min} onChange={v => updateProduction({ cnc_cut_feed_m_min: v })} unit="m/min" />
          <PriceRow label={t('unitPanels.cncGrooveFeed')} value={production.cnc_groove_feed_m_min} onChange={v => updateProduction({ cnc_groove_feed_m_min: v })} unit="m/min" />
          </fieldset>
        </>}

        <button onClick={() => window.open('/catalog', '_blank')}
          style={{ width: '100%', padding: '9px', background: '#fff', border: `1.5px solid ${ACCENT}`,
            borderRadius: 7, cursor: 'pointer', fontSize: 11, fontWeight: 700, color: ACCENT,
            marginTop: 4, marginBottom: 16, textAlign: 'center' }}>
          {t('proposalTab.manageDrawerSystems')}
        </button>

        <SectionTitle>{t('proposalTab.marginCurrency')}</SectionTitle>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 11, color: '#555' }}>{t('proposalTab.margin')}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="number" value={margin} min={0} max={100} step={1}
              onChange={e => setMargin(parseFloat(e.target.value) || 0)}
              style={{ width: 52, padding: '3px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
                fontSize: 11, textAlign: 'right', outline: 'none' }} />
            <span style={{ fontSize: 10, color: '#aaa' }}>%</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 11, color: '#555' }}>{t('proposalTab.discount')}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="number" value={discount.value} min={0} step={discount.type === 'percent' ? 1 : 5}
              onChange={e => setDiscount(d => ({ ...d, value: Math.max(0, parseFloat(e.target.value) || 0) }))}
              style={{ width: 52, padding: '3px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
                fontSize: 11, textAlign: 'right', outline: 'none' }} />
            {['percent', 'amount'].map(k => (
              <button key={k} onClick={() => setDiscount(d => ({ ...d, type: k }))}
                style={{ padding: '2px 5px', fontSize: 10, fontWeight: 700, borderRadius: 4, cursor: 'pointer',
                  border: `1.5px solid ${discount.type === k ? ACCENT : '#E0DAD4'}`,
                  background: discount.type === k ? ACCENT + '15' : '#fff', color: discount.type === k ? ACCENT : '#888' }}>
                {k === 'percent' ? '%' : 'JD'}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 11, color: '#555' }}>{t('proposalTab.oneUsdEquals')}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="number" value={usdRate} min={0.01} step={0.001}
              onChange={e => setUsdRate(parseFloat(e.target.value) || 0.71)}
              style={{ width: 64, padding: '3px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
                fontSize: 11, textAlign: 'right', outline: 'none' }} />
            <span style={{ fontSize: 10, color: '#aaa' }}>JD</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
          {['JD', 'USD'].map(c => (
            <button key={c} onClick={() => setCurrency(c)}
              style={{ flex: 1, padding: '6px', border: `1.5px solid ${currency === c ? ACCENT : '#E0DAD4'}`,
                borderRadius: 6, background: currency === c ? ACCENT+'18' : '#fff',
                color: currency === c ? ACCENT : '#666', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
              {c}
            </button>
          ))}
        </div>

        <SectionTitle>{t('proposalTab.customerInfo')}</SectionTitle>
        {[['name', t('proposalTab.name')], ['phone', t('proposalTab.phone')], ['address', t('proposalTab.address')]].map(([key, label]) => (
          <div key={key} style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 10, color: '#888', marginBottom: 3 }}>{label}</div>
            <input value={customer[key]} onChange={e => setCustomer(c => ({ ...c, [key]: e.target.value }))}
              style={{ width: '100%', padding: '6px 8px', border: '1.5px solid #E0DAD4', borderRadius: 6,
                fontSize: 11, outline: 'none', boxSizing: 'border-box', color: DARK }} />
          </div>
        ))}
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 10, color: '#888', marginBottom: 3 }}>{t('proposalTab.notes')}</div>
          <textarea value={customer.notes} onChange={e => setCustomer(c => ({ ...c, notes: e.target.value }))}
            rows={3}
            style={{ width: '100%', padding: '6px 8px', border: '1.5px solid #E0DAD4', borderRadius: 6,
              fontSize: 11, outline: 'none', boxSizing: 'border-box', color: DARK, resize: 'vertical', fontFamily: 'inherit' }} />
        </div>
      </div>

      {/* ── CENTER: Proposal ── */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
        <div style={{ maxWidth: 800, margin: '0 auto' }}>

          {/* Header */}
          <div style={{ background: '#fff', borderRadius: 14, padding: 24, marginBottom: 16,
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              {branding.logoUrl ? (
                <img src={branding.logoUrl} alt="" style={{ maxHeight: 56, maxWidth: 200, objectFit: 'contain', display: 'block', marginBottom: 10 }} />
              ) : brandName ? (
                <div style={{ fontSize: 14, fontWeight: 800, color: ACCENT, marginBottom: 6 }}>{brandName}</div>
              ) : null}
              <div style={{ fontSize: 22, fontWeight: 800, color: DARK }}>{projectName}</div>
              <div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>
                {t('proposalTab.proposal')} · {new Date().toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })}
              </div>
              {countertopMat && (
                <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>
                  {t('proposalTab.countertop')} <strong style={{ color: DARK }}>{countertopMat.brand} {countertopMat.name}</strong>
                </div>
              )}
            </div>
            {customer.name && (
              <div style={{ textAlign: 'end' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: DARK }}>{customer.name}</div>
                {customer.phone && <div style={{ fontSize: 11, color: '#888' }}>{customer.phone}</div>}
                {customer.address && <div style={{ fontSize: 11, color: '#888' }}>{customer.address}</div>}
              </div>
            )}
          </div>

          {/* Cabinets table */}
          {!cabinets.length ? (
            <div style={{ background: '#fff', borderRadius: 12, padding: 40, textAlign: 'center', color: '#bbb' }}>
              <div style={{ fontSize: 40, marginBottom: 12 }}>🗄</div>
              <div style={{ fontWeight: 600 }}>{t('proposalTab.noCabinetsAdded')}</div>
            </div>
          ) : (
            <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden',
              boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 16 }}>
              <div style={{ padding: '14px 16px', borderBottom: '1px solid #F0EBE5',
                fontWeight: 700, fontSize: 13, color: DARK, display: 'flex', justifyContent: 'space-between' }}>
                <span>{t('proposalTab.cabinetsHeader', { count: cabinets.length })}</span>
                <span style={{ color: ACCENT }}>{fmtC(cabinetsSubtotal)}</span>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: '#FAFAFA' }}>
                    {[t('proposalTab.colNum'), t('proposalTab.colCabinet'), t('proposalTab.colDimensions'), t('proposalTab.colMaterial'), t('proposalTab.colCost'), ''].map((h, hi) => (
                      <th key={hi} style={{ padding: '8px 12px', textAlign: 'start',
                        fontSize: 10, fontWeight: 600, color: '#999' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pricedCabinets.map((cab) => (
                    <React.Fragment key={cab.id}>
                      <tr style={{ borderBottom: '1px solid #F7F4F0',
                        background: expandedCab === cab.id ? '#FDFAF6' : '#fff' }}>
                        <td style={{ padding: '10px 12px', fontSize: 11, color: '#bbb', fontWeight: 600 }}>
                          {String(cab.num).padStart(2,'0')}
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 12, fontWeight: 700, color: DARK }}>
                          {cab.label}
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 11, color: '#666', fontFamily: 'monospace' }}>
                          {cab.width}×{cab.height}×{cab.depth}
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 11 }}>{proposalMaterialName(cab)}</td>
                        <td style={{ padding: '10px 12px', fontSize: 12, fontWeight: 700, color: DARK }}>
                          {fmtC(cab.pricing.total)}
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <button onClick={() => setExpandedCab(expandedCab === cab.id ? null : cab.id)}
                            style={{ fontSize: 10, color: ACCENT, background: 'none', border: 'none',
                              cursor: 'pointer', fontWeight: 600 }}>
                            {expandedCab === cab.id ? t('proposalTab.hideDetail') : t('proposalTab.showDetail')}
                          </button>
                        </td>
                      </tr>
                      {expandedCab === cab.id && (
                        <tr>
                          <td colSpan={6} style={{ padding: '0 12px 12px 32px', background: '#FDFAF6' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10 }}>
                              <thead>
                                <tr>
                                  {[t('proposalTab.colItem'), t('proposalTab.colQty'), t('proposalTab.colUnitPrice'), t('proposalTab.colCost')].map((h, hi) => (
                                    <th key={hi} style={{ padding: '4px 8px', textAlign: 'start',
                                      color: '#aaa', fontWeight: 600, borderBottom: '1px solid #F0EBE5' }}>{h}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {cab.pricing.breakdown.map((row, ri) => (
                                  <tr key={ri}>
                                    <td style={{ padding: '3px 8px', color: '#555' }}>{row.label}</td>
                                    <td style={{ padding: '3px 8px', color: '#777', fontFamily: 'monospace' }}>{row.qty}</td>
                                    <td style={{ padding: '3px 8px', color: '#777' }}>{fmt(row.unit)} JD</td>
                                    <td style={{ padding: '3px 8px', fontWeight: 600, color: DARK }}>{fmt(row.cost)} JD</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            <div style={{ display: 'flex', gap: 16, marginTop: 8, fontSize: 10 }}>
                              <span>{t('proposalTab.materialLabel')} <strong>{fmt(cab.pricing.materialCost)} JD</strong></span>
                              <span>{t('proposalTab.hardwareLabel')} <strong>{fmt(cab.pricing.hardwareCost)} JD</strong></span>
                              {cab.pricing.productionCost > 0 && <span>{t('proposalTab.productionLabel')} <strong>{fmt(cab.pricing.productionCost)} JD</strong></span>}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {itemLines.length > 0 && (
            <div data-proposal-items style={{ background: '#fff', borderRadius: 12, padding: 16,
              boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: DARK, marginBottom: 12,
                display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{t('proposalTab.placedItems')}</span>
                <span style={{ color: ACCENT }}>{fmtC(itemsSubtotal)}</span>
              </div>
              {itemLines.map(l => (
                <div key={l.key} data-proposal-item={l.modelId ?? l.name} style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: '1px solid #F7F4F0', fontSize: 12 }}>
                  <span style={{ flex: 1 }}>{[l.brand, l.name].filter(Boolean).join(' ')}<span style={{ color: '#999', fontSize: 10 }}> {l.size} mm</span></span>
                  <span style={{ color: '#666' }}>{l.qty} × {fmtC(l.unitPrice)}</span>
                  <span style={{ fontWeight: 700, minWidth: 80, textAlign: 'end' }}>{fmtC(l.total)}</span>
                </div>
              ))}
            </div>
          )}

          {/* Extra line items */}
          <div style={{ background: '#fff', borderRadius: 12, padding: 16,
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: DARK, marginBottom: 12,
              display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{t('proposalTab.additionalItems')}</span>
              <span style={{ color: ACCENT }}>{fmtC(extrasSubtotal)}</span>
            </div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
              <span style={{ fontSize: 10, color: '#aaa', flex: 1 }}>{t('proposalTab.description')}</span>
              <span style={{ fontSize: 10, color: '#aaa', width: 50 }}>{t('proposalTab.colQty')}</span>
              <span style={{ fontSize: 10, color: '#aaa', width: 64 }}>{t('proposalTab.unitJd')}</span>
              <span style={{ width: 56 }} />
            </div>
            {extras.map(item => (
              <ExtraItem key={item.id} item={item}
                onChange={data => updateExtra(item.id, data)}
                onDelete={() => deleteExtra(item.id)} />
            ))}
            <button onClick={addExtra}
              style={{ marginTop: 6, padding: '6px 12px', background: '#F7F4F0',
                border: '1.5px solid #E0DAD4', borderRadius: 6, cursor: 'pointer',
                fontSize: 11, fontWeight: 600, color: '#666' }}>
              {t('proposalTab.addItem')}
            </button>
          </div>

          {/* Totals */}
          <div style={{ background: '#fff', borderRadius: 12, padding: 20,
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: DARK, marginBottom: 14 }}>{t('proposalTab.summary')}</div>
            {[
              [t('proposalTab.cabinetsSubtotal'),  cabinetsSubtotal],
              ...(unallocatedCutting > 0 ? [[t('proposalTab.cuttingRow', { boards: cutting.boards }), unallocatedCutting, cuttingLines(cutting, t, fmt)]] : []),
              ...(countertopLm > 0 ? [[t('proposalTab.countertopRow', { m: countertopLm.toFixed(2), rate: (countertopCost / countertopLm).toFixed(2) }), countertopCost]] : []),
              ...(backsplashCost > 0 ? [[t('proposalTab.backsplashRow', { m: backsplashLm.toFixed(2) }), backsplashCost]] : []),
              ...(skirtingCost > 0 ? [[t('proposalTab.skirtingRow', { m: skirtingLm.toFixed(2) }), skirtingCost]] : []),
              ...(itemLines.length ? [[t('proposalTab.placedItemsRow'), itemsSubtotal]] : []),
              [t('proposalTab.additionalItemsRow'),   extrasSubtotal],
              [t('proposalTab.costSubtotal'),      costSubtotal],
              ...(overheadPct > 0 ? [[t('proposalTab.overheadRow', { pct: overheadPct }), overheadAmount]] : []),
              [t('proposalTab.marginPercent', { margin }), marginAmount],
              [t('proposalTab.subtotalAfterMargin'), afterMargin],
              ...(discountAmount > 0 ? [[discountLabel, -discountAmount], [t('proposalTab.subtotalAfterDiscount'), afterDiscount]] : []),
              [t('proposalTab.vat16'),          vatAmount],
            ].map(([label, val, lines]) => (
              <div key={label} style={{ padding: '6px 0', borderBottom: '1px solid #F7F4F0', fontSize: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#666' }}>{label}</span>
                  <span style={{ color: DARK, fontWeight: 600 }}>{fmtC(val)}</span>
                </div>
                {lines?.map((l, li) => (
                  <div key={li} title={l.detail || undefined}
                    style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#999', paddingInlineStart: 12, marginTop: 3 }}>
                    <span>{l.text}</span>
                    <span>{fmtC(l.cost)}</span>
                  </div>
                ))}
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              marginTop: 12, padding: '14px 16px', background: ACCENT+'12',
              borderRadius: 10, border: `2px solid ${ACCENT}33` }}>
              <span style={{ fontSize: 15, fontWeight: 800, color: DARK }}>{t('proposalTab.grandTotal')}</span>
              <div style={{ textAlign: 'end' }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: ACCENT }}>{fmt(grandTotal)} JD</div>
                <div style={{ fontSize: 12, color: '#888' }}>${fmt(grandTotalUSD)} USD</div>
              </div>
            </div>
            {customer.notes && (
              <div style={{ marginTop: 12, padding: '10px 12px', background: '#F7F4F0',
                borderRadius: 8, fontSize: 11, color: '#666', fontStyle: 'italic' }}>
                {t('proposalTab.noteLabel', { notes: customer.notes })}
              </div>
            )}
          </div>

          {/* Export buttons */}
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button onClick={() => exportPDF({ projectName, customer, pricedCabinets, extras, itemLines, itemsSubtotal,
              cabinetsSubtotal, extrasSubtotal, costSubtotal, marginAmount, margin,
              countertopLm, countertopCost, backsplashLm, backsplashCost, skirtingLm, skirtingCost, cutting, assembly, unallocatedCutting, overheadPct, overheadAmount,
              afterMargin, discountAmount, discountLabel, afterDiscount, vatAmount, grandTotal, grandTotalUSD, countertopMat, t, dir, locale, logoUrl: branding.logoUrl, brandName })}
              style={{ flex: 1, padding: '12px', background: DARK, color: '#fff',
                border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
              {t('proposalTab.exportPdf')}
            </button>
            <button onClick={() => exportExcel({ projectName, customer, pricedCabinets, extras, itemLines, itemsSubtotal,
              cabinetsSubtotal, extrasSubtotal, costSubtotal, marginAmount, margin,
              countertopLm, countertopCost, backsplashLm, backsplashCost, skirtingLm, skirtingCost, cutting, assembly, unallocatedCutting, overheadPct, overheadAmount,
              afterMargin, discountAmount, discountLabel, afterDiscount, vatAmount, grandTotal, grandTotalUSD, t, locale, brandName })}
              style={{ flex: 1, padding: '12px', background: '#2AC87A', color: '#fff',
                border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
              {t('proposalTab.exportExcel')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── PDF Export ────────────────────────────────────────────────────────────
function exportPDF(data) {
  const { projectName, customer, pricedCabinets, extras, itemLines = [], itemsSubtotal = 0,
    cabinetsSubtotal, extrasSubtotal, costSubtotal, margin, marginAmount,
    countertopLm, countertopCost, backsplashLm, backsplashCost, skirtingLm = 0, skirtingCost = 0, cutting, assembly, unallocatedCutting = 0, overheadPct, overheadAmount,
    afterMargin, discountAmount = 0, discountLabel, afterDiscount, vatAmount, grandTotal, grandTotalUSD, countertopMat, t, dir, locale, logoUrl, brandName } = data

  const fmt = n => Number(n).toFixed(2)
  const date = new Date().toLocaleDateString(locale || 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const tr = (key, vars) => t ? t(key, vars) : key

  const cabRows = pricedCabinets.map((c) => `
    <tr>
      <td>${String(c.num).padStart(2,'0')}</td>
      <td>${c.label}</td>
      <td style="font-family:monospace">${c.width}×${c.height}×${c.depth}mm</td>
      <td>${proposalMaterialName(c)}</td>
      <td>${c.doorStyle}</td>
      <td style="text-align:end;font-weight:700">${fmt(c.pricing.total)} JD</td>
    </tr>`).join('')

  const extraRows = extras.map(e => `
    <tr>
      <td colspan="4">${e.label}</td>
      <td style="text-align:end">${e.qty} × ${fmt(e.unitPrice)} JD</td>
      <td style="text-align:end;font-weight:700">${fmt(e.qty * e.unitPrice)} JD</td>
    </tr>`).join('')

  const itemRows = itemLines.map(l => `
    <tr>
      <td colspan="3">${[l.brand, l.name].filter(Boolean).join(' ')}</td>
      <td style="font-family:monospace">${l.size}mm</td>
      <td style="text-align:end">${l.qty} × ${fmt(l.unitPrice)} JD</td>
      <td style="text-align:end;font-weight:700">${fmt(l.total)} JD</td>
    </tr>`).join('')

  const html = `<!DOCTYPE html><html dir="${dir || 'ltr'}"><head><meta charset="UTF-8">
  <title>${tr('proposalPdf.title')} - ${projectName}</title>
  <style>
    * { margin:0; padding:0; box-sizing:border-box }
    body { font-family: 'Inter', Arial, sans-serif; font-size: 12px; color: #1A1A1A; padding: 32px }
    h1 { font-size: 24px; font-weight: 800; margin-bottom: 4px }
    .sub { color: #888; font-size: 12px; margin-bottom: 24px }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px }
    th { background: #F7F4F0; padding: 8px 10px; text-align: start; font-size: 10px; color: #888; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em }
    td { padding: 8px 10px; border-bottom: 1px solid #F0EBE5; font-size: 12px }
    .section { font-size: 11px; font-weight: 700; color: #999; text-transform: uppercase; letter-spacing: 0.08em; margin: 20px 0 8px; padding-bottom: 6px; border-bottom: 2px solid #F0EBE5 }
    .total-row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #F0EBE5 }
    .sub-row { display: flex; justify-content: space-between; padding: 2px 0 2px 12px; font-size: 10px; color: #999 }
    .grand { background: #FDF6EC; border-radius: 10px; padding: 16px 20px; margin-top: 12px; display: flex; justify-content: space-between; align-items: center; border: 2px solid #C8902A33 }
    .grand-label { font-size: 16px; font-weight: 800 }
    .grand-amount { font-size: 26px; font-weight: 800; color: #C8902A }
    .grand-usd { font-size: 12px; color: #888; margin-top: 2px }
    .customer { float: inline-end; text-align: end; font-size: 12px; line-height: 1.6 }
    .logo { color: #C8902A; font-weight: 800; font-size: 18px; margin-bottom: 2px }
    .logo-img { max-height: 64px; max-width: 220px; object-fit: contain; display: block; margin-bottom: 10px }
    @media print { body { padding: 16px } }
  </style></head><body>
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px">
    <div>
      ${logoUrl ? `<img class="logo-img" src="${logoUrl}" alt="" />` : `<div class="logo">${brandName || 'WoodCalc'}</div>`}
      <h1>${projectName}</h1>
      <div class="sub">${tr('proposalPdf.proposalDate', { date })}${countertopMat ? tr('proposalPdf.countertop', { brand: countertopMat.brand, name: countertopMat.name }) : ''}</div>
    </div>
    ${customer.name ? `<div class="customer"><strong>${customer.name}</strong><br>${customer.phone || ''}<br>${customer.address || ''}</div>` : ''}
  </div>

  <div class="section">${tr('proposalPdf.cabinets')}</div>
  <table>
    <thead><tr><th>${tr('proposalPdf.colNum')}</th><th>${tr('proposalPdf.colCabinet')}</th><th>${tr('proposalPdf.colDimensions')}</th><th>${tr('proposalPdf.colMaterial')}</th><th>${tr('proposalPdf.colDoorStyle')}</th><th style="text-align:end">${tr('proposalPdf.colPrice')}</th></tr></thead>
    <tbody>${cabRows}</tbody>
  </table>

  ${itemLines.length ? `<div class="section">${tr('proposalTab.placedItems')}</div>
  <table>
    <thead><tr><th colspan="4">${tr('proposalPdf.colDescription')}</th><th>${tr('proposalPdf.colQtyUnit')}</th><th style="text-align:end">${tr('proposalPdf.colTotal')}</th></tr></thead>
    <tbody>${itemRows}</tbody>
  </table>` : ''}

  <div class="section">${tr('proposalPdf.additionalItems')}</div>
  <table>
    <thead><tr><th colspan="4">${tr('proposalPdf.colDescription')}</th><th>${tr('proposalPdf.colQtyUnit')}</th><th style="text-align:end">${tr('proposalPdf.colTotal')}</th></tr></thead>
    <tbody>${extraRows}</tbody>
  </table>

  <div class="section">${tr('proposalPdf.summary')}</div>
  <div style="max-width:360px;margin-inline-start:auto">
    <div class="total-row"><span>${tr('proposalTab.cabinetsSubtotal')}</span><span>${fmt(cabinetsSubtotal)} JD</span></div>
    ${unallocatedCutting > 0 ? `<div class="total-row"><span>${tr('proposalTab.cuttingRow', { boards: cutting.boards })}</span><span>${fmt(unallocatedCutting)} JD</span></div>` : ''}
    ${countertopLm > 0 ? `<div class="total-row"><span>${tr('proposalTab.countertopRow', { m: fmt(countertopLm), rate: fmt(countertopCost / countertopLm) })}</span><span>${fmt(countertopCost)} JD</span></div>` : ''}
    ${backsplashCost > 0 ? `<div class="total-row"><span>${tr('proposalTab.backsplashRow', { m: fmt(backsplashLm) })}</span><span>${fmt(backsplashCost)} JD</span></div>` : ''}
    ${skirtingCost > 0 ? `<div class="total-row"><span>${tr('proposalTab.skirtingRow', { m: fmt(skirtingLm) })}</span><span>${fmt(skirtingCost)} JD</span></div>` : ''}
    ${itemLines.length ? `<div class="total-row"><span>${tr('proposalTab.placedItemsRow')}</span><span>${fmt(itemsSubtotal)} JD</span></div>` : ''}
    <div class="total-row"><span>${tr('proposalPdf.additionalItemsRow')}</span><span>${fmt(extrasSubtotal)} JD</span></div>
    <div class="total-row"><span>${tr('proposalPdf.costSubtotal')}</span><span>${fmt(costSubtotal)} JD</span></div>
    ${overheadPct > 0 ? `<div class="total-row"><span>${tr('proposalTab.overheadRow', { pct: overheadPct })}</span><span>${fmt(overheadAmount)} JD</span></div>` : ''}
    <div class="total-row"><span>${tr('proposalPdf.marginPercent', { margin })}</span><span>${fmt(marginAmount)} JD</span></div>
    <div class="total-row"><span>${tr('proposalPdf.subtotalAfterMargin')}</span><span>${fmt(afterMargin)} JD</span></div>
    ${discountAmount > 0 ? `<div class="total-row"><span>${discountLabel}</span><span>-${fmt(discountAmount)} JD</span></div>
    <div class="total-row"><span>${tr('proposalTab.subtotalAfterDiscount')}</span><span>${fmt(afterDiscount)} JD</span></div>` : ''}
    <div class="total-row"><span>${tr('proposalPdf.vat16')}</span><span>${fmt(vatAmount)} JD</span></div>
    <div class="grand">
      <div class="grand-label">${tr('proposalPdf.grandTotal')}</div>
      <div style="text-align:end">
        <div class="grand-amount">${fmt(grandTotal)} JD</div>
        <div class="grand-usd">$${fmt(grandTotalUSD)} USD</div>
      </div>
    </div>
    ${customer.notes ? `<div style="margin-top:12px;padding:10px;background:#F7F4F0;border-radius:6px;font-style:italic;color:#666">${tr('proposalPdf.note', { notes: customer.notes })}</div>` : ''}
  </div>

  <script>window.onload = () => window.print()</script>
  </body></html>`

  const win = window.open('', '_blank')
  win.document.write(html)
  win.document.close()
}

// ─── Excel Export ──────────────────────────────────────────────────────────
function exportExcel(data) {
  const { projectName, customer, pricedCabinets, extras, itemLines = [], itemsSubtotal = 0,
    cabinetsSubtotal, extrasSubtotal, costSubtotal, margin, marginAmount,
    countertopLm, countertopCost, backsplashLm, backsplashCost, skirtingLm = 0, skirtingCost = 0, cutting, assembly, unallocatedCutting = 0, overheadPct, overheadAmount,
    afterMargin, discountAmount = 0, discountLabel, afterDiscount, vatAmount, grandTotal, grandTotalUSD, t, locale, brandName } = data

  const fmt = n => Number(n).toFixed(2)
  const tr = (key, vars) => t ? t(key, vars) : key
  const rows = []

  rows.push([`${brandName || 'WoodCalc'} — ${tr('proposalPdf.title')}`])
  rows.push([tr('proposalPdf.project'), projectName])
  rows.push([tr('proposalPdf.date'), new Date().toLocaleDateString(locale || 'en-GB')])
  if (customer.name)    rows.push([tr('proposalPdf.customer'), customer.name])
  if (customer.phone)   rows.push([tr('proposalPdf.phone'),    customer.phone])
  if (customer.address) rows.push([tr('proposalPdf.address'),  customer.address])
  rows.push([])
  rows.push([tr('proposalPdf.colNum'), tr('proposalPdf.colCabinet'), 'Width', 'Height', 'Depth', tr('proposalPdf.colMaterial'), tr('proposalPdf.colDoorStyle'), 'Material Cost (JD)', 'Hardware Cost (JD)', 'Cutting & Assembly (JD)', 'Total (JD)'])

  pricedCabinets.forEach((c) => {
    rows.push([
      c.num, c.label, c.width, c.height, c.depth, proposalMaterialName(c), c.doorStyle,
      fmt(c.pricing.materialCost), fmt(c.pricing.hardwareCost), fmt(c.pricing.productionCost || 0), fmt(c.pricing.total)
    ])
  })

  if (itemLines.length) {
    rows.push([])
    rows.push([tr('proposalTab.placedItems')])
    rows.push([tr('proposalPdf.colDescription'), 'Qty', 'Unit Price (JD)', 'Total (JD)'])
    itemLines.forEach(l => rows.push([[l.brand, l.name].filter(Boolean).join(' '), l.qty, fmt(l.unitPrice), fmt(l.total)]))
  }

  rows.push([])
  rows.push([tr('proposalPdf.additionalItems')])
  rows.push([tr('proposalPdf.colDescription'), 'Qty', 'Unit Price (JD)', 'Total (JD)'])
  extras.forEach(e => rows.push([e.label, e.qty, fmt(e.unitPrice), fmt(e.qty * e.unitPrice)]))

  rows.push([])
  rows.push([tr('proposalPdf.summary')])
  rows.push([`${tr('proposalTab.cabinetsSubtotal')} (JD)`,   fmt(cabinetsSubtotal)])
  if (unallocatedCutting > 0) {
    rows.push([`${tr('proposalTab.cuttingRow', { boards: cutting.boards })} (JD)`, fmt(unallocatedCutting)])
  }
  if (countertopLm > 0) rows.push([`${tr('proposalTab.countertopRow', { m: fmt(countertopLm), rate: fmt(countertopCost / countertopLm) })} (JD)`, fmt(countertopCost)])
  if (backsplashCost > 0) rows.push([`${tr('proposalTab.backsplashRow', { m: fmt(backsplashLm) })} (JD)`, fmt(backsplashCost)])
  if (skirtingCost > 0) rows.push([`${tr('proposalTab.skirtingRow', { m: fmt(skirtingLm) })} (JD)`, fmt(skirtingCost)])
  if (itemLines.length) rows.push([`${tr('proposalTab.placedItemsRow')} (JD)`, fmt(itemsSubtotal)])
  rows.push([`${tr('proposalPdf.additionalItemsRow')} (JD)`,    fmt(extrasSubtotal)])
  rows.push([`${tr('proposalPdf.costSubtotal')} (JD)`,         fmt(costSubtotal)])
  if (overheadPct > 0) rows.push([`${tr('proposalTab.overheadRow', { pct: overheadPct })} (JD)`, fmt(overheadAmount)])
  rows.push([`${tr('proposalPdf.marginPercent', { margin })} (JD)`, fmt(marginAmount)])
  rows.push([`${tr('proposalPdf.subtotalAfterMargin')} (JD)`, fmt(afterMargin)])
  if (discountAmount > 0) {
    rows.push([`${discountLabel} (JD)`, `-${fmt(discountAmount)}`])
    rows.push([`${tr('proposalTab.subtotalAfterDiscount')} (JD)`, fmt(afterDiscount)])
  }
  rows.push([`${tr('proposalPdf.vat16')} (JD)`,             fmt(vatAmount)])
  rows.push([`${tr('proposalPdf.grandTotal')} (JD)`,         fmt(grandTotal)])
  rows.push([`${tr('proposalPdf.grandTotal')} (USD)`,        fmt(grandTotalUSD)])
  if (customer.notes) rows.push([tr('proposalPdf.notesLabel'), customer.notes])

  const csv = rows.map(r => r.map(cell => {
    const s = String(cell ?? '')
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s
  }).join(',')).join('\n')

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = `${projectName.replace(/\s+/g, '_')}_Proposal.csv`
  a.click()
  URL.revokeObjectURL(url)
}
