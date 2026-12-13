import { hasOverrides } from './panelOverrides'
import { shapeMetrics } from './pieces'
import { kitchenUnitPanels } from './kitchenPanels'
import { closetUnitPanels } from './closetPanels'
import { closetUnits, unitOverrideState } from './sync'

const FRONT_KINDS = new Set(['door', 'drawerFront', 'panel', 'front'])
const round3 = (v) => Math.round(v * 1000) / 1000

export function machiningMinutes(cutLength, grooveLength, production) {
  const cut = cutLength / 1000 / production.cnc_cut_feed_m_min
  const groove = grooveLength / 1000 / production.cnc_groove_feed_m_min
  return cut + groove
}

export function panelEdits(panels, state) {
  const byRole = new Map(panels.map((p) => [p.role, p]))
  return Object.entries(state.applied).map(([role, ov]) => {
    const panel = byRole.get(role)
    const m = shapeMetrics(ov)
    return {
      role,
      face: FRONT_KINDS.has(panel.kind) ? 'front' : 'carcass',
      rectM2: (panel.length * panel.width) / 1e6,
      shapedM2: m.areaM2,
      cutLength: m.cutLength,
      grooveLength: m.grooveLength,
      grooveCount: m.grooveCount,
    }
  })
}

export function editsCost(edits, { rateFor, production }) {
  let areaCost = 0
  let areaDelta = 0
  let cut = 0
  let groove = 0
  edits.forEach((e) => {
    const { rate, wastePct = 0 } = rateFor(e.face)
    const delta = e.shapedM2 - e.rectM2
    areaDelta += delta
    areaCost += delta * (1 + wastePct / 100) * rate
    cut += e.cutLength
    groove += e.grooveLength
  })
  const minutes = machiningMinutes(cut, groove, production)
  const machiningCost = (minutes / 60) * production.cnc_rate_hour
  return { areaDelta, areaCost: round3(areaCost), minutes, machiningCost: round3(machiningCost), cut, groove }
}

export function withEditedPanels(pricing, edits, { rateFor, production, t }) {
  if (!edits.length || !pricing || !Number.isFinite(pricing.total)) return pricing
  const c = editsCost(edits, { rateFor, production })
  const breakdown = [...pricing.breakdown]
  if (Math.abs(c.areaDelta) > 1e-9) {
    breakdown.push({ label: t('unitPanels.priceShapedArea', { count: edits.length }), qty: `${c.areaDelta.toFixed(3)} ${t('proposalTab.unitM2')}`, unit: '', cost: c.areaCost })
  }
  if (c.minutes > 0) {
    breakdown.push({ label: t('unitPanels.priceMachining', { cut: (c.cut / 1000).toFixed(2), groove: (c.groove / 1000).toFixed(2) }), qty: `${c.minutes.toFixed(1)} ${t('unitPanels.minutes')}`, unit: production.cnc_rate_hour, cost: c.machiningCost })
  }
  const materialCost = Math.round((pricing.materialCost + c.areaCost) * 100) / 100
  const total = Math.round((pricing.total + c.areaCost + c.machiningCost) * 100) / 100
  return { ...pricing, breakdown, materialCost, machiningCost: c.machiningCost, total }
}

export function kitchenEdits(cab) {
  if (!hasOverrides(cab)) return []
  const panels = kitchenUnitPanels(cab)
  return panelEdits(panels, unitOverrideState(cab, panels))
}

export function closetEdits(unit, design, std) {
  if (!hasOverrides(unit)) return []
  const panels = closetUnitPanels(design, std)
  return panelEdits(panels, unitOverrideState(unit, panels))
}

export function wardrobeMachining(design, std, production) {
  const units = closetUnits(design)
  const edits = units
    ? units.flatMap((u) => (u.kind === 'wardrobe' ? closetEdits(u, u.design, std) : []))
    : closetEdits(design, design, std)
  if (!edits.length) return null
  const cut = edits.reduce((s, e) => s + e.cutLength, 0)
  const groove = edits.reduce((s, e) => s + e.grooveLength, 0)
  const minutes = machiningMinutes(cut, groove, production)
  return { panels: edits.length, cut, groove, minutes, cost: round3((minutes / 60) * production.cnc_rate_hour) }
}
