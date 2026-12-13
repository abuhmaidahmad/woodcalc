import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { computeProposalTotals } from '../kitchen_planner/ProposalTab'
import { DEFAULT_PRODUCTION_PRICING, normalizeProductionPricing } from '../kitchen_planner/productionPricing'
import { editsCost, kitchenEdits, machiningMinutes, wardrobeMachining } from './pricing'
import { priceWardrobe } from '../wardrobe/wardrobePricing'
import { computeWardrobe, defaultDesign } from '../wardrobe/wardrobeEngine'
import { normalizeStandard } from '../wardrobe/wardrobeStandard'
import { closetUnitPanels } from './closetPanels'
import { cleanOverride } from './panelOverrides'

const FIXTURE = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/module_e_acceptance.json', import.meta.url), 'utf8'))
const t = (k, p) => (p ? `${k} ${JSON.stringify(p)}` : k)
const totals = (cabinets, production = DEFAULT_PRODUCTION_PRICING) => computeProposalTotals({ cabinets, production, t })
const [edited, editedEnd] = FIXTURE.room.planner_data.cabinets
const [plain, plainEnd] = FIXTURE.plain.planner_data.cabinets

describe('pricing edited panels', () => {
  it('reads machining time from the outline and groove lengths', () => {
    expect(machiningMinutes(5000, 3000, normalizeProductionPricing({}))).toBeCloseTo(2)
  })

  it('changes the unit price of a customised unit and nothing else (acceptance b)', () => {
    const before = totals([plain, plainEnd])
    const after = totals([edited, plainEnd])
    const p0 = before.pricedCabinets[0].pricing
    const p1 = after.pricedCabinets[0].pricing
    expect(p1.total).not.toBe(p0.total)
    expect(p1.machiningCost).toBeGreaterThan(0)
    expect(p1.breakdown.some((r) => r.label.startsWith('unitPanels.priceMachining'))).toBe(true)
    expect(after.pricedCabinets[1].pricing).toEqual(before.pricedCabinets[1].pricing)
    expect(after.grandTotal).toBeGreaterThan(before.grandTotal)
  })

  it('charges more for slower grooving and less with a lower rate', () => {
    const at = (production) => totals([edited, plainEnd], normalizeProductionPricing(production)).pricedCabinets[0].pricing.machiningCost
    const base = at({})
    expect(at({ cnc_groove_feed_m_min: 1.5 })).toBeGreaterThan(base)
    expect(at({ cnc_rate_hour: 15 })).toBeCloseTo(base / 2, 2)
  })

  it('prices the shaped area of the end panel below its rectangle', () => {
    const edits = kitchenEdits(editedEnd)
    expect(edits).toHaveLength(1)
    expect(edits[0].shapedM2).toBeLessThan(edits[0].rectM2)
    const c = editsCost(edits, { rateFor: () => ({ rate: 10 }), production: normalizeProductionPricing({}) })
    expect(c.areaCost).toBeLessThan(0)
    expect(c.machiningCost).toBeGreaterThan(0)
  })

  it('leaves plain rooms priced exactly as before', () => {
    expect(kitchenEdits(plain)).toEqual([])
    expect(totals([plain, plainEnd]).pricedCabinets[0].pricing.machiningCost).toBeUndefined()
  })
})

describe('closet machining', () => {
  it('adds a machining line for edited closet panels only', () => {
    const std = normalizeStandard(null)
    const design = defaultDesign(std)
    const result = computeWardrobe(design, std)
    const production = normalizeProductionPricing({})
    expect(wardrobeMachining(design, std, production)).toBeNull()
    const door = closetUnitPanels(design, std).find((p) => p.kind === 'front')
    const { width: w, height: h } = door.size
    const source = { version: 1, holes: [], corner_treatments: [{ vertex: 2, type: 'round', size: 80 }], contour: [{ type: 'line', to: [w, 0] }, { type: 'line', to: [w, h] }, { type: 'line', to: [0, h] }, { type: 'line', to: [0, 0] }] }
    const edit = cleanOverride({ size: door.size, thickness: door.thickness, source, features: [{ id: 'f', type: 'flute_array', profile: 'v', angle: 90, depth: 3, spacing: 30, bit: 'V90' }] }, door.role)
    const machining = wardrobeMachining({ ...design, panelOverrides: { [door.role]: edit } }, std, production)
    expect(machining.panels).toBe(1)
    expect(machining.cost).toBeGreaterThan(0)
    const plainPrice = priceWardrobe(result, std)
    const price = priceWardrobe(result, std, { machining })
    expect(price.materialSubtotal).toBeCloseTo(plainPrice.materialSubtotal + price.machining.cost, 6)
    expect(plainPrice.machining).toBeUndefined()
  })
})
