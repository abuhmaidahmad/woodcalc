import { setCorner } from '../furniture/editorOps'
import { canFloat, setFloating, VANITY_FLOAT_HEIGHT } from '../kitchen_planner/floating'
import { applyFollow, editPanel, isRectContour, plainSource, setPanelOverride, withPanelOverrides } from './editing'
import { opsOutsideShape } from './pieces'
import { machiningConfig } from './kitchenPanels'
import { buildMachining } from '../kitchen_planner/machining/index'

export const FLUTE_ID = 'preset-flute'
export const VGROOVE_ID = 'preset-vgroove'
export const SIDES = ['left', 'right']

const SIDE_ROLE = { left: 'side-left', right: 'side-right' }
const FRONT_VERTICES = { 'side-left': [1, 2], 'side-right': [0, 3] }
const DOOR_NAMES = new Set(['Door'])

export const PRESETS = {
  roundedEnd: { scope: 'kitchen', fields: ['side', 'radius'], defaults: { side: 'right', radius: 50 } },
  floatingVanity: { scope: 'kitchen', fields: ['side', 'radius', 'height'], defaults: { side: 'right', radius: 50, height: VANITY_FLOAT_HEIGHT } },
  flutedIslandSide: { scope: 'kitchen', fields: ['side', 'pitch', 'width', 'depth'], defaults: { side: 'right', pitch: 25, width: 12, depth: 4 } },
  groovedDoor: { scope: 'closet', fields: ['pitch', 'depth'], defaults: { pitch: 30, depth: 3 } },
}

const num = (v) => Number(v)
const positive = (v) => Number.isFinite(num(v)) && num(v) > 0
const fail = (code, role = null) => ({ overrides: null, roles: [], error: { code, role } })

export function machiningClash(panels, overrides, roles) {
  for (const role of roles) {
    const panel = panels.find((p) => p.role === role)
    const ov = overrides?.[role]
    if (!panel?.part || !ov?.outline) continue
    if (opsOutsideShape(panel.part, { map: panel.map, length: panel.length, width: panel.width }, ov.outline).length) return { code: 'cuts_machining', role }
  }
  return null
}

function checked(result) {
  if (result.error) return result
  const clash = machiningClash(result.panels, result.overrides, result.roles)
  if (clash) return { overrides: null, roles: [], error: clash }
  return { overrides: result.overrides, roles: result.roles, error: null }
}

export function drilledPanels(cab, panels) {
  let built
  try { built = buildMachining(machiningConfig(cab)) } catch { return panels }
  return panels.map((p) => ({ ...p, part: built.parts.find((x) => x.id === p.role) || p.part }))
}

function sidePanel(panels, side) {
  return panels.find((p) => p.role === SIDE_ROLE[side]) || null
}

export function availablePresets(panels, { cab = null, scope = 'kitchen' } = {}) {
  if (scope === 'closet') return panels.some((p) => DOOR_NAMES.has(p.name)) ? ['groovedDoor'] : []
  const hasSide = SIDES.some((s) => sidePanel(panels, s))
  if (!hasSide) return []
  const out = ['roundedEnd']
  if (cab && canFloat(cab)) out.push('floatingVanity')
  out.push('flutedIslandSide')
  return out
}

export function roundedEnd(panels, overrides, { side, radius }) {
  const panel = sidePanel(panels, side)
  if (!panel) return fail('no_side')
  if (!positive(radius)) return fail('bad_value')
  const prev = overrides?.[panel.role]
  const base = prev?.source && isRectContour(prev.source) ? prev.source : plainSource(panel)
  const source = FRONT_VERTICES[panel.role].reduce((s, v) => setCorner(s, v, 'round', num(radius)), base)
  const r = editPanel(panel, prev, { source })
  if (r.error) return { overrides: null, roles: [], error: { code: 'invalid', role: panel.role, message: r.error.message } }
  const next = setPanelOverride(overrides, panel.role, r.override)
  const follow = applyFollow(panels, next, panel.role)
  if (follow.errors.length) return { overrides: null, roles: [], error: { code: 'invalid', role: follow.errors[0].role, message: follow.errors[0].message } }
  return checked({ panels, overrides: follow.overrides, roles: [panel.role, ...follow.roles], error: null })
}

function withFeature(panel, prev, feature) {
  const kept = (prev?.features || []).filter((f) => f.id !== feature.id)
  return editPanel(panel, prev, { features: [...kept, feature] })
}

export function fluteFeature({ pitch, width, depth }) {
  return { id: FLUTE_ID, type: 'flute_array', face: 'front', profile: 'round', width: num(width), depth: num(depth), spacing: num(pitch), direction: 'vertical', bit: '' }
}

export function vGrooveFeature({ pitch, depth }) {
  return { id: VGROOVE_ID, type: 'flute_array', face: 'front', profile: 'v', angle: 90, depth: num(depth), spacing: num(pitch), direction: 'vertical', bit: 'V90' }
}

export function flutedSide(panels, overrides, { side, pitch, width, depth }) {
  const panel = sidePanel(panels, side)
  if (!panel) return fail('no_side')
  if (![pitch, width, depth].every(positive)) return fail('bad_value')
  const r = withFeature(panel, overrides?.[panel.role], fluteFeature({ pitch, width, depth }))
  if (r.error) return { overrides: null, roles: [], error: { code: 'invalid', role: panel.role, message: r.error.message } }
  return checked({ panels, overrides: setPanelOverride(overrides, panel.role, r.override), roles: [panel.role], error: null })
}

export function groovedDoors(panels, overrides, { pitch, depth }) {
  const doors = panels.filter((p) => DOOR_NAMES.has(p.name))
  if (!doors.length) return fail('no_door')
  if (![pitch, depth].every(positive)) return fail('bad_value')
  let next = overrides
  const roles = []
  for (const door of doors) {
    const r = withFeature(door, next?.[door.role], vGrooveFeature({ pitch, depth }))
    if (r.error) return { overrides: null, roles: [], error: { code: 'invalid', role: door.role, message: r.error.message } }
    next = setPanelOverride(next, door.role, r.override)
    roles.push(door.role)
  }
  return checked({ panels, overrides: next, roles, error: null })
}

export function floatingVanity(cab, panels, { side, radius, height }) {
  if (!canFloat(cab)) return { cab: null, roles: [], error: { code: 'no_float', role: null } }
  if (!positive(height)) return { cab: null, roles: [], error: { code: 'bad_value', role: null } }
  const r = roundedEnd(panels, cab.panelOverrides || null, { side, radius })
  if (r.error) return { cab: null, roles: [], error: r.error }
  const next = withPanelOverrides({ ...setFloating(cab, true, num(height)), ledStripUnder: true }, r.overrides)
  return { cab: next, roles: r.roles, error: null }
}

export function applyPreset(id, { cab = null, panels: given, overrides, params }) {
  const p = { ...PRESETS[id]?.defaults, ...params }
  const panels = cab && PRESETS[id]?.scope === 'kitchen' ? drilledPanels(cab, given) : given
  if (id === 'roundedEnd') return roundedEnd(panels, overrides, p)
  if (id === 'flutedIslandSide') return flutedSide(panels, overrides, p)
  if (id === 'groovedDoor') return groovedDoors(panels, overrides, p)
  if (id === 'floatingVanity') return floatingVanity(cab, panels, p)
  return fail('unknown')
}
