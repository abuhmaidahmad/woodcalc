import { Arc, OutlineError } from '../furniture/outline'
import { cleanOverride, r2 } from './panelOverrides'

const CENTRE_BAND = 0.5
const SAME = 1e-6

export function anchor(v, from, to) {
  if (Math.abs(v - from / 2) <= CENTRE_BAND) return r2((v * to) / from)
  return v <= from / 2 ? v : r2(v + (to - from))
}

function shiftOf(p, from, to) {
  return [anchor(p[0], from.width, to.width) - p[0], anchor(p[1], from.height, to.height) - p[1]]
}

const moved = (p, d) => [r2(p[0] + d[0]), r2(p[1] + d[1])]
const sameShift = (a, b) => Math.abs(a[0] - b[0]) < SAME && Math.abs(a[1] - b[1]) < SAME

function sagitta(p0, p1, c, clockwise) {
  const arc = new Arc(p0, p1, c, clockwise)
  const half = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2
  const d = Math.sqrt(Math.max(0, arc.r * arc.r - half * half))
  return Math.abs(arc.sweep) > Math.PI ? arc.r + d : arc.r - d
}

function centreOf(seg, p0, p1) {
  if (seg.center) return seg.center
  const half = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2
  const r = Math.max(seg.radius, half)
  const h = Math.sqrt(Math.max(0, r * r - half * half))
  const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2]
  const ux = (p1[0] - p0[0]) / (2 * half)
  const uy = (p1[1] - p0[1]) / (2 * half)
  const k = seg.clockwise === !!seg.large ? 1 : -1
  return [mid[0] - uy * k * h, mid[1] + ux * k * h]
}

const EDGE_TOL = 0.05

function axisShift(lo, hi, centre, from, to) {
  const near = Math.abs(lo) <= EDGE_TOL
  const far = Math.abs(hi - from) <= EDGE_TOL
  if (near && far) return null
  if (far) return to - from
  if (near) return 0
  return anchor(centre, from, to) - centre
}

function arcShift(p0, p1, c, clockwise, from, to) {
  const pts = new Arc(p0, p1, c, clockwise).bboxPoints()
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const sx = axisShift(Math.min(...xs), Math.max(...xs), c[0], from.width, to.width)
  const sy = axisShift(Math.min(...ys), Math.max(...ys), c[1], from.height, to.height)
  return sx === null || sy === null ? null : [sx, sy]
}

function refitChain(start, segments, from, to, closed) {
  const ends = [start, ...segments.map((s) => s.to)]
  const shifts = ends.map((p) => shiftOf(p, from, to))
  const centres = segments.map((seg, i) => (seg.type === 'arc' ? centreOf(seg, ends[i], ends[i + 1]) : null))
  const rigid = segments.map((seg, i) => (seg.type === 'arc' ? arcShift(ends[i], ends[i + 1], centres[i], !!seg.clockwise, from, to) : null))
  rigid.forEach((d, i) => {
    if (!d) return
    shifts[i] = d
    shifts[i + 1] = d
    if (closed && i === segments.length - 1) shifts[0] = d
    if (closed && i === 0) shifts[segments.length] = d
  })
  if (closed) shifts[0] = shifts[segments.length]
  const out = segments.map((seg, i) => {
    const p0 = ends[i]
    const p1 = ends[i + 1]
    const q0 = moved(p0, shifts[i])
    const q1 = moved(p1, shifts[i + 1])
    if (seg.type !== 'arc') return { ...seg, to: q1 }
    const c = centres[i]
    if (sameShift(shifts[i], shifts[i + 1])) return { type: 'arc', to: q1, center: moved(c, shifts[i]), clockwise: !!seg.clockwise }
    const s = sagitta(p0, p1, c, !!seg.clockwise)
    const chord = Math.hypot(q1[0] - q0[0], q1[1] - q0[1])
    const radius = r2((chord * chord / 4 + s * s) / (2 * s))
    return { type: 'arc', to: q1, radius, large: s > radius, clockwise: !!seg.clockwise }
  })
  return { start: moved(start, shifts[0]), segments: out }
}

function refitLoop(contour, from, to) {
  const last = contour[contour.length - 1].to
  return refitChain(last, contour, from, to, true).segments
}

function refitHole(spec, from, to) {
  if (spec.type === 'free') return { ...spec, contour: refitLoop(spec.contour, from, to) }
  const [cx, cy] = moved([spec.cx, spec.cy], shiftOf([spec.cx, spec.cy], from, to))
  return { ...spec, cx, cy }
}

function refitFeature(f, from, to) {
  if (!f.path) return { ...f }
  const { start, segments } = refitChain(f.path.from, f.path.segments, from, to, false)
  return { ...f, path: { from: start, segments } }
}

export function refitRaw(override, size) {
  const from = override.size
  const src = override.source
  const { stale: _stale, ...rest } = override
  return {
    ...rest,
    size: { width: r2(size.width), height: r2(size.height) },
    source: {
      ...src,
      contour: refitLoop(src.contour, from, size),
      holes: (src.holes || []).map((h) => refitHole(h, from, size)),
    },
    features: (override.features || []).map((f) => refitFeature(f, from, size)),
  }
}

const sameSize = (a, b) => Math.abs(a.width - b.width) < 0.01 && Math.abs(a.height - b.height) < 0.01

export function refitOverride(override, size, role) {
  if (sameSize(override.size, size)) {
    if (!override.stale) return { override, applied: override, issue: null }
    const { stale: _stale, ...rest } = override
    return { override: rest, applied: rest, issue: null }
  }
  try {
    const next = cleanOverride(refitRaw(override, size), role)
    return { override: next, applied: next, issue: null }
  } catch (e) {
    if (!(e instanceof OutlineError)) throw e
    const staleSize = { width: r2(size.width), height: r2(size.height) }
    const kept = override.stale && sameSize(override.stale, staleSize) ? override : { ...override, stale: staleSize }
    return { override: kept, applied: null, issue: { role, code: 'no_fit', message: e.message, size: kept.stale, drawn: override.size } }
  }
}

export function refitUnitOverrides(overrides, panels) {
  const byRole = new Map(panels.map((p) => [p.role, p]))
  const next = {}
  const applied = {}
  const issues = []
  let changed = false
  Object.entries(overrides || {}).forEach(([role, ov]) => {
    const panel = byRole.get(role)
    if (!panel) {
      next[role] = ov
      issues.push({ role, code: 'missing', message: `Panel ${role} is no longer part of this unit. Its edit is kept; reset it or change the unit back.`, drawn: ov.size })
      return
    }
    const r = refitOverride(ov, panel.size, role)
    next[role] = r.override
    if (r.override !== ov) changed = true
    if (r.applied) applied[role] = r.applied
    if (r.issue) issues.push(r.issue)
  })
  return { overrides: next, applied, issues, changed }
}
