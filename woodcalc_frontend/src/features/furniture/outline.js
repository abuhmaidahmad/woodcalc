export const OUTLINE_VERSION = 1
export const TOL = 0.01
export const RADIUS_TOL = 0.05
export const MIN_SEGMENT = 0.1
export const MAX_SEGMENTS_PER_LOOP = 500
export const MAX_SEGMENTS_TOTAL = 2000
const TWO_PI = 2 * Math.PI
const PARALLEL = 1e-6
const HOLE_TYPES = ['rect', 'slot', 'circle', 'free']
const CORNER_TYPES = ['round', 'chamfer']

export class OutlineError extends Error {
  constructor(code, message, detail = {}) {
    super(message)
    this.code = code
    this.detail = detail
  }

  asDict() {
    return { code: this.code, message: this.message, ...this.detail }
  }
}

const mod = (a, n) => ((a % n) + n) % n
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
const mul = (a, k) => [a[0] * k, a[1] * k]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const cross = (a, b) => a[0] * b[1] - a[1] * b[0]
const len = (a) => Math.hypot(a[0], a[1])
export const dist = (a, b) => len(sub(a, b))
const unit = (a) => { const n = len(a); return [a[0] / n, a[1] / n] }
const leftNormal = (a) => [-a[1], a[0]]
const samePoint = (a, b, tol = TOL * 5) => dist(a, b) <= tol
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

export function rnd(v) {
  const r = Math.round(v * 100) / 100
  return r === 0 ? 0 : r
}

function asPoint(value, where) {
  if (!Array.isArray(value) || value.length !== 2) throw new OutlineError('bad_point', `${where}: a point must be [x, y].`)
  if (!value.every(isNum)) throw new OutlineError('bad_point', `${where}: coordinates must be finite numbers.`)
  return [value[0], value[1]]
}

export class Line {
  constructor(p0, p1) { this.kind = 'line'; this.p0 = p0; this.p1 = p1 }
  get length() { return dist(this.p0, this.p1) }
  tangentAtStart() { return unit(sub(this.p1, this.p0)) }
  tangentAtEnd() { return this.tangentAtStart() }
  paramOf(p) { const d = sub(this.p1, this.p0); return dot(sub(p, this.p0), d) / dot(d, d) * this.length }
  pointAt(s) { return add(this.p0, mul(this.tangentAtStart(), s)) }
  contains(p, tol = TOL) {
    const s = this.paramOf(p)
    if (s < -tol || s > this.length + tol) return false
    return dist(this.pointAt(Math.max(0, Math.min(this.length, s))), p) <= tol
  }
  offset(d) { const n = mul(leftNormal(this.tangentAtStart()), d); return new Line(add(this.p0, n), add(this.p1, n)) }
  foot(p) { return this.pointAt(this.paramOf(p)) }
  chordArea() { return cross(this.p0, this.p1) / 2 }
  bboxPoints() { return [this.p0, this.p1] }
  withEnds(p0, p1) { return new Line(p0, p1) }
  reversed() { return new Line(this.p1, this.p0) }
  translated(d) { return new Line(add(this.p0, d), add(this.p1, d)) }
  toJSON() { return { type: 'line', to: [this.p1[0], this.p1[1]] } }
}

