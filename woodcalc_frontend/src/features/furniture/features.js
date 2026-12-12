import { Arc, Line, OutlineError, TOL, arcCenterFromRadius, asPoint, bbox, dist, infiniteLineCircle, inside, intersections, parseOutline } from './outline'

export const FEATURE_TYPES = ['groove', 'v_groove', 'flute_array']
export const PROFILES = ['flat', 'round', 'v']
export const V_ANGLES = [60, 90, 120]
export const DIRECTIONS = ['vertical', 'horizontal', 'angle']
export const SPACING_ALONG = ['straight', 'arc']
export const FACES = ['front', 'back']
export const MAX_FEATURES = 100
export const MAX_PATH_SEGMENTS = 200
export const MAX_GROOVES = 2000
export const MAX_BIT_NAME = 60
const MAX_ID = 20
const SAMPLE_AT = 0.37
const CLEAR_STEP = 0.25
const CLEAR_SAMPLES = 40000
const BISECT = 40
const KIND_NAMES = { groove: 'Groove', v_groove: 'V-groove', flute_array: 'Groove array' }

const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

export function fmt(v) {
  const s = (Math.round(v * 100) / 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
  return s === '-0' || s === '' ? '0' : s
}

export const labelOf = (feature, index) => `${KIND_NAMES[feature?.type] || 'Feature'} ${index + 1}`

function number(raw, key, where, index, { positive = false, minimum = null, fallback = null, required = true } = {}) {
  const v = raw[key]
  if (v == null) {
    if (fallback != null || !required) return fallback
    throw new OutlineError('bad_value', `${where}: ${key} is required.`, { feature: index })
  }
  if (!isNum(v)) throw new OutlineError('bad_value', `${where}: ${key} must be a number.`, { feature: index })
  if (positive && v <= 0) throw new OutlineError('bad_value', `${where}: ${key} must be greater than 0.`, { feature: index })
  if (minimum != null && v < minimum) throw new OutlineError('bad_value', `${where}: ${key} must be at least ${fmt(minimum)}.`, { feature: index })
  return v
}

function choice(raw, key, options, where, index, fallback) {
  const v = raw[key] ?? fallback
  if (!options.includes(v)) throw new OutlineError('bad_value', `${where}: ${key} must be one of ${options.join(', ')}.`, { feature: index })
  return v
}

function cleanPath(raw, where, index) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new OutlineError('bad_feature', `${where}: path must be an object with from and segments.`, { feature: index })
  const start = asPoint(raw.from, `${where} path start`)
  const segs = raw.segments
  if (!Array.isArray(segs) || !segs.length) throw new OutlineError('bad_feature', `${where}: the path needs at least one segment.`, { feature: index })
  if (segs.length > MAX_PATH_SEGMENTS) throw new OutlineError('bad_feature', `${where}: at most ${MAX_PATH_SEGMENTS} path segments.`, { feature: index })
  const out = segs.map((seg, i) => {
    const label = `${where} path segment ${i + 1}`
    if (!seg || typeof seg !== 'object' || !['line', 'arc'].includes(seg.type)) throw new OutlineError('bad_feature', `${label}: type must be "line" or "arc".`, { feature: index })
    const clean = { type: seg.type, to: asPoint(seg.to, label) }
    if (seg.type === 'arc') {
      const clockwise = seg.clockwise ?? false
      if (typeof clockwise !== 'boolean') throw new OutlineError('bad_feature', `${label}: clockwise must be true or false.`, { feature: index })
      clean.clockwise = clockwise
      if (seg.center != null) {
        clean.center = asPoint(seg.center, label)
      } else {
        if (!isNum(seg.radius) || seg.radius <= 0) throw new OutlineError('bad_feature', `${label}: an arc needs a center or a positive radius.`, { feature: index })
        const large = seg.large ?? false
        if (typeof large !== 'boolean') throw new OutlineError('bad_feature', `${label}: large must be true or false.`, { feature: index })
        clean.radius = seg.radius
        clean.large = large
      }
    }
    return clean
  })
  return { from: start, segments: out }
}

