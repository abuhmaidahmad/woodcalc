import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg'
import { grainUV } from './outlineShape'

export const QUALITIES = ['low', 'high']
export const HIGH_QUALITY_LIMIT = 600
const ABOVE = 1
const OVERLAY_LIFT = 0.25
const ARC_STEP = Math.PI / 36
const ROUND_STEPS = 10
const MAX_MITER = 4

export function centreline(segs) {
  const pts = [segs[0].p0]
  segs.forEach((s) => {
    if (s.kind === 'arc') {
      const n = Math.max(2, Math.ceil(Math.abs(s.length / s.r) / ARC_STEP))
      for (let k = 1; k <= n; k++) pts.push(s.pointAt((s.length * k) / n))
    } else {
      pts.push(s.p1)
    }
  })
  return pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-6)
}

export function grooveSection(feature, width) {
  const { depth } = feature
  if (feature.profile === 'v') {
    const t = Math.tan((feature.angle * Math.PI) / 360)
    const top = width / 2 + ABOVE * t
    return [[-top, ABOVE], [0, -depth], [top, ABOVE]]
  }
  if (feature.profile === 'round') {
    const r = feature.width / 2
    const cz = -depth + r
    const top = Math.max(ABOVE, cz + ABOVE)
    const pts = [[-r, top]]
    for (let k = 0; k <= ROUND_STEPS; k++) {
      const a = Math.PI + (Math.PI * k) / ROUND_STEPS
      pts.push([r * Math.cos(a), cz + r * Math.sin(a)])
    }
    pts.push([r, top])
    return pts
  }
  const h = width / 2
  return [[-h, ABOVE], [-h, -depth], [h, -depth], [h, ABOVE]]
}

function frames(points, extend) {
  const pts = points.map((p) => [...p])
  const n = pts.length
  const dir = (a, b) => {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const l = Math.hypot(dx, dy) || 1
    return [dx / l, dy / l]
  }
  if (extend > 0) {
    const d0 = dir(pts[1], pts[0])
    pts[0] = [pts[0][0] + d0[0] * extend, pts[0][1] + d0[1] * extend]
    const d1 = dir(pts[n - 2], pts[n - 1])
    pts[n - 1] = [pts[n - 1][0] + d1[0] * extend, pts[n - 1][1] + d1[1] * extend]
  }
  return pts.map((p, i) => {
    const a = dir(pts[Math.max(0, i - 1)], pts[Math.max(1, i)])
    const b = dir(pts[Math.min(n - 2, i)], pts[Math.min(n - 1, i + 1)])
    let t = [a[0] + b[0], a[1] + b[1]]
    const l = Math.hypot(t[0], t[1])
    t = l < 1e-9 ? b : [t[0] / l, t[1] / l]
    const cos = Math.max(1 / MAX_MITER, t[0] * b[0] + t[1] * b[1])
    return { p, n: [-t[1] / cos, t[0] / cos] }
  })
}

function signedVolume(pos, index) {
  let v = 0
  for (let k = 0; k < index.length; k += 3) {
    const [a, b, c] = [index[k], index[k + 1], index[k + 2]].map((i) => pos.slice(i * 3, i * 3 + 3))
    v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
  }
  return v / 6
}

export function sweep(points, section, { surface, front, extend = 0, uv }) {
  const ring = frames(points, extend)
  const m = section.length
  const pos = []
  ring.forEach(({ p, n }) => section.forEach(([u, z]) => {
    pos.push(p[0] + n[0] * u, p[1] + n[1] * u, surface + (front ? z : -z))
  }))
  const index = []
  for (let i = 0; i + 1 < ring.length; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * m + j
      const b = i * m + ((j + 1) % m)
      const c = (i + 1) * m + j
      const d = (i + 1) * m + ((j + 1) % m)
      index.push(a, c, b, b, c, d)
    }
  }
  const last = (ring.length - 1) * m
  for (let j = 1; j + 1 < m; j++) {
    index.push(0, j, j + 1)
    index.push(last, last + j + 1, last + j)
  }
  if (signedVolume(pos, index) < 0) {
    for (let k = 0; k < index.length; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2], index[k + 1]]
  }
  const indexed = new THREE.BufferGeometry()
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  indexed.setIndex(index)
  const geometry = indexed.toNonIndexed()
  indexed.dispose()
  const p = geometry.attributes.position
  const uvs = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const [s, t] = uv(p.getX(i), p.getY(i))
    uvs[i * 2] = s
    uvs[i * 2 + 1] = t
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.computeVertexNormals()
  return geometry
}

export function grooveCount(resolved) {
  return (resolved || []).reduce((n, r) => n + r.grooves.reduce((k, g) => k + g.pieces.length, 0), 0)
}

export function grooveBrush(resolved, thickness, { grain = 'height', physW, physH } = {}) {
  const uv = grainUV(grain, physW, physH)
  const parts = []
  ;(resolved || []).forEach((r) => {
    const section = grooveSection(r.feature, r.cutWidth)
    const front = r.feature.face !== 'back'
    r.grooves.forEach((g) => g.pieces.forEach((segs) => {
      parts.push(sweep(centreline(segs), section, { surface: front ? Number(thickness) : 0, front, extend: r.cutWidth / 2 + ABOVE, uv }))
    }))
  })
  if (!parts.length) return null
  const merged = mergeGeometries(parts, false)
  parts.forEach((g) => g.dispose())
  return merged
}

export function grooveOverlay(resolved, thickness) {
  const parts = []
  ;(resolved || []).forEach((r) => {
    const front = r.feature.face !== 'back'
    const h = r.cutWidth / 2
    const section = [[-h, 0], [h, 0], [h, 0.01], [-h, 0.01]]
    r.grooves.forEach((g) => g.pieces.forEach((segs) => {
      parts.push(sweep(centreline(segs), section, {
        surface: front ? Number(thickness) + OVERLAY_LIFT : -OVERLAY_LIFT, front, uv: () => [0, 0],
      }))
    }))
  })
  if (!parts.length) return null
  const merged = mergeGeometries(parts, false)
  parts.forEach((g) => g.dispose())
  return merged
}

export function carveGrooves(base, resolved, thickness, look = {}) {
  if (grooveCount(resolved) > HIGH_QUALITY_LIMIT) return null
  const brushGeometry = grooveBrush(resolved, thickness, look)
  if (!brushGeometry) return null
  const evaluator = new Evaluator()
  evaluator.useGroups = false
  evaluator.attributes = ['position', 'uv', 'normal']
  const solid = base.index ? base.toNonIndexed() : base.clone()
  solid.clearGroups()
  const a = new Brush(solid)
  const b = new Brush(brushGeometry)
  a.updateMatrixWorld()
  b.updateMatrixWorld()
  const out = evaluator.evaluate(a, b, SUBTRACTION)
  solid.dispose()
  brushGeometry.dispose()
  const geometry = out.geometry
  geometry.computeBoundingBox()
  return geometry
}
