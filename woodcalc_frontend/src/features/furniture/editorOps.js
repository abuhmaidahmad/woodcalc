import { Arc, Line, OUTLINE_VERSION, arcCenterFromRadius, bbox, measure, parseLoop, resolveSource, resolveSourceLoops, rnd } from './outline'

const EPS = 1e-6
const SIZE_TOL = 0.05

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
const mul = (a, k) => [a[0] * k, a[1] * k]
const len = (a) => Math.hypot(a[0], a[1])
const leftNormal = (a) => { const n = len(a) || 1; return [-a[1] / n, a[0] / n] }
const pt = (p) => [rnd(p[0]), rnd(p[1])]
const clone = (v) => JSON.parse(JSON.stringify(v))

export function contourTarget() {
  return { kind: 'contour' }
}

export function holeTarget(index) {
  return { kind: 'hole', index }
}

export function rectangleSource(width, height) {
  const w = Number(width)
  const h = Number(height)
  return {
    version: OUTLINE_VERSION,
    contour: [{ type: 'line', to: [w, 0] }, { type: 'line', to: [w, h] }, { type: 'line', to: [0, h] }, { type: 'line', to: [0, 0] }],
    holes: [],
    corner_treatments: [],
    nominal: { width: w, height: h },
  }
}

export function getLoop(source, target) {
  if (target.kind === 'contour') return source.contour
  const hole = source.holes[target.index]
  return hole?.type === 'free' ? hole.contour : null
}

function withLoop(source, target, loop) {
  if (target.kind === 'contour') return { ...source, contour: loop }
  const holes = source.holes.slice()
  holes[target.index] = { ...holes[target.index], contour: loop }
  return { ...source, holes }
}

export function loopVertices(loop) {
  return loop.map((_, i) => loop[(i - 1 + loop.length) % loop.length].to)
}

function segmentEnds(loop, i) {
  const n = loop.length
  return [loop[(i - 1 + n) % n].to, loop[i].to]
}

function centerOf(seg, p0, p1) {
  if (seg.center) return seg.center
  return arcCenterFromRadius(p0, p1, seg.radius, seg.large ?? false, seg.clockwise ?? false)
}

export function segmentShape(loop, i) {
  const [p0, p1] = segmentEnds(loop, i)
  const seg = loop[i]
  return seg.type === 'arc' ? new Arc(p0, p1, centerOf(seg, p0, p1), seg.clockwise ?? false) : new Line(p0, p1)
}

export function sagittaOf(loop, i) {
  const seg = loop[i]
  if (seg.type !== 'arc') return 0
  const [p0, p1] = segmentEnds(loop, i)
  const arc = segmentShape(loop, i)
  const mid = add(p0, mul(sub(p1, p0), 0.5))
  const n = leftNormal(sub(p1, p0))
  const m = arc.midpoint()
  return (m[0] - mid[0]) * n[0] + (m[1] - mid[1]) * n[1]
}

export function arcFromSagitta(p0, p1, s, to = p1) {
  const chord = sub(p1, p0)
  const half = len(chord) / 2
  if (Math.abs(s) < EPS || half < EPS) return { type: 'line', to: pt(to) }
  const r = (half * half + s * s) / (2 * Math.abs(s))
  const n = leftNormal(chord)
  const mid = add(p0, mul(chord, 0.5))
  const center = add(mid, mul(n, s - Math.sign(s) * r))
  return { type: 'arc', to: pt(to), center: pt(center), clockwise: s > 0 }
}

export function normalizeArcs(source) {
  const fix = (loop) => loop.map((seg, i) => {
    if (seg.type !== 'arc' || seg.center) return { ...seg }
    const [p0, p1] = segmentEnds(loop, i)
    return { type: 'arc', to: seg.to, center: pt(centerOf(seg, p0, p1)), clockwise: seg.clockwise ?? false }
  })
  return {
    ...source,
    version: OUTLINE_VERSION,
    contour: fix(source.contour || []),
    holes: (source.holes || []).map((h) => (h.type === 'free' ? { ...h, contour: fix(h.contour) } : { ...h })),
    corner_treatments: [...(source.corner_treatments || [])],
  }
}

function rebuildArc(loop, original, i) {
  const seg = loop[i]
  if (seg.type !== 'arc') return seg
  const s = sagittaOf(original, i)
  const [p0, p1] = segmentEnds(loop, i)
  return arcFromSagitta(p0, p1, s, seg.to)
}

function moveLoopVertices(loop, moves) {
  const n = loop.length
  const out = loop.map((seg) => ({ ...seg }))
  const touched = new Set()
  moves.forEach((p, v) => {
    const prev = (v - 1 + n) % n
    out[prev] = { ...out[prev], to: pt(p) }
    touched.add(prev)
    touched.add(v)
  })
  touched.forEach((i) => { out[i] = rebuildArc(out, loop, i) })
  return out
}

export function moveVertex(source, target, v, p) {
  const loop = getLoop(source, target)
  return withLoop(source, target, moveLoopVertices(loop, new Map([[v, p]])))
}

