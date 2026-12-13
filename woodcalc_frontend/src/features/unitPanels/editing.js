import { rectangleSource } from '../furniture/editorOps'
import { resolveSource } from '../furniture/outline'
import { evaluateOverride } from './panelOverrides'

export function plainSource(panel) {
  return rectangleSource(panel.size.width, panel.size.height)
}

export function plainOutline(panel) {
  return resolveSource(plainSource(panel)).outline
}

export function isRectContour(source) {
  const c = source?.contour
  if (!Array.isArray(c) || c.length !== 4 || !c.every((s) => s.type === 'line')) return false
  if ((source.holes || []).length) return false
  const pts = c.map((s) => s.to)
  const xs = [...new Set(pts.map((p) => p[0]))]
  const ys = [...new Set(pts.map((p) => p[1]))]
  return xs.length === 2 && ys.length === 2
}

export function isPlainEdit(source, features, size = null) {
  if (!isRectContour(source) || (source.corner_treatments || []).length || (features || []).length) return false
  if (!size) return true
  const xs = source.contour.map((s) => s.to[0])
  const ys = source.contour.map((s) => s.to[1])
  return Math.min(...xs) === 0 && Math.min(...ys) === 0 && Math.abs(Math.max(...xs) - size.width) < 0.05 && Math.abs(Math.max(...ys) - size.height) < 0.05
}

export function panelSource(panel, override) {
  return override?.source || plainSource(panel)
}

export function editPanel(panel, prev, { source, features } = {}) {
  const nextSource = source || prev?.source || plainSource(panel)
  const nextFeatures = features || prev?.features || []
  if (isPlainEdit(nextSource, nextFeatures, panel.size)) return { override: null, error: null }
  const raw = { size: panel.size, thickness: panel.thickness, source: nextSource, features: nextFeatures }
  if (prev?.follows) raw.follows = prev.follows
  return evaluateOverride(raw, panel.role)
}

export function withPanelOverrides(unit, panelOverrides) {
  if (panelOverrides) return { ...unit, panelOverrides }
  if (!unit?.panelOverrides) return unit
  const next = { ...unit }
  delete next.panelOverrides
  return next
}

export function setPanelOverride(overrides, role, override) {
  const next = { ...(overrides || {}) }
  if (override) next[role] = override
  else delete next[role]
  return Object.keys(next).length ? next : null
}

const SIDE_FRONT = {
  'side-left': { bottom: 1, top: 2, edge: 'left' },
  'side-right': { bottom: 0, top: 3, edge: 'right' },
}
const FRONT_EDGE = { left: { bottom: 0, top: 3 }, right: { bottom: 1, top: 2 } }

const doorIndex = (role) => Number(role.slice(5))
const frontIndex = (role) => Number(role.slice(13))

export function adjacentFronts(panels, sideRole) {
  const side = SIDE_FRONT[sideRole]
  if (!side) return []
  const drawers = panels.filter((p) => p.kind === 'drawerFront').sort((a, b) => frontIndex(a.role) - frontIndex(b.role))
  const doors = panels.filter((p) => p.kind === 'door').sort((a, b) => doorIndex(a.role) - doorIndex(b.role))
  const door = doors.length ? (side.edge === 'left' ? doors[0] : doors[doors.length - 1]) : null
  const stack = drawers.length ? drawers : door ? [door] : []
  if (!stack.length) return []
  const top = stack[0]
  const bottom = stack[stack.length - 1]
  return stack.map((p) => ({ panel: p, top: p === top, bottom: p === bottom }))
}

export function frontCorners(sideOverride, sideRole) {
  const side = SIDE_FRONT[sideRole]
  if (!side || !sideOverride || !isRectContour(sideOverride.source)) return null
  const treatments = sideOverride.source.corner_treatments || []
  const at = (v) => treatments.find((c) => c.vertex === v) || null
  const out = { top: at(side.top), bottom: at(side.bottom), edge: side.edge }
  return out.top || out.bottom ? out : null
}

export function canFollow(panels, overrides, sideRole) {
  return !!frontCorners(overrides?.[sideRole], sideRole) && adjacentFronts(panels, sideRole).length > 0
}

function followSource(front, prev, corners, place) {
  const base = prev?.source && isRectContour(prev.source) ? prev.source : plainSource(front)
  const edge = FRONT_EDGE[corners.edge]
  const limit = Math.min(front.size.width, front.size.height) / 2 - 1
  const own = new Set([edge.bottom, edge.top])
  const kept = (base.corner_treatments || []).filter((c) => !own.has(c.vertex))
  const add = []
  if (place.top && corners.top) add.push({ ...corners.top, vertex: edge.top, size: Math.min(corners.top.size, limit) })
  if (place.bottom && corners.bottom) add.push({ ...corners.bottom, vertex: edge.bottom, size: Math.min(corners.bottom.size, limit) })
  return { ...base, corner_treatments: [...kept, ...add].sort((a, b) => a.vertex - b.vertex) }
}

export function applyFollow(panels, overrides, sideRole) {
  const corners = frontCorners(overrides?.[sideRole], sideRole)
  if (!corners) return { overrides, roles: [], errors: [] }
  let next = overrides
  const roles = []
  const errors = []
  adjacentFronts(panels, sideRole).forEach((place) => {
    const front = place.panel
    if (!place.top && !place.bottom) return
    const prev = next?.[front.role]
    const source = followSource(front, prev, corners, place)
    const raw = { size: front.size, thickness: front.thickness, source, features: prev?.features || [], follows: sideRole }
    const r = evaluateOverride(raw, front.role)
    if (r.error) { errors.push({ role: front.role, message: r.error.message }); return }
    next = setPanelOverride(next, front.role, r.override)
    roles.push(front.role)
  })
  return { overrides: next, roles, errors }
}

export function refreshFollowers(panels, overrides, sideRole) {
  if (!overrides) return overrides
  const followers = Object.keys(overrides).filter((r) => overrides[r].follows === sideRole)
  if (!followers.length) return overrides
  return applyFollow(panels, overrides, sideRole).overrides
}

export function followers(overrides, role) {
  return Object.keys(overrides || {}).filter((r) => overrides[r].follows === role)
}

export function panelLabel(t, panel) {
  if (!panel) return ''
  if (panel.name) return panel.section ? `${panel.name} · ${panel.section}` : panel.name
  if (typeof panel.role !== 'string') return ''
  const m = panel.role.match(/^(door|drawer-front)-(\d+)$/)
  if (m) return t(m[1] === 'door' ? 'unitPanels.roleDoor' : 'unitPanels.roleDrawerFront', { n: m[2] })
  const key = { 'side-left': 'roleSideLeft', 'side-right': 'roleSideRight', bottom: 'roleBottom', top: 'roleTop', panel: 'rolePanel' }[panel.role]
  return key ? t(`unitPanels.${key}`) : panel.role
}