export class Arc {
  constructor(p0, p1, c, clockwise) {
    this.kind = 'arc'
    this.p0 = p0
    this.p1 = p1
    this.c = c
    this.clockwise = clockwise
    this.r = (dist(p0, c) + dist(p1, c)) / 2
    this.a0 = Math.atan2(p0[1] - c[1], p0[0] - c[0])
    const a1 = Math.atan2(p1[1] - c[1], p1[0] - c[0])
    this.sweep = clockwise ? -mod(this.a0 - a1, TWO_PI) : mod(a1 - this.a0, TWO_PI)
  }
  get orientation() { return this.clockwise ? -1 : 1 }
  get length() { return this.r * Math.abs(this.sweep) }
  angleOf(p) { return Math.atan2(p[1] - this.c[1], p[0] - this.c[0]) }
  deltaOf(p) { const a = this.angleOf(p); return mod(this.clockwise ? this.a0 - a : a - this.a0, TWO_PI) }
  paramOf(p) {
    let d = this.deltaOf(p)
    if (d > Math.abs(this.sweep) && d > TWO_PI - TOL / Math.max(this.r, TOL)) d -= TWO_PI
    return d * this.r
  }
  pointAt(s) {
    const a = this.a0 + this.orientation * s / this.r
    return [this.c[0] + this.r * Math.cos(a), this.c[1] + this.r * Math.sin(a)]
  }
  tangentAtAngle(a) { return [-Math.sin(a) * this.orientation, Math.cos(a) * this.orientation] }
  tangentAtStart() { return this.tangentAtAngle(this.a0) }
  tangentAtEnd() { return this.tangentAtAngle(this.a0 + this.sweep) }
  contains(p, tol = TOL) {
    if (Math.abs(dist(p, this.c) - this.r) > tol) return false
    const angtol = tol / Math.max(this.r, tol)
    const d = this.deltaOf(p)
    return d <= Math.abs(this.sweep) + angtol || d >= TWO_PI - angtol
  }
  offset(d) { const r = this.r - this.orientation * d; return r <= TOL ? null : { c: this.c, r } }
  foot(p) { return add(this.c, mul(unit(sub(p, this.c)), this.r)) }
  midpoint() { return this.pointAt(this.length / 2) }
  chordArea() { return cross(this.p0, this.p1) / 2 + this.r * this.r / 2 * (this.sweep - Math.sin(this.sweep)) }
  bboxPoints() {
    const pts = [this.p0, this.p1]
    const edge = RADIUS_TOL / Math.max(this.r, RADIUS_TOL)
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2
      const p = [this.c[0] + this.r * Math.cos(a), this.c[1] + this.r * Math.sin(a)]
      const d = this.deltaOf(p)
      if (d > edge && d < Math.abs(this.sweep) - edge) pts.push(p)
    }
    return pts
  }
  withEnds(p0, p1) { return new Arc(p0, p1, this.c, this.clockwise) }
  reversed() { return new Arc(this.p1, this.p0, this.c, !this.clockwise) }
  translated(d) { return new Arc(add(this.p0, d), add(this.p1, d), add(this.c, d), this.clockwise) }
  toJSON() { return { type: 'arc', to: [this.p1[0], this.p1[1]], center: [this.c[0], this.c[1]], clockwise: this.clockwise } }
}

export function arcCenterFromRadius(p0, p1, r, large, clockwise, where = 'Arc') {
  const half = dist(p0, p1) / 2
  if (half < TOL) throw new OutlineError('zero_length', `${where}: the arc starts and ends at the same point.`)
  if (r < half - RADIUS_TOL) throw new OutlineError('radius_too_small', `${where}: radius ${r} is smaller than half the distance between its ends (${half.toFixed(2)}).`)
  const h = Math.sqrt(Math.max(0, r * r - half * half))
  const mid = mul(add(p0, p1), 0.5)
  const n = leftNormal(unit(sub(p1, p0)))
  return add(mid, mul(n, (clockwise === large ? 1 : -1) * h))
}