function cleanFeature(raw, index, seen) {
  if (!raw || typeof raw !== 'object' || !FEATURE_TYPES.includes(raw.type)) {
    throw new OutlineError('bad_feature', `Feature ${index + 1}: type must be one of ${FEATURE_TYPES.join(', ')}.`, { feature: index })
  }
  const where = labelOf(raw, index)
  const id = raw.id
  if (typeof id !== 'string' || !id.trim() || id.length > MAX_ID) throw new OutlineError('bad_feature', `${where}: id must be a short text.`, { feature: index })
  if (seen.has(id)) throw new OutlineError('bad_feature', `${where}: id "${id}" is used twice.`, { feature: index })
  seen.add(id)
  const bit = raw.bit || ''
  if (typeof bit !== 'string' || bit.length > MAX_BIT_NAME) throw new OutlineError('bad_value', `${where}: bit must be a text of at most ${MAX_BIT_NAME} characters.`, { feature: index })
  const out = {
    id,
    type: raw.type,
    face: choice(raw, 'face', FACES, where, index, 'front'),
    depth: number(raw, 'depth', where, index, { positive: true }),
    bit: bit.trim(),
  }
  if (raw.type === 'groove') {
    out.profile = choice(raw, 'profile', ['flat', 'round'], where, index, 'flat')
    out.width = number(raw, 'width', where, index, { positive: true })
    out.path = cleanPath(raw.path, where, index)
    return out
  }
  if (raw.type === 'v_groove') {
    out.profile = 'v'
    out.angle = choice(raw, 'angle', V_ANGLES, where, index, 90)
    out.path = cleanPath(raw.path, where, index)
    return out
  }
  out.profile = choice(raw, 'profile', PROFILES, where, index, 'v')
  if (out.profile === 'v') out.angle = choice(raw, 'angle', V_ANGLES, where, index, 90)
  else out.width = number(raw, 'width', where, index, { positive: true })
  out.spacing = number(raw, 'spacing', where, index, { positive: true })
  const count = raw.count ?? null
  if (count !== null && (!Number.isInteger(count) || count < 1)) {
    throw new OutlineError('bad_value', `${where}: count must be a whole number of at least 1, or empty to fill the face.`, { feature: index })
  }
  out.count = count
  out.direction = choice(raw, 'direction', DIRECTIONS, where, index, 'vertical')
  if (out.direction === 'angle') out.direction_angle = number(raw, 'direction_angle', where, index)
  out.offset = number(raw, 'offset', where, index, { minimum: 0, required: false })
  out.spacing_along = choice(raw, 'spacing_along', SPACING_ALONG, where, index, 'straight')
  const edge = raw.edge ?? null
  if (edge !== null && (!Number.isInteger(edge) || edge < 0)) throw new OutlineError('bad_value', `${where}: edge must be the number of an outline edge.`, { feature: index })
  out.edge = out.spacing_along === 'arc' ? edge : null
  return out
}

export function cleanFeatures(raw) {
  if (!Array.isArray(raw)) throw new OutlineError('bad_feature', 'features must be a list.')
  if (raw.length > MAX_FEATURES) throw new OutlineError('bad_feature', `At most ${MAX_FEATURES} features on one part.`)
  const seen = new Set()
  return raw.map((f, i) => cleanFeature(f, i, seen))
}

export function cutWidth(feature) {
  const { depth } = feature
  if (feature.profile === 'v') return 2 * depth * Math.tan((feature.angle * Math.PI) / 180 / 2)
  const { width } = feature
  if (feature.profile === 'round' && depth < width / 2) return 2 * Math.sqrt(depth * (width - depth))
  return width
}

export function buildPath(path) {
  let p = path.from
  return path.segments.map((raw) => {
    const to = raw.to
    let seg
    if (raw.type === 'line') seg = new Line(p, to)
    else {
      const c = raw.center != null ? raw.center : arcCenterFromRadius(p, to, raw.radius, raw.large ?? false, raw.clockwise, 'Groove path')
      seg = new Arc(p, to, c, raw.clockwise)
    }
    p = to
    return seg
  })
}

export function segmentDistance(seg, p) {
  if (seg.kind === 'line') {
    const e = sub(seg.p1, seg.p0)
    const den = dot(e, e)
    const t = den <= 0 ? 0 : Math.min(Math.max(dot(sub(p, seg.p0), e) / den, 0), 1)
    return dist(p, [seg.p0[0] + e[0] * t, seg.p0[1] + e[1] * t])
  }
  if (dist(p, seg.c) > 0 && seg.deltaOf(p) <= Math.abs(seg.sweep)) return Math.abs(dist(p, seg.c) - seg.r)
  return Math.min(dist(p, seg.p0), dist(p, seg.p1))
}

function subSegment(seg, a, b) {
  if (a <= 0 && b >= seg.length) return seg
  const p0 = seg.pointAt(a)
  const p1 = seg.pointAt(b)
  return seg.kind === 'line' ? new Line(p0, p1) : new Arc(p0, p1, seg.c, seg.clockwise)
}