export function setSagitta(source, target, i, s) {
  const loop = getLoop(source, target)
  const [p0, p1] = segmentEnds(loop, i)
  const out = loop.slice()
  out[i] = arcFromSagitta(p0, p1, s, loop[i].to)
  return withLoop(source, target, out)
}

export function loopIsCounterClockwise(loop) {
  const v = loopVertices(loop)
  let a = 0
  for (let i = 0; i < v.length; i++) {
    const p = v[i]
    const q = v[(i + 1) % v.length]
    a += p[0] * q[1] - q[0] * p[1]
  }
  return a > 0
}

export function setSegmentKind(source, target, i, kind) {
  const loop = getLoop(source, target)
  if (kind === 'line') return setSagitta(source, target, i, 0)
  if (loop[i].type === 'arc') return source
  const [p0, p1] = segmentEnds(loop, i)
  const outward = loopIsCounterClockwise(loop) ? -1 : 1
  return setSagitta(source, target, i, outward * len(sub(p1, p0)) * 0.1)
}

export function setRadius(source, target, i, radius) {
  const loop = getLoop(source, target)
  const [p0, p1] = segmentEnds(loop, i)
  const half = len(sub(p1, p0)) / 2
  const r = Number(radius)
  if (!(r >= half)) return null
  const current = sagittaOf(loop, i)
  const large = Math.abs(current) > half
  const root = Math.sqrt(Math.max(0, r * r - half * half))
  const magnitude = large ? r + root : r - root
  return setSagitta(source, target, i, (Math.sign(current) || 1) * magnitude)
}

export function setSegmentLength(source, target, i, length) {
  const loop = getLoop(source, target)
  const L = Number(length)
  if (!(L > 0) || loop[i].type !== 'line') return null
  const [p0, p1] = segmentEnds(loop, i)
  const d = sub(p1, p0)
  const n = len(d)
  if (n < EPS) return null
  return moveVertex(source, target, (i + 1) % loop.length, add(p0, mul(d, L / n)))
}

export function insertVertex(source, target, i, at = null) {
  const loop = getLoop(source, target)
  const shape = segmentShape(loop, i)
  const s = at ? Math.min(Math.max(shape.paramOf(at), shape.length * 0.05), shape.length * 0.95) : shape.length / 2
  const mid = pt(shape.pointAt(s))
  const seg = loop[i]
  const first = seg.type === 'arc' ? { type: 'arc', to: mid, center: pt(shape.c), clockwise: shape.clockwise } : { type: 'line', to: mid }
  const second = seg.type === 'arc' ? { type: 'arc', to: seg.to, center: pt(shape.c), clockwise: shape.clockwise } : { type: 'line', to: seg.to }
  const out = [...loop.slice(0, i), first, second, ...loop.slice(i + 1)]
  let next = withLoop(source, target, out)
  if (target.kind === 'contour') {
    next = { ...next, corner_treatments: (source.corner_treatments || []).map((c) => (c.vertex > i ? { ...c, vertex: c.vertex + 1 } : c)) }
  }
  return next
}

export function removeVertex(source, target, v) {
  const loop = getLoop(source, target)
  const n = loop.length
  if (n <= 3) return null
  const prev = (v - 1 + n) % n
  const merged = { type: 'line', to: loop[v].to }
  let out
  if (prev < v) out = [...loop.slice(0, prev), merged, ...loop.slice(v + 1)]
  else out = [merged, ...loop.slice(1, prev)]
  let next = withLoop(source, target, out)
  if (target.kind === 'contour') {
    const renumber = v === 0 ? (k) => (k === n - 1 ? 0 : k) : (k) => (k > v ? k - 1 : k)
    next = {
      ...next,
      corner_treatments: (source.corner_treatments || [])
        .filter((c) => c.vertex !== v)
        .map((c) => ({ ...c, vertex: renumber(c.vertex) }))
        .sort((a, b) => a.vertex - b.vertex),
    }
  }
  return next
}

export function cornerOf(source, v) {
  return (source.corner_treatments || []).find((c) => c.vertex === v) || null
}

export function setCorner(source, v, type, size) {
  const rest = (source.corner_treatments || []).filter((c) => c.vertex !== v)
  if (!type) return { ...source, corner_treatments: rest }
  return { ...source, corner_treatments: [...rest, { vertex: v, type, size: Number(size) }].sort((a, b) => a.vertex - b.vertex) }
}

export function setAllCorners(source, type, size) {
  if (!type) return { ...source, corner_treatments: [] }
  return { ...source, corner_treatments: source.contour.map((_, v) => ({ vertex: v, type, size: Number(size) })) }
}

export const HOLE_DEFAULTS = {
  rect: { width: 100, height: 60, corner_radius: 0, angle: 0 },
  slot: { length: 120, width: 30, angle: 0 },
  circle: { diameter: 35 },
  free: null,
}