export function parseLoop(raw, where) {
  if (!Array.isArray(raw) || raw.length < 2) throw new OutlineError('too_few_segments', `${where}: a closed outline needs at least 2 segments.`)
  if (raw.length > MAX_SEGMENTS_PER_LOOP) throw new OutlineError('too_many_segments', `${where}: at most ${MAX_SEGMENTS_PER_LOOP} segments.`)
  raw.forEach((seg, i) => {
    if (!seg || typeof seg !== 'object' || !['line', 'arc'].includes(seg.type)) {
      throw new OutlineError('bad_segment', `${where} segment ${i + 1}: type must be "line" or "arc".`, { segment: i })
    }
  })
  const ends = raw.map((seg, i) => asPoint(seg.to, `${where} segment ${i + 1}`))
  return raw.map((seg, i) => {
    const label = `${where} segment ${i + 1}`
    const p0 = ends[(i - 1 + raw.length) % raw.length]
    const p1 = ends[i]
    if (seg.type === 'line') return new Line(p0, p1)
    const clockwise = seg.clockwise ?? false
    if (typeof clockwise !== 'boolean') throw new OutlineError('bad_segment', `${label}: clockwise must be true or false.`, { segment: i })
    let c
    if (seg.center != null) {
      c = asPoint(seg.center, label)
    } else {
      const r = seg.radius
      if (!isNum(r) || r <= 0) throw new OutlineError('bad_segment', `${label}: an arc needs a center or a positive radius.`, { segment: i })
      const large = seg.large ?? false
      if (typeof large !== 'boolean') throw new OutlineError('bad_segment', `${label}: large must be true or false.`, { segment: i })
      c = arcCenterFromRadius(p0, p1, r, large, clockwise, label)
    }
    return new Arc(p0, p1, c, clockwise)
  })
}

function checkSegments(loop, where) {
  loop.forEach((seg, i) => {
    const label = `${where} segment ${i + 1}`
    if (seg.kind === 'line' && dist(seg.p0, seg.p1) < TOL) throw new OutlineError('zero_length', `${label} has zero length.`, { segment: i })
    if (seg.kind === 'arc') {
      if (dist(seg.p0, seg.p1) < TOL) throw new OutlineError('zero_length', `${label}: an arc must not start and end at the same point. Use two arcs for a full circle.`, { segment: i })
      if (Math.abs(dist(seg.p0, seg.c) - dist(seg.p1, seg.c)) > RADIUS_TOL) throw new OutlineError('bad_arc', `${label}: the center is not the same distance from both ends of the arc.`, { segment: i })
    }
    if (seg.length < MIN_SEGMENT) throw new OutlineError('too_short', `${label} is shorter than ${MIN_SEGMENT} mm.`, { segment: i })
  })
}

export const signedArea = (loop) => loop.reduce((s, seg) => s + seg.chordArea(), 0)
export const perimeter = (loop) => loop.reduce((s, seg) => s + seg.length, 0)

