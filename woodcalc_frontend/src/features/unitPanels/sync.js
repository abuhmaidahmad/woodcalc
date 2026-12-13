import { kitchenUnitPanels } from './kitchenPanels'
import { closetUnitPanels } from './closetPanels'
import { hasOverrides } from './panelOverrides'
import { refitUnitOverrides } from './refit'

export function unitOverrideState(unit, panels) {
  if (!hasOverrides(unit)) return { overrides: {}, applied: {}, issues: [], changed: false }
  return refitUnitOverrides(unit.panelOverrides, panels)
}

function synced(unit, panels) {
  if (!hasOverrides(unit)) return unit
  const r = refitUnitOverrides(unit.panelOverrides, panels)
  return r.changed ? { ...unit, panelOverrides: r.overrides } : unit
}

export function syncCabinets(cabinets) {
  if (!Array.isArray(cabinets) || !cabinets.some(hasOverrides)) return cabinets
  let changed = false
  const next = cabinets.map((c) => {
    const n = hasOverrides(c) ? synced(c, kitchenUnitPanels(c)) : c
    if (n !== c) changed = true
    return n
  })
  return changed ? next : cabinets
}

export function closetUnits(design) {
  return design?.mode === 'closet' && Array.isArray(design?.closet?.units) ? design.closet.units : null
}

export function syncWardrobeDesign(design, std) {
  if (!design) return design
  const units = closetUnits(design)
  if (units) {
    if (!units.some(hasOverrides)) return design
    let changed = false
    const next = units.map((u) => {
      const n = u.kind === 'wardrobe' && hasOverrides(u) ? synced(u, closetUnitPanels(u.design, std)) : u
      if (n !== u) changed = true
      return n
    })
    return changed ? { ...design, closet: { ...design.closet, units: next } } : design
  }
  return synced(design, closetUnitPanels(design, std))
}