export function addHole(source, type, center) {
  const [cx, cy] = pt(center)
  let hole
  if (type === 'free') {
    const h = 40
    hole = { type: 'free', contour: [
      { type: 'line', to: [cx + h, cy - h] }, { type: 'line', to: [cx + h, cy + h] },
      { type: 'line', to: [cx - h, cy + h] }, { type: 'line', to: [cx - h, cy - h] },
    ] }
  } else {
    hole = { type, cx, cy, ...HOLE_DEFAULTS[type] }
  }
  return { ...source, holes: [...(source.holes || []), hole] }
}

export function updateHole(source, k, patch) {
  const holes = source.holes.slice()
  holes[k] = { ...holes[k], ...patch }
  return { ...source, holes }
}

export function removeHole(source, k) {
  return { ...source, holes: source.holes.filter((_, i) => i !== k) }
}

export function holeCenter(hole) {
  if (hole.type !== 'free') return [hole.cx, hole.cy]
  const [x0, y0, x1, y1] = bbox(parseLoop(hole.contour, 'Hole'))
  return [(x0 + x1) / 2, (y0 + y1) / 2]
}

function translateSegments(loop, d) {
  return loop.map((seg) => ({ ...seg, to: pt(add(seg.to, d)), ...(seg.center ? { center: pt(add(seg.center, d)) } : {}) }))
}

export function moveHole(source, k, center) {
  const hole = source.holes[k]
  if (hole.type !== 'free') return updateHole(source, k, { cx: rnd(center[0]), cy: rnd(center[1]) })
  const d = sub(center, holeCenter(hole))
  return updateHole(source, k, { contour: translateSegments(hole.contour, d) })
}

export function baseBox(source) {
  return bbox(parseLoop(source.contour, 'Outline'))
}

export function stretch(source, axis, size) {
  const target = Number(size)
  if (!(target > 0)) return null
  const a = axis === 'width' ? 0 : 1
  const box = baseBox(source)
  const current = box[a + 2] - box[a]
  const delta = target - current
  const mid = box[a] + current / 2
  const shiftPoint = (p) => (p[a] > mid + EPS ? (a === 0 ? [p[0] + delta, p[1]] : [p[0], p[1] + delta]) : p)
  const stretchLoop = (loop) => {
    const moves = new Map()
    loopVertices(loop).forEach((p, v) => {
      const q = shiftPoint(p)
      if (q !== p) moves.set(v, q)
    })
    return moveLoopVertices(loop, moves)
  }
  const holes = (source.holes || []).map((h) => {
    if (h.type === 'free') return { ...h, contour: stretchLoop(h.contour) }
    const [cx, cy] = shiftPoint([h.cx, h.cy])
    return { ...h, cx: rnd(cx), cy: rnd(cy) }
  })
  return { ...source, contour: stretchLoop(source.contour), holes, nominal: { ...currentNominal(source), [axis]: rnd(target) } }
}

export function currentNominal(source) {
  if (source.nominal && Number(source.nominal.width) > 0 && Number(source.nominal.height) > 0) return { ...source.nominal }
  const [x0, y0, x1, y1] = baseBox(source)
  return { width: rnd(x1 - x0), height: rnd(y1 - y0) }
}

export function evaluate(source) {
  try {
    const { outline, source: normalized, shift } = resolveSource(source)
    return { ok: true, outline, source: normalized, shift, measure: measure(outline), error: null }
  } catch (error) {
    return { ok: false, outline: null, source, shift: [0, 0], measure: null, error }
  }
}

export function sizeReport(source, result = evaluate(source)) {
  const nominal = currentNominal(source)
  if (!result.ok) return { nominal, actual: null, warnings: [] }
  const actual = { width: result.measure.bbox.width, height: result.measure.bbox.height }
  let base = null
  let vertexBox = null
  try {
    const { base: baseLoop } = resolveSourceLoops(source)
    const b = bbox(baseLoop)
    base = { width: b[2] - b[0], height: b[3] - b[1] }
    const v = loopVertices(source.contour)
    const xs = v.map((p) => p[0])
    const ys = v.map((p) => p[1])
    vertexBox = { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
  } catch {
    base = null
  }
  const warnings = []
  for (const axis of ['width', 'height']) {
    if (Math.abs(actual[axis] - nominal[axis]) <= SIZE_TOL) continue
    const reasons = []
    if (base && (source.corner_treatments || []).length && Math.abs(actual[axis] - base[axis]) > SIZE_TOL) reasons.push('corners')
    if (base && vertexBox && Math.abs(base[axis] - vertexBox[axis]) > SIZE_TOL) reasons.push('arcs')
    if (!reasons.length) reasons.push('edited')
    warnings.push({ axis, typed: nominal[axis], actual: actual[axis], reasons })
  }
  return { nominal, actual, warnings }
}

export function acceptActualSize(source) {
  const r = sizeReport(source)
  if (!r.actual) return source
  return { ...source, nominal: { ...r.actual } }
}

export function copySource(source) {
  return clone(source)
}