export function bbox(loop) {
  const pts = loop.flatMap((seg) => seg.bboxPoints())
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

const reverseLoop = (loop) => loop.slice().reverse().map((seg) => seg.reversed())
const oriented = (loop, ccw) => ((signedArea(loop) > 0) === ccw ? loop : reverseLoop(loop))

function lineLine(a, b) {
  const d1 = sub(a.p1, a.p0)
  const d2 = sub(b.p1, b.p0)
  const den = cross(d1, d2)
  if (Math.abs(den) < 1e-12 * Math.max(1, len(d1) * len(d2))) {
    if (Math.abs(cross(d1, sub(b.p0, a.p0))) / Math.max(len(d1), 1e-12) > TOL) return []
    return [a.p0, a.p1].filter((p) => b.contains(p)).concat([b.p0, b.p1].filter((p) => a.contains(p)))
  }
  const t = cross(sub(b.p0, a.p0), d2) / den
  const p = add(a.p0, mul(d1, t))
  return a.contains(p) && b.contains(p) ? [p] : []
}

function infiniteLineCircle(p0, d, c, r, touch = TOL) {
  const f = sub(p0, c)
  const a = dot(d, d)
  const b = 2 * dot(f, d)
  const cc = dot(f, f) - r * r
  const disc = b * b - 4 * a * cc
  if (disc < 0) {
    const foot = add(p0, mul(d, -b / (2 * a)))
    return Math.abs(dist(foot, c) - r) <= touch ? [foot] : []
  }
  const sq = Math.sqrt(disc)
  return [add(p0, mul(d, (-b - sq) / (2 * a))), add(p0, mul(d, (-b + sq) / (2 * a)))]
}

function circleCircle(c0, r0, c1, r1, touch = TOL) {
  const d = dist(c0, c1)
  if (d < 1e-12) return Math.abs(r0 - r1) <= touch ? null : []
  if (d > r0 + r1 + touch || d < Math.abs(r0 - r1) - touch) return []
  const a = (r0 * r0 - r1 * r1 + d * d) / (2 * d)
  const h2 = r0 * r0 - a * a
  const h = h2 > 0 ? Math.sqrt(h2) : 0
  const e = unit(sub(c1, c0))
  const m = add(c0, mul(e, a))
  if (h < 1e-9) return [m]
  const n = leftNormal(e)
  return [add(m, mul(n, h)), sub(m, mul(n, h))]
}

const lineArc = (line, arc) => infiniteLineCircle(line.p0, sub(line.p1, line.p0), arc.c, arc.r).filter((p) => line.contains(p) && arc.contains(p))

function arcArc(a, b) {
  const pts = circleCircle(a.c, a.r, b.c, b.r)
  if (pts === null) return [a.p0, a.p1].filter((p) => b.contains(p)).concat([b.p0, b.p1].filter((p) => a.contains(p)))
  return pts.filter((p) => a.contains(p) && b.contains(p))
}

export function intersections(a, b) {
  if (a.kind === 'line' && b.kind === 'line') return lineLine(a, b)
  if (a.kind === 'line') return lineArc(a, b)
  if (b.kind === 'line') return lineArc(b, a)
  return arcArc(a, b)
}

const boxesApart = (a, b) => a[2] < b[0] - TOL || b[2] < a[0] - TOL || a[3] < b[1] - TOL || b[3] < a[1] - TOL
const segBox = (seg) => bbox([seg])

function checkSimple(loop, where) {
  const n = loop.length
  const boxes = loop.map(segBox)
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (boxesApart(boxes[i], boxes[j])) continue
      const shared = []
      if (j === i + 1) shared.push(loop[i].p1)
      if (i === 0 && j === n - 1) shared.push(loop[0].p0)
      for (const p of intersections(loop[i], loop[j])) {
        if (!shared.some((s) => samePoint(p, s))) {
          throw new OutlineError('self_intersecting', `${where} crosses itself between segments ${i + 1} and ${j + 1} near (${p[0].toFixed(1)}, ${p[1].toFixed(1)}).`,
            { segments: [i, j], point: [rnd(p[0]), rnd(p[1])] })
        }
      }
    }
  }
}

const angleBetween = (a, b) => Math.atan2(cross(a, b), dot(a, b))

export function winding(loop, p) {
  let total = 0
  for (const seg of loop) {
    let change = angleBetween(sub(seg.p0, p), sub(seg.p1, p))
    if (seg.kind === 'arc' && dist(p, seg.c) < seg.r) {
      const chord = sub(seg.p1, seg.p0)
      if (cross(chord, sub(p, seg.p0)) * cross(chord, sub(seg.midpoint(), seg.p0)) > 0) change += TWO_PI * seg.orientation
    }
    total += change
  }
  return Math.round(total / TWO_PI)
}

export const inside = (loop, p) => winding(loop, p) !== 0

function loopsCross(a, b) {
  const boxesB = b.map(segBox)
  for (const sa of a) {
    const boxA = segBox(sa)
    for (let j = 0; j < b.length; j++) {
      if (boxesApart(boxA, boxesB[j])) continue
      const pts = intersections(sa, b[j])
      if (pts.length) return pts[0]
    }
  }
  return null
}

const samplePoint = (loop) => loop[0].pointAt(loop[0].length / 2)
const at = (p) => `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`

