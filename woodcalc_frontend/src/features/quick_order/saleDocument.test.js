import { describe, it, expect } from 'vitest'
import { saleDocument } from './saleDocument'

const order = {
  status: 'draft', carcass_material: 1, front_material: 2, countertop_material: 3, countertop_meters: '3.00', skirting_meters: 0,
  extras: [{ label: 'Delivery', qty: 1, unitPrice: 30 }], cost_total: 500,
  lines: [
    { id: 7, item_type: 'cabinet', width: 600, height: 720, depth: 560, qty: 2, line_price: '90.00', line_cost: '50.00' },
    { id: 8, item_type: 'filler', width: 50, height: 720, depth: 560, qty: 1, line_price: '10.00', front_material: 4 },
  ],
}
const materialsById = { 1: { name: 'White' }, 2: { name: 'Oak' }, 3: { name: 'Quartz' }, 4: { name: 'Grey' } }
const quote = { price: 232, vat: 32, cost: 150, lines: { 7: { price: 100, cost: 60 }, 8: { price: 12, cost: 6 } } }

describe('Quick Order sale document', () => {
  it('uses the live quote for a draft, and the rows add up to the total', () => {
    const d = saleDocument(order, { quote, materialsById, label: () => 'Base 600' })
    expect(d).toMatchObject({ total: 232, vat: 32, net: 200, itemsPrice: 120 })
    expect(d.lines[0]).toMatchObject({ no: 1, label: 'Base 600', size: '600×720×560', qty: 2, carcass: 'White', front: 'Oak', price: 100 })
    expect(d.lines[1]).toMatchObject({ carcass: '', front: 'Grey' })
    expect(d.items.map(i => i.kind)).toEqual(['countertop', 'extra'])
  })
  it('shows the locked prices once confirmed, whatever the quote says now', () => {
    const d = saleDocument({ ...order, status: 'confirmed', price_locked: '116.00', vat_amount: '16.00' }, { quote, materialsById })
    expect(d).toMatchObject({ total: 116, vat: 16, net: 100, itemsPrice: 16 })
    expect(d.lines[0].price).toBe(90)
  })
  it('carries no cost, margin or rate', () => {
    expect(JSON.stringify(saleDocument(order, { quote, materialsById }))).not.toMatch(/cost|margin|rate/i)
  })
})
