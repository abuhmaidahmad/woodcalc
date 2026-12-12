import { parseOutline, rnd } from './outline'
import { buildPath, cleanFeatures, grooveLength } from './features'

const PATH_TYPES = ['groove', 'v_groove']

export const hasPath = (feature) => PATH_TYPES.includes(feature?.type)

export function outlineBox(outline) {
  try {
    const { contour } = parseOutline(outline)
    const pts = contour.flatMap((s) => [s.p0, s.p1])
    const xs = pts.map((p) => p[0])
    const ys = pts.map((p) => p[1])
    const arcs = contour.filter((s) => s.kind === 'arc')
    let [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    arcs.forEach((a) => {
      for (let k = 0; k < 64; k++) {
        const p = a.pointAt((a.length * k) / 63)
        x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1])
      }
    })
    return [x0, y0, x1, y1]
  } catch {
    return [0, 0, 100, 100]
  }
}

export function hasCurve(outline) {
  try {
    return parseOutline(outline).contour.some((s) => s.kind === 'arc')
  } catch {
    return false
  }
}

export function nextFeatureId(features) {
  const used = new Set((features || []).map((f) => f.id))
  let n = 1
  while (used.has(`g${n}`)) n += 1
  return `g${n}`
}

export function newFeature(type, features, outline, settings = {}) {
  const id = nextFeatureId(features)
  const depth = settings.depth ?? 3
  const bit = settings.bit ?? ''
  if (type === 'flute_array') {
    return { id, type, face: 'front', depth, bit, profile: 'v', angle: 90, spacing: settings.spacing ?? 30, count: null, direction: 'vertical', offset: null, spacing_along: 'straight', edge: null }
  }
  const [x0, y0, x1, y1] = outlineBox(outline)
  const y = rnd((y0 + y1) / 2)
  const path = { from: [rnd(x0), y], segments: [{ type: 'line', to: [rnd(x1), y] }] }
  if (type === 'v_groove') return { id, type, face: 'front', depth, bit, profile: 'v', angle: 90, path }
  return { id, type: 'groove', face: 'front', depth, bit, profile: 'flat', width: settings.width ?? 6, path }
}

export function replaceAt(features, index, feature) {
  return features.map((f, i) => (i === index ? feature : f))
}

export function removeAt(features, index) {
  return features.filter((_, i) => i !== index)
}

export function setField(feature, key, value) {
  const next = { ...feature, [key]: value }
  if (key === 'profile') {
    if (value === 'v') {
      next.angle = feature.angle ?? 90
      delete next.width
    } else {
      next.width = feature.width ?? 6
      delete next.angle
    }
  }
  if (key === 'direction') {
    if (value === 'angle') next.direction_angle = feature.direction_angle ?? 45
    else delete next.direction_angle
  }
  if (key === 'spacing_along' && value === 'straight') next.edge = null
  if (key === 'type') {
    if (value === 'v_groove') {
      next.profile = 'v'
      next.angle = feature.angle ?? 90
      delete next.width
    } else if (value === 'groove') {
      next.profile = feature.profile === 'round' ? 'round' : 'flat'
      next.width = feature.width ?? 6
      delete next.angle
    }
  }
  return next
}

export function pathPoints(feature) {
  if (!hasPath(feature)) return []
  return [feature.path.from, ...feature.path.segments.map((s) => s.to)]
}

export function setPathPoint(feature, k, point) {
  const p = [rnd(point[0]), rnd(point[1])]
  if (k === 0) return { ...feature, path: { ...feature.path, from: p } }
  const segments = feature.path.segments.map((s, i) => {
    if (i !== k - 1) return s
    const moved = { ...s, to: p }
    if (moved.center != null) {
      delete moved.center
      moved.radius = moved.radius ?? 100
      moved.large = moved.large ?? false
    }
    return moved
  })
  return { ...feature, path: { ...feature.path, segments } }
}

export function movePath(feature, delta) {
  if (!hasPath(feature)) return feature
  const move = (p) => [rnd(p[0] + delta[0]), rnd(p[1] + delta[1])]
  const segments = feature.path.segments.map((s) => {
    const out = { ...s, to: move(s.to) }
    if (s.center != null) out.center = move(s.center)
    return out
  })
  return { ...feature, path: { from: move(feature.path.from), segments } }
}

export function shiftFeatures(features, shift) {
  if (!shift || (!shift[0] && !shift[1]) || !Array.isArray(features)) return features
  return features.map((f) => movePath(f, shift))
}

export function addSegment(feature) {
  const pts = pathPoints(feature)
  const last = pts[pts.length - 1]
  const prev = pts[pts.length - 2]
  const to = [rnd(last[0] + (last[0] - prev[0]) / 2), rnd(last[1] + (last[1] - prev[1]) / 2)]
  return { ...feature, path: { ...feature.path, segments: [...feature.path.segments, { type: 'line', to }] } }
}

export function removeSegment(feature, i) {
  if (feature.path.segments.length < 2) return feature
  return { ...feature, path: { ...feature.path, segments: feature.path.segments.filter((_, k) => k !== i) } }
}

export function setSegmentKind(feature, i, kind) {
  const pts = pathPoints(feature)
  const segments = feature.path.segments.map((s, k) => {
    if (k !== i || s.type === kind) return s
    if (kind === 'line') return { type: 'line', to: s.to }
    const a = pts[k]
    const b = s.to
    const chord = Math.hypot(b[0] - a[0], b[1] - a[1])
    return { type: 'arc', to: s.to, radius: rnd(Math.max(chord, 1)), large: false, clockwise: false }
  })
  return { ...feature, path: { ...feature.path, segments } }
}

export function setSegmentArc(feature, i, patch) {
  const segments = feature.path.segments.map((s, k) => {
    if (k !== i) return s
    const out = { ...s, ...patch }
    if ('radius' in patch) delete out.center
    if (out.center == null) out.large = out.large ?? false
    return out
  })
  return { ...feature, path: { ...feature.path, segments } }
}

export function segmentRadius(feature, i) {
  const s = feature.path.segments[i]
  if (s.type !== 'arc') return null
  if (s.radius != null) return s.radius
  return Math.hypot(s.to[0] - s.center[0], s.to[1] - s.center[1])
}

export function featureSummary(resolved) {
  if (!resolved) return null
  return { count: resolved.grooves.length, length: grooveLength(resolved), cutWidth: resolved.cutWidth }
}

export function previewLines(resolved) {
  return resolved.grooves.flatMap((g) => g.pieces.map((segs) => segs))
}

export function safeClean(features) {
  try {
    return cleanFeatures(features)
  } catch {
    return null
  }
}

export function pathSegments(feature) {
  try {
    return buildPath(feature.path)
  } catch {
    return []
  }
}