function checkHoles(contour, holes) {
  holes.forEach((hole, k) => {
    const hit = loopsCross(contour, hole)
    if (hit) throw new OutlineError('hole_crosses_outline', `Hole ${k + 1} touches or crosses the outline near ${at(hit)}.`, { hole: k })
    if (!inside(contour, samplePoint(hole))) throw new OutlineError('hole_outside', `Hole ${k + 1} is outside the outline.`, { hole: k })
  })
  for (let k = 0; k < holes.length; k++) {
    for (let m = k + 1; m < holes.length; m++) {
      const hit = loopsCross(holes[k], holes[m])
      if (hit) throw new OutlineError('holes_overlap', `Holes ${k + 1} and ${m + 1} touch or overlap near ${at(hit)}.`, { holes: [k, m] })
      if (inside(holes[k], samplePoint(holes[m])) || inside(holes[m], samplePoint(holes[k]))) {
        throw new OutlineError('holes_overlap', `Hole ${k + 1} and hole ${m + 1} are one inside the other.`, { holes: [k, m] })
      }
    }
  }
}

function roundedSegment(seg) {
  const p0 = [rnd(seg.p0[0]), rnd(seg.p0[1])]
  const p1 = [rnd(seg.p1[0]), rnd(seg.p1[1])]
  return seg.kind === 'line' ? new Line(p0, p1) : new Arc(p0, p1, [rnd(seg.c[0]), rnd(seg.c[1])], seg.clockwise)
}

function roundedLoop(loop) {
  const out = loop.map(roundedSegment)
  for (let i = 0; i < out.length; i++) {
    const prev = out[(i - 1 + out.length) % out.length]
    if (out[i].p0[0] !== prev.p1[0] || out[i].p0[1] !== prev.p1[1]) out[i] = out[i].withEnds(prev.p1, out[i].p1)
  }
  return out
}

export const loopToJSON = (loop) => loop.map((seg) => seg.toJSON())

export function validateLoops(contour, holes) {
  checkSegments(contour, 'Outline')
  checkSimple(contour, 'Outline')
  if (Math.abs(signedArea(contour)) < TOL) throw new OutlineError('zero_area', 'The outline has no area.')
  holes.forEach((hole, k) => {
    checkSegments(hole, `Hole ${k + 1}`)
    checkSimple(hole, `Hole ${k + 1}`)
    if (Math.abs(signedArea(hole)) < TOL) throw new OutlineError('zero_area', `Hole ${k + 1} has no area.`, { hole: k })
  })
  checkHoles(contour, holes)
}

export function parseOutline(outline) {
  if (!outline || typeof outline !== 'object') throw new OutlineError('bad_outline', 'The outline must be an object with contour and holes.')
  const holesRaw = outline.holes || []
  if (!Array.isArray(holesRaw)) throw new OutlineError('bad_outline', 'holes must be a list of closed contours.')
  const contour = parseLoop(outline.contour, 'Outline')
  const holes = holesRaw.map((h, k) => parseLoop(h, `Hole ${k + 1}`))
  if (contour.length + holes.reduce((s, h) => s + h.length, 0) > MAX_SEGMENTS_TOTAL) {
    throw new OutlineError('too_many_segments', `At most ${MAX_SEGMENTS_TOTAL} segments in one part.`)
  }
  return { contour, holes }
}

export function normalizeLoops(contour, holes) {
  checkSegments(contour, 'Outline')
  holes.forEach((hole, k) => checkSegments(hole, `Hole ${k + 1}`))
  const c = oriented(contour, true)
  const hs = holes.map((h) => oriented(h, false))
  const [x0, y0] = bbox(c)
  const shift = [rnd(-x0), rnd(-y0)]
  const outContour = roundedLoop(c.map((s) => s.translated(shift)))
  const outHoles = hs.map((h) => roundedLoop(h.map((s) => s.translated(shift))))
  validateLoops(outContour, outHoles)
  return { contour: outContour, holes: outHoles, shift }
}

export function normalizeOutline(outline) {
  const { contour, holes } = parseOutline(outline)
  const n = normalizeLoops(contour, holes)
  return { outline: { version: OUTLINE_VERSION, contour: loopToJSON(n.contour), holes: n.holes.map(loopToJSON) }, shift: n.shift }
}