export class Region {
  constructor(outline) {
    const { contour, holes } = parseOutline(outline)
    this.contour = contour
    this.holes = holes
    this.boundary = [...contour, ...holes.flat()]
    this.holeBoxes = holes.map((h) => bbox(h))
  }

  blocked(p, clearance) {
    for (let k = 0; k < this.holes.length; k++) {
      const [x0, y0, x1, y1] = this.holeBoxes[k]
      if (p[0] < x0 - clearance || p[0] > x1 + clearance || p[1] < y0 - clearance || p[1] > y1 + clearance) continue
      if (inside(this.holes[k], p)) return true
      if (this.holes[k].some((s) => segmentDistance(s, p) < clearance)) return true
    }
    return false
  }

  keptIntervals(seg, clearance) {
    const total = seg.length
    const n = Math.min(Math.max(1, Math.ceil(total / CLEAR_STEP)), CLEAR_SAMPLES)
    const ts = []
    for (let i = 0; i <= n; i++) ts.push(total * i / n)
    const states = ts.map((t) => this.blocked(seg.pointAt(t), clearance))
    if (!states.some(Boolean)) return [[0, total]]
    const edges = []
    for (let i = 0; i < n; i++) {
      if (states[i] === states[i + 1]) continue
      let lo = ts[i]
      let hi = ts[i + 1]
      for (let k = 0; k < BISECT; k++) {
        const mid = (lo + hi) / 2
        if (this.blocked(seg.pointAt(mid), clearance) === states[i]) lo = mid
        else hi = mid
      }
      edges.push((lo + hi) / 2)
    }
    const out = []
    let start = states[0] ? null : 0
    edges.forEach((e) => {
      if (start === null) start = e
      else { out.push([start, e]); start = null }
    })
    if (start !== null) out.push([start, total])
    return out.filter(([a, b]) => b - a > TOL)
  }

  clearPieces(segs, clearance) {
    if (!this.holes.length) return [segs]
    const pieces = []
    let current = []
    segs.forEach((seg) => {
      const total = seg.length
      let reachedEnd = false
      this.keptIntervals(seg, clearance).forEach(([a, b]) => {
        if (a > TOL && current.length) { pieces.push(current); current = [] }
        current.push(subSegment(seg, a, b))
        reachedEnd = b >= total - TOL
      })
      if (!reachedEnd && current.length) { pieces.push(current); current = [] }
    })
    if (current.length) pieces.push(current)
    return pieces
  }

  onBoundary(p) { return this.boundary.some((s) => s.contains(p)) }

  strictlyInside(p) { return inside(this.contour, p) && !this.holes.some((h) => inside(h, p)) }

  extent(n) {
    const values = []
    this.contour.forEach((seg) => {
      values.push(dot(seg.p0, n), dot(seg.p1, n))
      if (seg.kind === 'arc') {
        ;[1, -1].forEach((sign) => {
          const q = [seg.c[0] + sign * seg.r * n[0], seg.c[1] + sign * seg.r * n[1]]
          if (seg.contains(q)) values.push(dot(q, n))
        })
      }
    })
    return [Math.min(...values), Math.max(...values)]
  }

  clipLine(origin, d) {
    const params = []
    this.boundary.forEach((seg) => {
      if (seg.kind === 'line') {
        const e = sub(seg.p1, seg.p0)
        const den = d[0] * e[1] - d[1] * e[0]
        if (Math.abs(den) < 1e-12) return
        const w = sub(seg.p0, origin)
        const u = (w[0] * e[1] - w[1] * e[0]) / den
        const q = [origin[0] + d[0] * u, origin[1] + d[1] * u]
        if (seg.contains(q)) params.push(u)
      } else {
        infiniteLineCircle(origin, d, seg.c, seg.r).forEach((q) => { if (seg.contains(q)) params.push(dot(sub(q, origin), d)) })
      }
    })
    params.sort((a, b) => a - b)
    const pieces = []
    for (let i = 0; i + 1 < params.length; i++) {
      const u0 = params[i]
      const u1 = params[i + 1]
      if (u1 - u0 <= TOL) continue
      const um = u0 + (u1 - u0) * SAMPLE_AT
      const mid = [origin[0] + d[0] * um, origin[1] + d[1] * um]
      if (this.onBoundary(mid) || !this.strictlyInside(mid)) continue
      const last = pieces[pieces.length - 1]
      if (last && Math.abs(last[1] - u0) <= TOL) last[1] = u1
      else pieces.push([u0, u1])
    }
    return pieces.map(([a, b]) => new Line([origin[0] + d[0] * a, origin[1] + d[1] * a], [origin[0] + d[0] * b, origin[1] + d[1] * b]))
  }

