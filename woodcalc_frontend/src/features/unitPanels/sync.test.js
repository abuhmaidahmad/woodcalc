import { describe, expect, it } from 'vitest'
import { syncCabinets, syncWardrobeDesign, unitOverrideState } from './sync'
import { kitchenUnitPanels } from './kitchenPanels'
import { cleanOverride } from './panelOverrides'
import { closetUnitPanels } from './closetPanels'
import { defaultDesign } from '../wardrobe/wardrobeEngine'
import { normalizeStandard } from '../wardrobe/wardrobeStandard'

const BASE = { id: 1, category: 'base', subtype: 'Drawers', width: 600, height: 720, depth: 560, baseHeight: 720 }
const rect = (w, h) => ({ version: 1, contour: [{ type: 'line', to: [w, 0] }, { type: 'line', to: [w, h] }, { type: 'line', to: [0, h] }, { type: 'line', to: [0, 0] }], holes: [], corner_treatments: [] })

function sideEdit(cab) {
  const side = kitchenUnitPanels(cab).find((p) => p.role === 'side-left')
  const { width, height } = side.size
  const source = { ...rect(width, height), corner_treatments: [{ vertex: 2, type: 'round', size: 120 }] }
  return cleanOverride({ size: side.size, thickness: 18, source, features: [] }, 'side-left')
}

describe('syncCabinets', () => {
  it('returns the same list when no cabinet is customised', () => {
    const list = [BASE, { ...BASE, id: 2 }]
    expect(syncCabinets(list)).toBe(list)
  })

  it('refits the edits of a resized cabinet once and then leaves it alone', () => {
    const cab = { ...BASE, panelOverrides: { 'side-left': sideEdit(BASE) } }
    expect(syncCabinets([cab])[0]).toBe(cab)
    const resized = { ...cab, height: 870 }
    const once = syncCabinets([resized])
    expect(once[0].panelOverrides['side-left'].size.height).toBeGreaterThan(cab.panelOverrides['side-left'].size.height)
    expect(syncCabinets(once)).toBe(once)
    expect(unitOverrideState(once[0], kitchenUnitPanels(once[0])).issues).toEqual([])
  })
})

describe('syncWardrobeDesign', () => {
  it('refits a single wardrobe and closet units', () => {
    const std = normalizeStandard(null)
    const design = defaultDesign(std)
    const panel = closetUnitPanels(design, std).find((p) => p.name === 'Side')
    const edit = cleanOverride({ size: panel.size, thickness: panel.thickness, source: rect(panel.size.width, panel.size.height), features: [] }, panel.role)
    const d = { ...design, panelOverrides: { [panel.role]: edit } }
    expect(syncWardrobeDesign(d, std)).toBe(d)
    const taller = syncWardrobeDesign({ ...d, height: Number(d.height) - 100 }, std)
    expect(taller.panelOverrides[panel.role].size).not.toEqual(edit.size)
    const closet = { mode: 'closet', closet: { units: [{ id: 'u1', kind: 'wardrobe', design: { ...design, height: Number(design.height) - 100 }, panelOverrides: { [panel.role]: edit } }] } }
    const next = syncWardrobeDesign(closet, std)
    expect(next.closet.units[0].panelOverrides[panel.role].size).not.toEqual(edit.size)
    expect(syncWardrobeDesign(next, std)).toBe(next)
  })
})