const r2 = (v) => Math.round(v * 100) / 100

export function measure(outline) {
  const { contour, holes } = parseOutline(outline)
  const [x0, y0, x1, y1] = bbox(contour)
  const outer = Math.abs(signedArea(contour))
  const cut = holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0)
  return {
    area_mm2: r2(outer - cut),
    outer_area_mm2: r2(outer),
    holes_area_mm2: r2(cut),
    perimeter_mm: r2(perimeter(contour)),
    holes_perimeter_mm: r2(holes.reduce((s, h) => s + perimeter(h), 0)),
    bbox: { min_x: rnd(x0), min_y: rnd(y0), max_x: rnd(x1), max_y: rnd(y1), width: rnd(x1 - x0), height: rnd(y1 - y0) },
    hole_count: holes.length,
    edges: contour.map((seg, i) => ({ id: `c${i}`, type: seg.kind, length_mm: r2(seg.length) })),
    hole_edges: holes.map((h, k) => h.map((seg, i) => ({ id: `h${k}s${i}`, type: seg.kind, length_mm: r2(seg.length) }))),
  }
}

function number(spec, key, where, { minimum = null, fallback, positive = false } = {}) {
  const v = spec[key] ?? fallback
  if (!isNum(v)) throw new OutlineError('bad_value', `${where}: ${key} must be a number.`)
  if (positive && v <= 0) throw new OutlineError('bad_value', `${where}: ${key} must be greater than 0.`)
  if (minimum !== null && v < minimum) throw new OutlineError('bad_value', `${where}: ${key} must be at least ${minimum}.`)
  return v
}

function meet(a, b) {
  if (!a || !b) return []
  if (a instanceof Line && b instanceof Line) {
    const d1 = sub(a.p1, a.p0)
    const d2 = sub(b.p1, b.p0)
    const den = cross(d1, d2)
    if (Math.abs(den) < PARALLEL * dist(a.p0, a.p1) * dist(b.p0, b.p1)) return []
    return [add(a.p0, mul(d1, cross(sub(b.p0, a.p0), d2) / den))]
  }
  if (a instanceof Line) return infiniteLineCircle(a.p0, sub(a.p1, a.p0), b.c, b.r)
  if (b instanceof Line) return infiniteLineCircle(b.p0, sub(b.p1, b.p0), a.c, a.r)
  return circleCircle(a.c, a.r, b.c, b.r) || []
}

const turn = (incoming, outgoing) => cross(incoming.tangentAtEnd(), outgoing.tangentAtStart())

function roundCorner(incoming, outgoing, r, where) {
  const t = turn(incoming, outgoing)
  if (Math.abs(t) < PARALLEL) throw new OutlineError('corner_straight', `${where}: the segments meet in a straight line, there is no corner to round.`)
  const side = t > 0 ? 1 : -1
  const vertex = incoming.p1
  const candidates = meet(incoming.offset(side * r), outgoing.offset(side * r)).sort((p, q) => dist(p, vertex) - dist(q, vertex))
  for (const c of candidates) {
    const ta = incoming.foot(c)
    const tb = outgoing.foot(c)
    if (incoming.contains(ta) && outgoing.contains(tb)) return [ta, new Arc(ta, tb, c, side < 0), tb]
  }
  throw new OutlineError('corner_too_large', `${where}: radius ${r} does not fit between the neighbouring segments.`)
}

function chamferCorner(incoming, outgoing, s, where) {
  if (Math.abs(turn(incoming, outgoing)) < PARALLEL) throw new OutlineError('corner_straight', `${where}: the segments meet in a straight line, there is no corner to chamfer.`)
  if (s >= incoming.length - TOL || s >= outgoing.length - TOL) throw new OutlineError('corner_too_large', `${where}: chamfer ${s} is longer than a neighbouring segment.`)
  const ta = incoming.pointAt(incoming.length - s)
  const tb = outgoing.pointAt(s)
  return [ta, new Line(ta, tb), tb]
}