  pathExit(segs) {
    for (const seg of segs) {
      const params = [0, seg.length]
      this.boundary.forEach((b) => intersections(seg, b).forEach((q) => params.push(seg.paramOf(q))))
      params.sort((a, b) => a - b)
      for (let i = 0; i + 1 < params.length; i++) {
        if (params[i + 1] - params[i] <= TOL) continue
        const m = seg.pointAt(params[i] + (params[i + 1] - params[i]) * SAMPLE_AT)
        if (!this.onBoundary(m) && !inside(this.contour, m)) return m
      }
    }
    return null
  }
}

export function directionVectors(feature) {
  let theta
  if (feature.direction === 'vertical') theta = 90
  else if (feature.direction === 'horizontal') theta = 0
  else theta = ((feature.direction_angle % 180) + 180) % 180
  const t = (theta * Math.PI) / 180
  const d = [Math.cos(t), Math.sin(t)]
  let n = [Math.sin(t), -Math.cos(t)]
  if (Math.abs(n[0]) < 1e-9) n = [0, Math.abs(n[1])]
  else if (n[0] < 0) n = [-n[0], -n[1]]
  return { d, n }
}

function referenceArc(region, feature, where, index) {
  const { edge } = feature
  if (edge != null) {
    if (edge >= region.contour.length || region.contour[edge].kind !== 'arc') {
      throw new OutlineError('bad_value', `${where}: outline edge ${edge + 1} is not a curved edge.`, { feature: index })
    }
    return region.contour[edge]
  }
  const arcs = region.contour.filter((s) => s.kind === 'arc')
  if (!arcs.length) throw new OutlineError('no_curve', `${where}: spacing along the arc needs a curved edge on the outline.`, { feature: index })
  return arcs.reduce((best, s) => (s.length > best.length ? s : best))
}

export function referenceArcIndex(outline, feature) {
  const region = new Region(outline)
  try {
    const arc = referenceArc(region, feature, '', 0)
    return region.contour.indexOf(arc)
  } catch {
    return -1
  }
}

function lattice(total, spacing, offset, count) {
  if (count != null) {
    if (offset == null) return Array.from({ length: count }, (_, k) => total / 2 + (k - (count - 1) / 2) * spacing)
    return Array.from({ length: count }, (_, k) => offset + k * spacing)
  }
  if (offset == null) {
    const k = Math.floor(total / 2 / spacing + 1e-9)
    return Array.from({ length: 2 * k + 1 }, (_, j) => total / 2 + (j - k) * spacing)
  }
  if (offset > total + TOL) return []
  const n = Math.floor((total - offset) / spacing + 1e-9)
  return Array.from({ length: n + 1 }, (_, j) => offset + j * spacing)
}

