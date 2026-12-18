import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { computeProposalTotals } from '../kitchen_planner/ProposalTab'
import { cabinetHeights } from '../kitchen_planner/elevations'
import { cabinetBase, resolvePlacements, rowMembers, surfaceBelow, visiblePlaced } from './placement'
import { applianceSlots, fittedSlotsByCabinet } from './fitting'
import { proposalItemLines } from './pricing'
import { effectiveLooks, lightSlots } from './materials'
import { cncExport } from '../kitchen_planner/machining/cncExport'

const FIXTURE = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/library/test_models/module_a2_acceptance.json', import.meta.url), 'utf8'))
const { cabinets, placedModels } = FIXTURE.planner_data
const ct = FIXTURE.countertop_thickness
const roomHeight = FIXTURE.room_height
const t = (k, p) => (p ? `${k} ${JSON.stringify(p)}` : k)
const resolved = resolvePlacements(placedModels, cabinets, ct, { roomHeight })
const byId = (id, list = resolved) => list.find((p) => p.id === id)

describe('appliance fit', () => {
  it('scales the oven into the oven tower opening and keeps the cabinet unchanged', () => {
    const oven = byId('pm-oven')
    const slot = applianceSlots(cabinets[0], { countertopThickness: ct }).find((s) => s.slot === 'oven')
    expect(oven.fitted).toMatchObject({ cabinetId: 201, slot: 'oven', w: slot.w, h: slot.h, d: slot.d, warnings: [] })
    expect(oven.z).toBe(cabinetBase(cabinets[0]) + slot.z)
    expect([...fittedSlotsByCabinet(resolved)]).toEqual([[201, ['oven']], [202, ['hob']]])
  })

  it('sets the hob into the countertop and follows the cabinet', () => {
    const hob = byId('pm-hob')
    expect(hob.z).toBe(cabinetHeights(cabinets[1]).top + ct)
    const moved = cabinets.map((c) => (c.id === 202 ? { ...c, x: c.x + 400 } : c))
    expect(byId('pm-hob', resolvePlacements(placedModels, moved, ct, { roomHeight })).x).toBeCloseTo(1400)
  })

  it('drops the fit when the slot goes away', () => {
    const plain = cabinets.map((c) => (c.id === 201 ? { ...c, subtype: 'Pantry' } : c))
    expect(byId('pm-oven', resolvePlacements(placedModels, plain, ct, { roomHeight })).fitted).toBeFalsy()
  })
})

describe('pendant row over the island', () => {
  it('hangs three pendants 750 mm above the worktop, centred along the island', () => {
    const lamps = rowMembers(resolved, byId('pm-lamp-1'))
    expect(lamps.map((l) => l.id)).toEqual(['pm-lamp-1', 'pm-lamp-2', 'pm-lamp-3'])
    const island = cabinets[2]
    const top = cabinetBase(island) + island.height + ct
    expect(surfaceBelow(lamps[0], { cabinets, countertopThickness: ct })).toBe(top)
    for (const l of lamps) {
      expect(l.z).toBe(roomHeight - l.drop - l.snapshot.height_mm)
      expect(l.z - top).toBe(FIXTURE.expected.pendant_clearance_mm)
      expect(l.y).toBe(island.y + island.depth / 2)
    }
    expect((lamps[0].x + lamps[2].x) / 2).toBe(island.x + island.width / 2)
  })

  it('lights at most the quality cap', () => {
    expect(lightSlots(resolved, 'low')).toHaveLength(0)
    expect(lightSlots(resolved, 'standard')).toHaveLength(2)
    expect(lightSlots(resolved, 'realistic')).toHaveLength(3)
  })
})

describe('chair set', () => {
  it('puts four chairs round the table, facing it, clear of its edges', () => {
    const table = byId('pm-table')
    const chairs = resolved.filter((p) => p.setId === 'set-1')
    expect(chairs).toHaveLength(4)
    for (const c of chairs) {
      const dx = Math.abs(c.x - table.x)
      const dy = Math.abs(c.y - table.y)
      const out = dx > dy ? dx - table.snapshot.width_mm / 2 : dy - table.snapshot.depth_mm / 2
      expect(out).toBe(50 + c.snapshot.depth_mm / 2)
      const facing = (Math.round((Math.atan2(c.x - table.x, table.y - c.y) * 180) / Math.PI) + 360) % 360
      expect(facing).toBe(c.rotation)
    }
  })

  it('keeps per-item colours apart from the model defaults', () => {
    const [first, second] = resolved.filter((p) => p.setId === 'set-1')
    expect(effectiveLooks(first).Fabric).toMatchObject({ preset: 'fabric', color: '#2e4a2e' })
    expect(effectiveLooks(second).Fabric).toMatchObject({ preset: 'fabric', color: '#7a5c3e' })
  })
})

describe('proposal', () => {
  it('prices the oven, hob, pendants, table and chairs, and leaves the plant out', () => {
    const lines = proposalItemLines(placedModels)
    expect(lines.map((l) => [l.name, l.qty, l.total])).toEqual([
      ['Oven 60', 1, 650], ['Hob 78', 1, 300], ['Pendant', 3, 240], ['Table 160', 1, 500], ['Chair', 4, 160],
    ])
    const base = computeProposalTotals({ cabinets, margin: 0, extras: [], placedItems: [], t })
    const withItems = computeProposalTotals({ cabinets, margin: 0, extras: [], placedItems: placedModels, t })
    expect(withItems.itemsSubtotal).toBe(FIXTURE.expected.items_subtotal)
    expect(withItems.costSubtotal - base.costSubtotal).toBeCloseTo(FIXTURE.expected.items_subtotal, 6)
  })
})

describe('per-view hiding and lock', () => {
  it('hides the plant from the plan and the customer view but not from 3D', () => {
    const ids = (o) => visiblePlaced(placedModels, o).map((p) => p.id)
    expect(ids({ view: 'plan' })).not.toContain('pm-plant')
    expect(ids({ view: '3d' })).toContain('pm-plant')
    expect(ids({ share: true })).not.toContain('pm-plant')
    expect(ids({ quality: 'low', view: '3d' })).not.toContain('pm-plant')
    expect(byId('pm-plant').locked).toBe(true)
  })
})

describe('CNC output', () => {
  it('is byte-identical with or without placed models', () => {
    const files = (planner_data) => cncExport({ order_number: 'WO7' }, { room_number: 1, planner_data }).files.map((f) => `${f.name}\n${f.data}`).join('')
    const { placedModels: _models, ...without } = FIXTURE.planner_data
    const a = files(FIXTURE.planner_data)
    expect(a.length).toBeGreaterThan(1000)
    expect(a).toBe(files(without))
  })
})
