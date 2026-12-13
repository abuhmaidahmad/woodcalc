import { cabinetConfig, isCarcassCabinet, nonCarcassPieceDims, APPLIANCE_SUBTYPES } from '../kitchen_planner/formulaEngine'
import { buildMachining } from '../kitchen_planner/machining/index'
import { r2 } from './panelOverrides'

export const FACE_MAPS = {
  sideLeft: { swap: true, flipX: true, flipY: true },
  sideRight: { swap: true, flipX: false, flipY: false },
  up: { swap: false, flipX: false, flipY: false },
  down: { swap: false, flipX: true, flipY: false },
  front: { swap: true, flipX: false, flipY: false },
}

const PANEL_SUBTYPES = ['Side Panel', 'Panel']

export function roleMap(role) {
  if (role === 'side-left') return FACE_MAPS.sideLeft
  if (role === 'side-right') return FACE_MAPS.sideRight
  if (role === 'bottom') return FACE_MAPS.up
  if (role === 'top') return FACE_MAPS.down
  if (/^door-\d+$/.test(role) || /^drawer-front-\d+$/.test(role) || role === 'panel') return FACE_MAPS.front
  return null
}

export function faceSize(map, length, width) {
  return map.swap ? { width: r2(width), height: r2(length) } : { width: r2(length), height: r2(width) }
}

export function isMirrored(map) {
  return [map.swap, map.flipX, map.flipY].filter(Boolean).length % 2 === 1
}

export function faceToPart(map, length, width) {
  return ([u, v]) => {
    const a = map.swap ? v : u
    const b = map.swap ? u : v
    return [map.flipX ? length - a : a, map.flipY ? width - b : b]
  }
}

export function partToFace(map, length, width) {
  return ([x, y]) => {
    const a = map.flipX ? length - x : x
    const b = map.flipY ? width - y : y
    return map.swap ? [b, a] : [a, b]
  }
}

const KIND = { 'side-left': 'side', 'side-right': 'side', bottom: 'bottom', top: 'top' }

export function kitchenPanelKind(role) {
  if (KIND[role]) return KIND[role]
  if (role.startsWith('door-')) return 'door'
  if (role.startsWith('drawer-front-')) return 'drawerFront'
  return 'panel'
}

export function isCustomizable(cab) {
  if (!cab) return false
  if (PANEL_SUBTYPES.includes(cab.subtype)) return true
  return isCarcassCabinet(cab) && !APPLIANCE_SUBTYPES.includes(cab.subtype)
}

export function machiningConfig(cab, extra = {}) {
  return { ...cabinetConfig(cab), hingeSide: cab.hingeSide, blindSide: cab.blindSide, shelfHeights: cab.shelfHeights, ...extra }
}

export function kitchenUnitPanels(cab) {
  if (!isCustomizable(cab)) return []
  if (PANEL_SUBTYPES.includes(cab.subtype)) {
    const dims = nonCarcassPieceDims(cab)
    if (!(dims.width > 0 && dims.depth > 0)) return []
    const map = FACE_MAPS.front
    return [{ role: 'panel', kind: 'panel', map, length: r2(dims.width), width: r2(dims.depth), thickness: dims.thickness || 18, size: faceSize(map, dims.width, dims.depth), part: null }]
  }
  let built
  try { built = buildMachining(machiningConfig(cab), {}, []) } catch { return [] }
  return built.parts.flatMap((part) => {
    const map = roleMap(part.id)
    if (!map) return []
    return [{ role: part.id, kind: kitchenPanelKind(part.id), map, length: part.length, width: part.width, thickness: part.thickness, size: faceSize(map, part.length, part.width), part }]
  })
}