function arrayGrooves(region, feature, width, where, index) {
  const { d, n } = directionVectors(feature)
  const [lo, hi] = region.extent(n)
  const { spacing } = feature
  let total
  let toPoint
  if (feature.spacing_along === 'arc') {
    const arc = referenceArc(region, feature, where, index)
    total = arc.length
    toPoint = (s) => arc.pointAt(s)
  } else {
    total = hi - lo
    toPoint = (s) => [n[0] * (lo + s), n[1] * (lo + s)]
  }
  const clamp = (s) => Math.min(Math.max(s, 0), total)
  const fits = (s) => {
    if (s < -TOL || s > total + TOL) return false
    const p = dot(toPoint(clamp(s)), n)
    return p - lo >= width / 2 - TOL && hi - p >= width / 2 - TOL
  }
  if (feature.count != null && feature.count > MAX_GROOVES) throw new OutlineError('too_many_grooves', `${where}: at most ${MAX_GROOVES} grooves in one array.`, { feature: index })
  if (spacing < width - TOL) throw new OutlineError('spacing_too_small', `${where}: spacing ${fmt(spacing)} mm is smaller than the cut width ${fmt(width)} mm.`, { feature: index })
  let positions = lattice(total, spacing, feature.offset, feature.count)
  if (positions.length > MAX_GROOVES) throw new OutlineError('too_many_grooves', `${where}: at most ${MAX_GROOVES} grooves in one array.`, { feature: index })
  if (feature.count != null) {
    if (!positions.every(fits)) {
      const fit = lattice(total, spacing, feature.offset, null).filter(fits).length
      throw new OutlineError('too_many', `${where}: only ${fit} grooves fit at ${fmt(spacing)} mm spacing.`, { feature: index })
    }
  } else {
    positions = positions.filter(fits)
  }
  const grooves = []
  positions.forEach((s) => {
    const origin = toPoint(clamp(s))
    const lines = region.clipLine(origin, d)
    const pieces = lines.flatMap((line) => region.clearPieces([line], width / 2))
    if (pieces.length) grooves.push({ at: dot(origin, n), pieces })
    else if (feature.count != null && !lines.length) throw new OutlineError('outside', `${where}: a groove at ${fmt(s)} mm does not cross the part.`, { feature: index })
  })
  if (!grooves.length) throw new OutlineError('none_fit', `${where}: no groove fits on the part at this spacing.`, { feature: index })
  const ats = grooves.map((g) => g.at).sort((a, b) => a - b)
  for (let i = 0; i + 1 < ats.length; i++) {
    if (ats[i + 1] - ats[i] < width - TOL) {
      throw new OutlineError(
        'spacing_too_small',
        `${where}: some grooves are only ${fmt(ats[i + 1] - ats[i])} mm apart, less than the cut width ${fmt(width)} mm. Increase the spacing or make the curve shallower.`,
        { feature: index },
      )
    }
  }
  return grooves
}

function resolveFeature(region, feature, index, thickness) {
  const where = labelOf(feature, index)
  if (feature.depth >= thickness - TOL) {
    throw new OutlineError('too_deep', `${where}: depth ${fmt(feature.depth)} mm must be less than the part thickness ${fmt(thickness)} mm.`, { feature: index })
  }
  const width = cutWidth(feature)
  let grooves
  if (feature.type === 'flute_array') {
    grooves = arrayGrooves(region, feature, width, where, index)
  } else {
    const segs = buildPath(feature.path)
    if (segs.some((s) => s.length < TOL)) throw new OutlineError('bad_feature', `${where}: a path segment has zero length.`, { feature: index })
    const p = region.pathExit(segs)
    if (p) {
      throw new OutlineError('outside', `${where} runs outside the outline near (${p[0].toFixed(1)}, ${p[1].toFixed(1)}).`, { feature: index, point: [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10] })
    }
    const pieces = region.clearPieces(segs, width / 2)
    if (!pieces.length) throw new OutlineError('outside', `${where} lies inside a hole.`, { feature: index })
    grooves = [{ at: null, pieces }]
  }
  return { feature, index, cutWidth: width, grooves }
}

export function resolveFeatures(features, outline, thickness) {
  const region = new Region(outline)
  return features.map((f, i) => resolveFeature(region, f, i, Number(thickness)))
}

export const grooveLength = (resolved) => resolved.grooves.reduce((s, g) => s + g.pieces.reduce((a, piece) => a + piece.reduce((b, seg) => b + seg.length, 0), 0), 0)

const r2 = (v) => Math.round(v * 100) / 100

export function summarize(resolvedList) {
  return resolvedList.map((r) => ({
    id: r.feature.id,
    type: r.feature.type,
    profile: r.feature.profile,
    face: r.feature.face,
    depth_mm: r2(r.feature.depth),
    cut_width_mm: r2(r.cutWidth),
    count: r.grooves.length,
    length_mm: r2(grooveLength(r)),
  }))
}

export function validateFeatures(raw, outline, thickness) {
  const features = cleanFeatures(raw)
  return { features, resolved: resolveFeatures(features, outline, thickness) }
}

export function evaluateFeatures(raw, outline, thickness) {
  try {
    const { features, resolved } = validateFeatures(raw || [], outline, thickness)
    return { features, resolved, error: null }
  } catch (e) {
    if (e instanceof OutlineError) return { features: null, resolved: null, error: e.asDict() }
    throw e
  }
}

export function partGrooves(part) {
  if (!Array.isArray(part?.features) || !part.features.length || !part.outline) return { resolved: [], error: null }
  const r = evaluateFeatures(part.features, part.outline, part.thickness)
  return { resolved: r.resolved || [], error: r.error }
}

export function grooveTotals(resolvedList) {
  return (resolvedList || []).reduce((t, r) => ({ count: t.count + r.grooves.length, length: t.length + grooveLength(r) }), { count: 0, length: 0 })
}
