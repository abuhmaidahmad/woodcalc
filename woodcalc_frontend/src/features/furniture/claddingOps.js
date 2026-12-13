import { otherCurveValue } from './cladding'

export const DEFAULT_VGROOVE = { angle: 90, depth: 3, bit: '' }
export const DEFAULT_FLUTES = { pitch: 30, width: 12, depth: 4, bit: '', start: 0, end: null }
export const DEFAULT_CURVE_DEPTH_RATIO = 0.25

const clone = (v) => JSON.parse(JSON.stringify(v))

export function setIn(params, path, value) {
  const next = clone(params)
  let node = next
  path.slice(0, -1).forEach((k) => {
    if (node[k] == null || typeof node[k] !== 'object') node[k] = {}
    node = node[k]
  })
  node[path[path.length - 1]] = value
  return next
}

export function setMode(params, mode) {
  const next = clone(params)
  next.mode = mode
  if (mode === 'sheet') {
    next.gap = { ...(next.gap || {}), treatment: 'vgroove' }
    next.vgroove = next.vgroove || { ...DEFAULT_VGROOVE }
  } else {
    next.gap = { width: next.gap?.width || 8, treatment: next.gap?.treatment === 'insert' ? 'insert' : 'open' }
    next.vgroove = null
  }
  return next
}

export function parseWidths(text) {
  const parts = String(text).split(/[\s,;]+/).map((s) => s.trim().replace(/[٫]/g, '.')).filter(Boolean)
  if (!parts.length) return null
  const values = parts.map(Number)
  return values.every((v) => Number.isFinite(v) && v > 0) ? values : null
}

export const formatWidths = (widths) => (Array.isArray(widths) ? widths.join(', ') : '')

export function setLayoutKind(params, kind) {
  if (kind === 'count') {
    const widths = params.layout?.widths
    const n = widths?.length ? Math.max(1, Math.round(params.width / (widths.reduce((a, b) => a + b, 0) / widths.length))) : 10
    return setIn(params, ['layout'], { count: Math.min(n, 300) })
  }
  const count = params.layout?.count
  return setIn(params, ['layout'], { widths: [count ? Math.round(params.width / count) : 100] })
}

export function setCurved(params, curved) {
  if (!curved) return setIn(params, ['curve'], null)
  return setIn(params, ['curve'], { by: 'depth', depth: Math.round(params.width * DEFAULT_CURVE_DEPTH_RATIO), side: 'convex' })
}

export function setCurveBy(params, by) {
  const curve = params.curve
  if (!curve || curve.by === by) return params
  const other = otherCurveValue(params.width, curve)
  const value = other == null ? (by === 'depth' ? Math.round(params.width / 4) : params.width) : Math.round(other * 100) / 100
  return setIn(params, ['curve'], { by, [by]: value, side: curve.side || 'convex' })
}

export function setFlutes(params, on) {
  return setIn(params, ['flutes'], on ? { ...DEFAULT_FLUTES } : null)
}

export function setTrim(params, key, value) {
  return setIn(params, ['trim', key], value == null || value === '' || value === 0 ? null : value)
}

export function materialInfo(materials, id) {
  const m = (materials || []).find((x) => x.id === id)
  if (!m) return null
  return { id: m.id, board_thickness: m.board_thickness, board_width: m.board_width, board_height: m.board_height, has_grain: Boolean(m.has_grain) }
}

export function groovePositions(feature) {
  return Array.from({ length: feature.count || 0 }, (_, k) => feature.offset + k * feature.spacing)
}