export function parseTreatments(raw, count) {
  if (raw == null || raw === '') return new Map()
  if (!Array.isArray(raw)) throw new OutlineError('bad_corner', 'corner_treatments must be a list.')
  const out = new Map()
  for (const spec of raw) {
    if (!spec || typeof spec !== 'object') throw new OutlineError('bad_corner', 'Each corner treatment must be an object.')
    const { vertex } = spec
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= count) throw new OutlineError('bad_corner', `Corner treatment vertex must be a whole number from 0 to ${count - 1}.`)
    if (out.has(vertex)) throw new OutlineError('bad_corner', `Corner ${vertex + 1} has more than one treatment.`, { vertex })
    if (!CORNER_TYPES.includes(spec.type)) throw new OutlineError('bad_corner', `Corner ${vertex + 1}: type must be "round" or "chamfer".`, { vertex })
    out.set(vertex, [spec.type, number(spec, 'size', `Corner ${vertex + 1}`, { positive: true })])
  }
  return out
}

export function applyCorners(loop, treatments) {
  const n = loop.length
  if (!treatments.size) return loop
  const corners = new Map()
  for (const [vertex, [kind, size]] of treatments) {
    const incoming = loop[(vertex - 1 + n) % n]
    const outgoing = loop[vertex]
    corners.set(vertex, (kind === 'round' ? roundCorner : chamferCorner)(incoming, outgoing, size, `Corner ${vertex + 1}`))
  }
  const out = []
  loop.forEach((seg, i) => {
    const next = (i + 1) % n
    const start = corners.has(i) ? corners.get(i)[2] : seg.p0
    const end = corners.has(next) ? corners.get(next)[0] : seg.p1
    const s0 = seg.paramOf(start)
    const s1 = seg.paramOf(end)
    if (s1 < s0 - TOL) throw new OutlineError('corner_too_large', `The corners at both ends of segment ${i + 1} overlap. Use smaller sizes.`, { segment: i })
    if (corners.has(i)) out.push(corners.get(i)[1])
    if (s1 - s0 > TOL) out.push(seg.withEnds(start, end))
  })
  return out
}

function rotate(p, angle) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]
}

function place(loop, center, angle) {
  const tr = (p) => add(rotate(p, angle), center)
  return loop.map((seg) => (seg.kind === 'line' ? new Line(tr(seg.p0), tr(seg.p1)) : new Arc(tr(seg.p0), tr(seg.p1), tr(seg.c), seg.clockwise)))
}

function circleLoop(r) {
  const a = [r, 0]
  const b = [-r, 0]
  return [new Arc(a, b, [0, 0], false), new Arc(b, a, [0, 0], false)]
}

function slotLoop(length, width, where) {
  const r = width / 2
  const a = length / 2 - r
  if (a < -TOL) throw new OutlineError('bad_value', `${where}: the slot length must be at least its width.`)
  if (a <= TOL) return circleLoop(r)
  const p = [[-a, -r], [a, -r], [a, r], [-a, r]]
  return [new Line(p[0], p[1]), new Arc(p[1], p[2], [a, 0], false), new Line(p[2], p[3]), new Arc(p[3], p[0], [-a, 0], false)]
}

function rectLoop(width, height, radius, where) {
  const w = width / 2
  const h = height / 2
  const p = [[-w, -h], [w, -h], [w, h], [-w, h]]
  const loop = p.map((_, i) => new Line(p[(i + 3) % 4], p[i]))
  if (radius <= 0) return loop
  if (radius > Math.min(width, height) / 2 + TOL) throw new OutlineError('corner_too_large', `${where}: corner radius ${radius} is more than half the width or height.`)
  const r = Math.min(radius, Math.min(width, height) / 2)
  return applyCorners(loop, new Map([0, 1, 2, 3].map((i) => [i, ['round', r]])))
}

