// Proposal pricing: cost-plus, shared by the planner's Proposal tab and Quick
// Order (docs/quick-order-spec.md). Pure functions only -- no React. Moved
// unchanged out of ProposalTab.jsx; pricingEngine.test.js locks the totals.
import { proposalItemLines, itemsSubtotal as sumItemLines } from '../library/pricing'
import { countertopRunMm } from './countertopOverhang'
import { calculateCabinet, cabinetBadges, isCarcassCabinet, cabinetConfig, nonCarcassPieceDims, fillerCleatDims, APPLIANCE_SUBTYPES, isBackPanel, panelFace, edgeBandingByMaterialMm, flatPieceEdgeBanding, glassShelfSpec, ledStripMetersFor, getCompanyGlassDoor, resolveDrawerMaterials } from './formulaEngine'
import { normalizeProductionPricing, cuttingCost, assemblyCost, assemblyCategory, wastePctFor } from './productionPricing'
import { kitchenEdits, withEditedPanels } from '../unitPanels/pricing'
import { accessoryCost } from './accessories'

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

// Whether a catalog material has a price of its own. Without one the engine
// quotes it at the generic board-type rate (DEFAULT_PRICES / the company's
// rates), so Quick Order warns before such an order is sent. A per-board price
// also needs the board size to turn it into a price per m².
export function hasCatalogPrice(mat) {
  if (!mat) return false
  const { price, unit } = catalogPrice(mat.sku, { [mat.sku]: mat })
  if (price == null) return false
  return unit !== 'board' || (mat.board_width > 0 && mat.board_height > 0)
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
export function computeProposalTotals({ cabinets, prices: savedPrices, margin = 30, extras = [], materialsMap = {}, drawerSystemsCatalog = [], countertopMat, backsplashLm = 0, backsplashHeight = 0, skirting = {}, skirtingHeight = 0, production, sheetUsage = [], discount = null, placedItems = [], countertopLm: countertopLmGiven = null, t }) {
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
  // Quick Order has no layout to measure, so it passes its own meters instead.
  const countertopLm         = countertopLmGiven != null ? Number(countertopLmGiven) || 0
    : cabinets.filter(hasCountertop).reduce((s, c) => s + countertopRunMm(c), 0) / 1000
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

// Board cost of cut pieces ({ sku, length, width, kind, name }, the work order
// piece shape): area × the material's per-m² rate × (1 + its waste %), with the
// same catalog rates and fallbacks as the proposal. Used to cost a factory's
// edits to a Quick Order's frozen BOM (the difference before/after an edit).
export function pieceMaterialCost(pieces, { materialsMap = {}, prices: savedPrices, production } = {}) {
  const prices = { ...DEFAULT_PRICES, ...(savedPrices || {}) }
  const wasteDefault = normalizeProductionPricing(production).waste_pct
  let total = 0
  ;(pieces || []).forEach(p => {
    const m2 = (Number(p.length) || 0) * (Number(p.width) || 0) / 1e6
    if (!(m2 > 0)) return
    const bottom = p.kind === 'drawer' && /bottom/i.test(p.name || '')
    const fallbackKey = p.kind === 'back' || bottom ? 'hdf8_m2' : p.kind === 'drawer' ? 'board12_m2' : null
    const rate = materialPricePerM2(p.sku, materialsMap, prices, 'particleboard', fallbackKey) || 0
    total += m2 * rate * (1 + wastePctFor(p.sku, materialsMap, wasteDefault) / 100)
  })
  return Math.round(total * 1000) / 1000
}
