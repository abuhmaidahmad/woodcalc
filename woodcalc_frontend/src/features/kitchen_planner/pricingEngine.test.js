import { describe, it, expect } from 'vitest'
import { computeProposalTotals } from './pricingEngine'
import { computeProposalTotals as fromProposalTab } from './ProposalTab'

// Locks the proposal totals for a varied kitchen, so moving the pricing code
// (ProposalTab.jsx → pricingEngine.js, for Quick Order) is proven to change
// nothing: the snapshot was recorded before the move.
const t = (k, vars) => (vars ? `${k} ${JSON.stringify(vars)}` : k)

const materialsMap = {
  OAK: { sku: 'OAK', name: 'Oak', price_per_board: '58.80', price_unit: 'board', board_width: 2800, board_height: 2100, waste_pct: '15.00', core_material: 'mdf' },
  WHT: { sku: 'WHT', name: 'White PB', price_per_board: '24.00', price_unit: 'board', board_width: 2440, board_height: 1220, waste_pct: null },
  QTZ: { sku: 'QTZ', name: 'Quartz', price_per_board: '120', price_unit: 'lm' },
}
const common = { material: 'particleboard', carcassMaterialCode: 'WHT', frontMaterialCode: 'OAK', doorStyle: 'Handle', baseHeight: 720, skirtingSides: ['front'] }
const cabinets = [
  { id: 1, category: 'base', subtype: 'Door', width: 450, height: 720, depth: 560, hingeSide: 'left', x: 0, y: 0, ...common },
  { id: 2, category: 'base', subtype: 'Door', width: 800, height: 720, depth: 560, x: 450, y: 0, ...common },
  { id: 3, category: 'base', subtype: 'Drawers', width: 600, height: 720, depth: 560, x: 1250, y: 0, drawerSystem: 'Tandem', ...common },
  { id: 4, category: 'base', subtype: 'Sink', width: 900, height: 720, depth: 560, x: 1850, y: 0, ...common },
  { id: 5, category: 'wall', subtype: 'Door', width: 600, height: 720, depth: 320, x: 0, y: 0, elevation: 1470, ledStripUnder: true, ...common, doorStyle: 'Gola' },
  { id: 6, category: 'tall', subtype: 'Pantry', width: 600, height: 2220, depth: 580, x: 2750, y: 0, ledStripInterior: true, ...common },
  { id: 7, category: 'corner', subtype: 'L-Shape', width: 900, height: 720, depth: 900, legDepth: 590, x: 3350, y: 0, ...common },
  { id: 8, category: 'base', subtype: 'Blind', width: 1000, height: 720, depth: 560, blindSide: 'right', x: 4250, y: 0, ...common },
  { id: 9, category: 'wall', subtype: 'Open Shelf', width: 600, height: 360, depth: 320, x: 600, y: 0, elevation: 1470, ...common },
  { id: 10, category: 'base', subtype: 'Filler', width: 50, height: 720, depth: 560, x: 5250, y: 0, ...common },
  { id: 11, category: 'base', subtype: 'Side Panel', width: 18, height: 720, depth: 581, x: 5300, y: 0, ...common },
]
const args = {
  cabinets, materialsMap, t, margin: 30,
  extras: [{ id: 2, label: 'Delivery', qty: 1, unitPrice: 30 }],
  countertopMat: { code: 'QTZ' }, backsplashLm: 2.4, backsplashHeight: 600,
  skirting: { pvc_front: { meters: 4.2, elbows: 2 }, ct_main: { meters: 1.2 } }, skirtingHeight: 150,
  production: { waste_pct: 20, overhead_pct: 5 }, discount: { type: 'percent', value: 5 },
  prices: { hinge_pc: 1.5, led_strip_m: 9 },
}

const round = (v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)
const summary = (r) => ({
  cabinets: r.pricedCabinets.map(c => ({ id: c.id, material: round(c.pricing.materialCost), hardware: round(c.pricing.hardwareCost), total: round(c.pricing.total), lines: c.pricing.breakdown.map(b => [b.label, b.qty, round(b.cost)]) })),
  ...Object.fromEntries(['backsplashCost', 'countertopLm', 'countertopPricePerLm', 'countertopCost', 'unallocatedCutting', 'skirtingLm', 'skirtingCost',
    'cabinetsSubtotal', 'extrasSubtotal', 'itemsSubtotal', 'costSubtotal', 'overheadAmount', 'marginAmount', 'afterMargin',
    'discountAmount', 'afterDiscount', 'vatAmount', 'grandTotal'].map(k => [k, round(r[k])])),
})

describe('proposal pricing engine', () => {
  it('is the same function ProposalTab exports', () => {
    expect(fromProposalTab).toBe(computeProposalTotals)
  })

  it('gives the same totals as before the move to pricingEngine.js', () => {
    expect(summary(computeProposalTotals(args))).toMatchSnapshot()
  })

  it('gives the same totals with no settings at all', () => {
    expect(summary(computeProposalTotals({ cabinets, t }))).toMatchSnapshot()
  })
})
