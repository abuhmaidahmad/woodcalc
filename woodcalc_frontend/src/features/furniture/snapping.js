import * as THREE from 'three'
import { intersections, parseLoop, parseOutline } from './outline'
import { eulerFromDegrees } from './outlineShape'
import { getLoop, holeCenter, loopVertices } from './editorOps'

export const SNAP_KINDS = ['vertex', 'center', 'midpoint', 'intersection', 'part', 'grid']
const PRIORITY = Object.fromEntries(SNAP_KINDS.map((k, i) => [k, i]))
const PARALLEL_TOL = 0.01

const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6

function safeLoop(raw, where) {
  try {
    return parseLoop(raw, where)
  } catch {
    return null
  }
}

function loopsOf(source) {
  const out = []
  const contour = safeLoop(source.contour, 'Outline')
  if (contour) out.push({ target: { kind: 'contour' }, loop: contour })
  ;(source.holes || []).forEach((h, k) => {
    if (h.type !== 'free') return
    const loop = safeLoop(h.contour, `Hole ${k + 1}`)
    if (loop) out.push({ target: { kind: 'hole', index: k }, loop })
  })
  return out
}

function excluded(exclude, target, v, n) {
  if (!exclude?.target || exclude.target.kind !== target.kind || exclude.target.index !== target.index) return { vertex: false, segments: [] }
  if (exclude.vertex == null) return { vertex: false, segments: [exclude.segment] }
  return { vertex: v === exclude.vertex, segments: [(exclude.vertex - 1 + n) % n, exclude.vertex] }
}

export function snapTargets(source, { exclude = null, partEdges = [] } = {}) {
  const targets = []
  const loops = loopsOf(source)
  const segments = []
  loops.forEach(({ target, loop }) => {
    const n = loop.length
    const skip = excluded(exclude, target, null, n)
    loopVertices(getLoop(source, target)).forEach((p, v) => {
      if (!excluded(exclude, target, v, n).vertex) targets.push({ point: p, kind: 'vertex' })
    })
    loop.forEach((seg, i) => {
      if (skip.segments.includes(i)) return
      segments.push(seg)
      targets.push({ point: seg.pointAt(seg.length / 2), kind: 'midpoint' })
      if (seg.kind === 'arc') targets.push({ point: seg.c, kind: 'center' })
    })
  })
  ;(source.holes || []).forEach((h, k) => {
    if (exclude?.hole === k) return
    try {
      targets.push({ point: holeCenter(h), kind: 'center' })
    } catch {
      return
    }
  })
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      intersections(segments[i], segments[j]).forEach((p) => {
        if (!targets.some((t) => t.kind === 'vertex' && same(t.point, p))) targets.push({ point: p, kind: 'intersection' })
      })
    }
  }
  partEdges.forEach((p) => targets.push({ point: p, kind: 'part' }))
  return targets
}

export function snapPoint(p, targets, { radius, grid = 0, enabled = true } = {}) {
  if (!enabled) return { point: p, kind: null }
  let best = null
  for (const t of targets) {
    const d = Math.hypot(t.point[0] - p[0], t.point[1] - p[1])
    if (d > radius) continue
    if (!best || PRIORITY[t.kind] < PRIORITY[best.kind] || (PRIORITY[t.kind] === PRIORITY[best.kind] && d < best.d)) best = { ...t, d }
  }
  if (best) return { point: best.point, kind: best.kind }
  if (grid > 0) {
    const g = [Math.round(p[0] / grid) * grid, Math.round(p[1] / grid) * grid]
    if (Math.hypot(g[0] - p[0], g[1] - p[1]) <= radius) return { point: g, kind: 'grid' }
  }
  return { point: p, kind: null }
}

function rotationMatrix(part) {
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...eulerFromDegrees(part.rotation)))
}

function sameFrame(a, b) {
  const ra = eulerFromDegrees(a.rotation)
  const rb = eulerFromDegrees(b.rotation)
  if (ra.some((v, i) => Math.abs(v - rb[i]) > PARALLEL_TOL)) return false
  const ma = a.mirror || {}
  const mb = b.mirror || {}
  return ['x', 'y', 'z'].every((k) => !!ma[k] === !!mb[k])
}

export function parallelPartEdges(part, others) {
  const inverse = rotationMatrix(part).invert()
  const p0 = part.position || {}
  const mirror = part.mirror || {}
  const points = []
  others.forEach((other) => {
    if (other.id === part.id || !sameFrame(part, other) || !other.outline?.contour) return
    const p1 = other.position || {}
    const d = new THREE.Vector3((p1.x || 0) - (p0.x || 0), (p1.y || 0) - (p0.y || 0), (p1.z || 0) - (p0.z || 0)).applyMatrix4(inverse)
    const sx = mirror.x ? -1 : 1
    const sy = mirror.y ? -1 : 1
    const offset = [d.x * sx, d.y * sy]
    let parsed
    try {
      parsed = parseOutline(other.outline)
    } catch {
      return
    }
    ;[parsed.contour, ...parsed.holes].forEach((loop) => {
      loop.forEach((seg) => {
        points.push([seg.p0[0] + offset[0], seg.p0[1] + offset[1]])
        points.push(seg.pointAt(seg.length / 2).map((v, i) => v + offset[i]))
      })
    })
  })
  return points
}
