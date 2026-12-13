import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { computeProposalTotals } from '../kitchen_planner/ProposalTab'
import { cabinetHeights } from '../kitchen_planner/elevations'
import { resolvePlacements, visiblePlaced } from './placement'
import { placedItemLines, proposalItemLines } from './pricing'
import PlacedItemsBom from './PlacedItemsBom'
import { cncExport } from '../kitchen_planner/machining/cncExport'

const FIXTURE = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/library/test_models/module_a_acceptance.json', import.meta.url), 'utf8'))
const { cabinets, placedModels } = FIXTURE.planner_data
const t = (k, p) => (p ? `${k} ${JSON.stringify(p)}` : k)
const totals = (placedItems, extra = {}) => computeProposalTotals({ cabinets, margin: 0, extras: [], placedItems, t, ...extra })
const vaseOf = (items) => items.find((p) => p.id === 'pm-vase')

describe('acceptance (b): the vase sits on the countertop and moves with its cabinet', () => {
  it('stands exactly on the countertop surface', () => {
    const vase = vaseOf(resolvePlacements(placedModels, cabinets, FIXTURE.countertop_thickness))
    expect(vase.z).toBe(cabinetHeights(cabinets[0]).top + FIXTURE.countertop_thickness)
    expect(vase.z).toBe(FIXTURE.expected.vase_surface_z_mm)
  })

  it('follows the cabinet when it is moved, turned or made taller', () => {
    const moved = cabinets.map((c) => (c.id === 101 ? { ...c, x: c.x + 750, y: c.y + 900, rotation: 90, height: 760 } : c))
    const vase = vaseOf(resolvePlacements(placedModels, moved, 30))
    expect(vase.x).toBeCloseTo(1300 + 750)
    expect(vase.y).toBeCloseTo(280 + 900)
    expect(vase.rotation).toBe(90)
    expect(vase.z).toBe(FIXTURE.expected.vase_surface_z_mm + 40)
  })
})

describe('acceptance (c): priced items in the BOM and proposal', () => {
  it('adds the fridge and stools to the proposal with the right total and leaves the vase out', () => {
    const lines = proposalItemLines(placedModels)
    expect(lines.map((l) => [l.name, l.qty, l.unitPrice, l.total])).toEqual([['Fridge 60', 1, 420, 420], ['Stool', 2, 60, 120]])
    const base = totals([])
    const withItems = totals(placedModels)
    expect(withItems.itemsSubtotal).toBe(FIXTURE.expected.items_subtotal)
    expect(withItems.costSubtotal - base.costSubtotal).toBeCloseTo(540, 6)
    expect(withItems.grandTotal - base.grandTotal).toBeCloseTo(540 * 1.16, 6)
  })

  it('takes the vase in once its switch is on, under margin and VAT like extras', () => {
    const on = placedModels.map((p) => (p.id === 'pm-vase' ? { ...p, inProposal: true } : p))
    const a = totals(on, { margin: 20 })
    const b = totals([], { margin: 20 })
    expect(a.itemsSubtotal).toBe(FIXTURE.expected.items_subtotal_with_vase)
    expect(a.grandTotal - b.grandTotal).toBeCloseTo(585 * 1.2 * 1.16, 6)
  })

  it('lists every placed item in the BOM, the vase marked as not in the proposal', () => {
    const lines = placedItemLines(placedModels)
    expect(lines.find((l) => l.name === 'Vase')).toMatchObject({ qty: 1, inProposal: false, total: 45 })
    const out = renderToString(React.createElement(LanguageProvider, null, React.createElement(PlacedItemsBom, { items: placedModels }))).replace(/<!-- -->/g, '')
    expect(out).toContain('data-bom-item="1"')
    expect(out).toContain('data-bom-item="2"')
    expect(out).toContain('585.00 JD')
  })

  it('a room without placed models prices exactly as before', () => {
    const a = computeProposalTotals({ cabinets, t })
    const b = computeProposalTotals({ cabinets, placedItems: [], t })
    expect(b.grandTotal).toBe(a.grandTotal)
    expect(b.itemLines).toEqual([])
  })
})

describe('customer share view', () => {
  it('hides decor marked hidden', () => {
    expect(visiblePlaced(placedModels, { share: true }).map((p) => p.id)).toEqual(['pm-fridge', 'pm-stool-1', 'pm-stool-2'])
  })
})

describe('CNC output', () => {
  it('is byte-identical with or without placed models', () => {
    const files = (planner_data) => cncExport({ order_number: 'WO6' }, { room_number: 2, planner_data }).files.map((f) => `${f.name}\n${f.data}`).join('')
    const { placedModels: _models, ...without } = FIXTURE.planner_data
    const a = files(FIXTURE.planner_data)
    expect(a.length).toBeGreaterThan(1000)
    expect(a).toBe(files(without))
  })
})
