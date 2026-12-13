import * as THREE from 'three'
import { grainUV } from './outlineShape'

export const BEND_STEP = Math.PI / 90
export const MIN_COLUMNS = 8
export const DARK_GAP = '#1c1917'

export function bendPoint(x, y, z, width, thickness, bend) {
  const R = Number(bend.radius)
  const half = width / (2 * R)
  const phi = (x - width / 2) / R
  if (bend.side === 'concave') {
    const r = R + (thickness - z)
    return [R * Math.sin(half) + r * Math.sin(phi), y, R * Math.cos(half) - r * Math.cos(phi)]
  }
  const r = R - (thickness - z)
  return [R * Math.sin(half) + r * Math.sin(phi), y, r * Math.cos(phi) - R * Math.cos(half)]
}

export function bendGeometry(geometry, width, thickness, bend) {
  const pos = geometry.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = bendPoint(pos.getX(i), pos.getY(i), pos.getZ(i), width, thickness, bend)
    pos.setXYZ(i, x, y, z)
  }
  pos.needsUpdate = true
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

export function bendColumns(width, bend) {
  const angle = width / Number(bend.radius)
  return Math.max(MIN_COLUMNS, Math.ceil(angle / BEND_STEP))
}

export function gridBoxGeometry(width, height, thickness, columns, { grain = 'height', physW, physH } = {}) {
  const uv = grainUV(grain, physW, physH)
  const pos = []
  const uvs = []
  const index = []
  const quad = (a, b, c, d) => {
    const base = pos.length / 3
    ;[a, b, c, d].forEach((p) => {
      pos.push(...p)
      uvs.push(...uv(p[0], p[1]))
    })
    index.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const xs = Array.from({ length: columns + 1 }, (_, k) => (width * k) / columns)
  for (let k = 0; k < columns; k++) {
    const x0 = xs[k]
    const x1 = xs[k + 1]
    quad([x0, 0, thickness], [x1, 0, thickness], [x1, height, thickness], [x0, height, thickness])
    quad([x1, 0, 0], [x0, 0, 0], [x0, height, 0], [x1, height, 0])
    quad([x0, height, thickness], [x1, height, thickness], [x1, height, 0], [x0, height, 0])
    quad([x0, 0, 0], [x1, 0, 0], [x1, 0, thickness], [x0, 0, thickness])
  }
  quad([0, 0, 0], [0, 0, thickness], [0, height, thickness], [0, height, 0])
  quad([width, 0, thickness], [width, 0, 0], [width, height, 0], [width, height, thickness])
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  return geometry
}

export function bentBoxGeometry(width, height, thickness, bend, look = {}) {
  const geometry = gridBoxGeometry(width, height, thickness, bendColumns(width, bend), look)
  return bendGeometry(geometry, width, thickness, bend)
}

export function extraGeometry(extra) {
  const { x: w, y: h, z: t } = extra.size
  if (extra.bend?.radius) return bentBoxGeometry(w, h, t, extra.bend)
  return gridBoxGeometry(w, h, t, 1)
}

export const isBent = (part) => Boolean(part?.bend && Number(part.bend.radius) > 0)
