import { describe, expect, it } from 'vitest'
import { kitchenUnitPanels } from './kitchenPanels'
import { adjacentFronts, applyFollow, canFollow, editPanel, followers, isPlainEdit, plainSource, refreshFollowers, setPanelOverride } from './editing'
import { setCorner } from '../furniture/editorOps'

const drawers = { id: 1, type: 'base', subtype: 'Drawers', width: 600, height: 720, depth: 560, drawers: 4 }
const doors = { id: 2, type: 'base', subtype: 'Base', width: 800, height: 720, depth: 560, doors: 2 }
const byRole = (panels, role) => panels.find((p) => p.role === role)

function roundedSide(panels, role, vertices, size = 60) {
  const panel = byRole(panels, role)
  let source = plainSource(panel)
  vertices.forEach((v) => { source = setCorner(source, v, 'round', size) })
  return editPanel(panel, null, { source }).override
}

describe('editing a unit panel', () => {
  it('saves nothing for an untouched rectangle', () => {
    const panel = byRole(kitchenUnitPanels(drawers), 'side-right')
    expect(isPlainEdit(plainSource(panel), [])).toBe(true)
    expect(editPanel(panel, null, { source: plainSource(panel) })).toEqual({ override: null, error: null })
  })

  it('stores a rounded side at the panel size', () => {
    const panels = kitchenUnitPanels(drawers)
    const ov = roundedSide(panels, 'side-right', [0, 3])
    expect(ov.size).toEqual({ width: 560, height: 720 })
    expect(ov.source.corner_treatments.map((c) => c.vertex)).toEqual([0, 3])
  })

  it('refuses an outline that no longer keeps the panel size', () => {
    const panel = byRole(kitchenUnitPanels(drawers), 'side-right')
    const source = { ...plainSource(panel), contour: [{ type: 'line', to: [500, 0] }, { type: 'line', to: [500, 720] }, { type: 'line', to: [0, 720] }, { type: 'line', to: [0, 0] }] }
    const r = editPanel(panel, null, { source })
    expect(r.override).toBeNull()
    expect(r.error.code).toBe('bad_override')
  })

  it('keeps the grooves when only the outline changes', () => {
    const panel = byRole(kitchenUnitPanels(drawers), 'drawer-front-1')
    const features = [{ id: 'vg30', type: 'flute_array', profile: 'v', angle: 90, depth: 3, spacing: 30, direction: 'vertical', bit: 'V90' }]
    const first = editPanel(panel, null, { features })
    expect(first.error).toBeNull()
    const second = editPanel(panel, first.override, { source: setCorner(plainSource(panel), 0, 'round', 20) })
    expect(second.override.features).toEqual(first.override.features)
  })

  it('removes the role when set to nothing and the map when empty', () => {
    expect(setPanelOverride({ a: 1, b: 2 }, 'a', null)).toEqual({ b: 2 })
    expect(setPanelOverride({ a: 1 }, 'a', null)).toBeNull()
  })
})

describe('fronts following a curved side', () => {
  it('finds the drawer stack beside either side, top first', () => {
    const panels = kitchenUnitPanels(drawers)
    const left = adjacentFronts(panels, 'side-left')
    expect(left.map((f) => f.panel.role)).toEqual(['drawer-front-1', 'drawer-front-2', 'drawer-front-3', 'drawer-front-4'])
    expect(left[0].top).toBe(true)
    expect(left[3].bottom).toBe(true)
  })

  it('uses the first door on the left and the last door on the right', () => {
    const panels = kitchenUnitPanels(doors)
    expect(adjacentFronts(panels, 'side-left').map((f) => f.panel.role)).toEqual(['door-1'])
    expect(adjacentFronts(panels, 'side-right').map((f) => f.panel.role)).toEqual(['door-2'])
    expect(adjacentFronts(panels, 'bottom')).toEqual([])
  })

  it('copies the front corners of the right side to the right edge of the fronts', () => {
    const panels = kitchenUnitPanels(drawers)
    const overrides = { 'side-right': roundedSide(panels, 'side-right', [0, 3]) }
    expect(canFollow(panels, overrides, 'side-right')).toBe(true)
    const r = applyFollow(panels, overrides, 'side-right')
    expect(r.errors).toEqual([])
    expect(r.roles).toEqual(['drawer-front-1', 'drawer-front-4'])
    expect(r.overrides['drawer-front-1'].source.corner_treatments).toEqual([{ vertex: 2, type: 'round', size: 60 }])
    expect(r.overrides['drawer-front-4'].source.corner_treatments).toEqual([{ vertex: 1, type: 'round', size: 60 }])
    expect(r.overrides['drawer-front-1'].follows).toBe('side-right')
    expect(followers(r.overrides, 'side-right')).toEqual(['drawer-front-1', 'drawer-front-4'])
  })

  it('copies the left side to the left edge and keeps the size inside a short front', () => {
    const panels = kitchenUnitPanels(drawers)
    const overrides = { 'side-left': roundedSide(panels, 'side-left', [2], 150) }
    const r = applyFollow(panels, overrides, 'side-left')
    const tr = r.overrides['drawer-front-1'].source.corner_treatments
    expect(tr).toHaveLength(1)
    expect(tr[0].vertex).toBe(3)
    expect(tr[0].size).toBeLessThan(byRole(panels, 'drawer-front-1').size.height / 2)
  })

  it('does not offer to follow a side whose back corners are rounded', () => {
    const panels = kitchenUnitPanels(drawers)
    expect(canFollow(panels, { 'side-right': roundedSide(panels, 'side-right', [1, 2]) }, 'side-right')).toBe(false)
  })

  it('keeps the grooves and other corners of a front that already had an edit', () => {
    const panels = kitchenUnitPanels(drawers)
    const df = byRole(panels, 'drawer-front-1')
    const features = [{ id: 'vg30', type: 'flute_array', profile: 'v', angle: 90, depth: 3, spacing: 30, direction: 'vertical', bit: 'V90' }]
    const own = editPanel(df, null, { source: setCorner(plainSource(df), 3, 'chamfer', 10), features }).override
    const overrides = { 'side-right': roundedSide(panels, 'side-right', [3]), 'drawer-front-1': own }
    const r = applyFollow(panels, overrides, 'side-right')
    expect(r.overrides['drawer-front-1'].source.corner_treatments.map((c) => c.vertex)).toEqual([2, 3])
    expect(r.overrides['drawer-front-1'].features).toEqual(own.features)
  })

  it('updates the followers when the side changes again', () => {
    const panels = kitchenUnitPanels(drawers)
    const first = applyFollow(panels, { 'side-right': roundedSide(panels, 'side-right', [3], 40) }, 'side-right').overrides
    const changed = { ...first, 'side-right': roundedSide(panels, 'side-right', [3], 80) }
    const next = refreshFollowers(panels, changed, 'side-right')
    expect(next['drawer-front-1'].source.corner_treatments[0].size).toBe(80)
    expect(refreshFollowers(panels, { 'side-left': roundedSide(panels, 'side-left', [2]) }, 'side-left')).toEqual({ 'side-left': roundedSide(panels, 'side-left', [2]) })
  })
})

describe('storing the edits on a unit', () => {
  it('sets and removes panelOverrides without touching anything else', async () => {
    const { withPanelOverrides } = await import('./editing')
    const unit = { id: 1, width: 600 }
    const edited = withPanelOverrides(unit, { a: 1 })
    expect(edited).toEqual({ id: 1, width: 600, panelOverrides: { a: 1 } })
    expect(withPanelOverrides(edited, null)).toEqual(unit)
    expect(withPanelOverrides(unit, null)).toBe(unit)
  })
})