export function holeLoop(spec, k) {
  const where = `Hole ${k + 1}`
  if (!spec || typeof spec !== 'object' || !HOLE_TYPES.includes(spec.type)) {
    throw new OutlineError('bad_hole', `${where}: type must be one of ${HOLE_TYPES.join(', ')}.`, { hole: k })
  }
  if (spec.type === 'free') return parseLoop(spec.contour, where)
  const center = [number(spec, 'cx', where), number(spec, 'cy', where)]
  const angle = number(spec, 'angle', where, { fallback: 0 }) * Math.PI / 180
  let loop
  if (spec.type === 'circle') loop = circleLoop(number(spec, 'diameter', where, { positive: true }) / 2)
  else if (spec.type === 'slot') loop = slotLoop(number(spec, 'length', where, { positive: true }), number(spec, 'width', where, { positive: true }), where)
  else loop = rectLoop(number(spec, 'width', where, { positive: true }), number(spec, 'height', where, { positive: true }), number(spec, 'corner_radius', where, { minimum: 0, fallback: 0 }), where)
  return place(loop, center, angle)
}

const shiftPoint = (p, shift) => [rnd(p[0] + shift[0]), rnd(p[1] + shift[1])]

function shiftSegments(raw, shift) {
  return raw.map((seg) => {
    const moved = { ...seg, to: shiftPoint(seg.to, shift) }
    if (seg.center != null) moved.center = shiftPoint(seg.center, shift)
    return moved
  })
}

export function shiftedSource(source, shift) {
  const holes = (source.holes || []).map((spec) => {
    if (spec.type === 'free') return { ...spec, contour: shiftSegments(spec.contour, shift) }
    const [cx, cy] = shiftPoint([spec.cx, spec.cy], shift)
    return { ...spec, cx, cy }
  })
  return { ...source, version: OUTLINE_VERSION, contour: shiftSegments(source.contour, shift), holes, corner_treatments: [...(source.corner_treatments || [])] }
}

function checkNominal(source) {
  const { nominal } = source
  if (nominal == null) return
  if (typeof nominal !== 'object') throw new OutlineError('bad_value', 'nominal must be an object with width and height.')
  number(nominal, 'width', 'Typed size', { positive: true })
  number(nominal, 'height', 'Typed size', { positive: true })
}

export function resolveSourceLoops(source) {
  if (!source || typeof source !== 'object') throw new OutlineError('bad_outline', 'outline_source must be an object.')
  checkNominal(source)
  const holesRaw = source.holes || []
  if (!Array.isArray(holesRaw)) throw new OutlineError('bad_outline', 'outline_source holes must be a list.')
  const base = parseLoop(source.contour, 'Outline')
  const contour = applyCorners(base, parseTreatments(source.corner_treatments, base.length))
  const holes = holesRaw.map((spec, k) => holeLoop(spec, k))
  return { base, contour, holes }
}

export function resolveSource(source) {
  const { contour, holes } = resolveSourceLoops(source)
  const n = normalizeLoops(contour, holes)
  const outline = { version: OUTLINE_VERSION, contour: loopToJSON(n.contour), holes: n.holes.map(loopToJSON) }
  return { outline, source: shiftedSource(source, n.shift), shift: n.shift }
}

export function sourceFromOutline(outline) {
  return { version: OUTLINE_VERSION, contour: outline.contour, holes: outline.holes.map((h) => ({ type: 'free', contour: h })), corner_treatments: [] }
}

export function tessellateLoop(loop, { chordTol = 0.2, maxAngle = Math.PI / 36 } = {}) {
  const pts = []
  for (const seg of loop) {
    pts.push(seg.p0)
    if (seg.kind !== 'arc') continue
    const byChord = seg.r > chordTol ? 2 * Math.acos(1 - chordTol / seg.r) : maxAngle
    const steps = Math.max(2, Math.ceil(Math.abs(seg.sweep) / Math.min(maxAngle, byChord)))
    for (let k = 1; k < steps; k++) pts.push(seg.pointAt(seg.length * k / steps))
  }
  return pts
}
