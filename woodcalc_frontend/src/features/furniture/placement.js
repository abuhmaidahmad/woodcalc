import * as THREE from 'three'
import { eulerFromDegrees } from './outlineShape'

export const SNAP_DISTANCE_MM = 20
export const ROTATION_SNAP_DEG = 15

export const ORIENTATIONS = {
  upright: { x: 0, y: 0, z: 0 },
  side: { x: 0, y: -90, z: 0 },
  flat: { x: -90, y: 0, z: 0 },
}

const AXES = ['x', 'y', 'z']

export function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100 || 0
}

export function normalizeAngle(deg) {
  let a = ((Number(deg) || 0) % 360 + 360) % 360
  if (a > 180) a -= 360
  return round2(a)
}

export function cleanVector(v = {}) {
  return { x: round2(v.x), y: round2(v.y), z: round2(v.z) }
}

export function cleanRotation(v = {}) {
  return { x: normalizeAngle(v.x), y: normalizeAngle(v.y), z: normalizeAngle(v.z) }
}

function localMatrix(part) {
  const m = part.mirror || {}
  const [rx, ry, rz] = eulerFromDegrees(part.rotation)
  const rotation = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'))
  const scale = new THREE.Matrix4().makeScale(m.x ? -1 : 1, m.y ? -1 : 1, m.z ? -1 : 1)
  return rotation.multiply(scale)
}

export function partSize(part) {
  return { w: Number(part.width) || 0, h: Number(part.height) || 0, t: Number(part.thickness) || 0 }
}

export function partBox(part) {
  const { w, h, t } = partSize(part)
  const p = part.position || {}
  const origin = new THREE.Vector3(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0)
  const matrix = localMatrix(part)
  const min = { x: Infinity, y: Infinity, z: Infinity }
  const max = { x: -Infinity, y: -Infinity, z: -Infinity }
  for (const x of [0, w]) {
    for (const y of [0, h]) {
      for (const z of [0, t]) {
        const v = new THREE.Vector3(x, y, z).applyMatrix4(matrix).add(origin)
        AXES.forEach((k) => {
          min[k] = Math.min(min[k], v[k])
          max[k] = Math.max(max[k], v[k])
        })
      }
    }
  }
  return { min, max }
}

function spanGap(a, b, k) {
  return Math.max(a.min[k] - b.max[k], b.min[k] - a.max[k], 0)
}

function near(a, b, axis, distance) {
  return AXES.filter((k) => k !== axis).every((k) => spanGap(a, b, k) <= distance)
}

export function snapCandidates(box, others, axis, distance = SNAP_DISTANCE_MM) {
  const found = []
  others.forEach((other) => {
    if (!near(box, other.box, axis, distance)) return
    const o = other.box
    const pairs = [
      ['face', box.min[axis], o.max[axis]],
      ['face', box.max[axis], o.min[axis]],
      ['edge', box.min[axis], o.min[axis]],
      ['edge', box.max[axis], o.max[axis]],
    ]
    pairs.forEach(([kind, from, to]) => {
      const delta = to - from
      if (Math.abs(delta) <= distance) found.push({ kind, axis, delta, target: other.id })
    })
  })
  if (axis === 'y' && Math.abs(box.min.y) <= distance) found.push({ kind: 'floor', axis, delta: -box.min.y, target: null })
  return found
}

function better(a, b) {
  const da = Math.abs(a.delta)
  const db = Math.abs(b.delta)
  if (Math.abs(da - db) > 1e-6) return da < db
  return a.kind === 'face' && b.kind !== 'face'
}

export function snapPlacement(part, parts, { distance = SNAP_DISTANCE_MM, axes = AXES } = {}) {
  const box = partBox(part)
  const others = parts.filter((o) => o.id !== part.id).map((o) => ({ id: o.id, box: partBox(o) }))
  const position = { ...cleanVector(part.position) }
  const snaps = []
  axes.forEach((axis) => {
    const best = snapCandidates(box, others, axis, distance).reduce((acc, c) => (!acc || better(c, acc) ? c : acc), null)
    if (best) {
      position[axis] = round2(position[axis] + best.delta)
      snaps.push(best)
    }
  })
  return { position, snaps }
}

export function snapRotation(rotation, step = ROTATION_SNAP_DEG) {
  const r = cleanRotation(rotation)
  if (!step) return r
  return cleanRotation({ x: Math.round(r.x / step) * step, y: Math.round(r.y / step) * step, z: Math.round(r.z / step) * step })
}

export function compensateShift(part, shift) {
  const [sx, sy] = shift || [0, 0]
  if (!sx && !sy) return cleanVector(part.position)
  const d = new THREE.Vector3(-sx, -sy, 0).applyMatrix4(localMatrix(part))
  const p = part.position || {}
  return cleanVector({ x: (Number(p.x) || 0) + d.x, y: (Number(p.y) || 0) + d.y, z: (Number(p.z) || 0) + d.z })
}

export function nextPartPosition(parts, gap = 50) {
  if (!parts.length) return { x: 0, y: 0, z: 0 }
  const maxX = Math.max(...parts.map((p) => partBox(p).max.x))
  return cleanVector({ x: maxX + gap, y: 0, z: 0 })
}

export function placementFromObject(object) {
  const d = 180 / Math.PI
  const e = object.rotation
  return {
    position: cleanVector({ x: object.position.x * 1000, y: object.position.y * 1000, z: object.position.z * 1000 }),
    rotation: cleanRotation({ x: e.x * d, y: e.y * d, z: e.z * d }),
  }
}
