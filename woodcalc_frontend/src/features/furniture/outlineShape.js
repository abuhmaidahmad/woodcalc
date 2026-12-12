import * as THREE from 'three'
import { parseOutline, tessellateLoop } from './outline'

export const MM = 0.001
export const DEFAULT_TEXTURE_MM = 600

function pathFromPoints(path, pts) {
  path.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1])
  path.closePath()
  return path
}

export function outlineToShape(outline, options) {
  const { contour, holes } = parseOutline(outline)
  const shape = pathFromPoints(new THREE.Shape(), tessellateLoop(contour, options))
  holes.forEach((hole) => shape.holes.push(pathFromPoints(new THREE.Path(), tessellateLoop(hole, options))))
  return shape
}

export function grainUV(grain, physW = DEFAULT_TEXTURE_MM, physH = DEFAULT_TEXTURE_MM) {
  const w = Number(physW) || DEFAULT_TEXTURE_MM
  const h = Number(physH) || DEFAULT_TEXTURE_MM
  return grain === 'width' ? (x, y) => [y / w, x / h] : (x, y) => [x / w, y / h]
}

export function uvGenerator(grain, physW, physH) {
  const map = grainUV(grain, physW, physH)
  const w = Number(physW) || DEFAULT_TEXTURE_MM
  const h = Number(physH) || DEFAULT_TEXTURE_MM
  const v = (vertices, i) => [vertices[i * 3], vertices[i * 3 + 1], vertices[i * 3 + 2]]
  return {
    generateTopUV(geometry, vertices, a, b, c) {
      return [a, b, c].map((i) => new THREE.Vector2(...map(...v(vertices, i))))
    },
    generateSideWallUV(geometry, vertices, a, b, c, d) {
      const [ax, ay] = v(vertices, a)
      const [bx, by] = v(vertices, b)
      const alongX = Math.abs(ay - by) < Math.abs(ax - bx)
      const grainAlongEdge = (grain === 'width') === alongX
      return [a, b, c, d].map((i) => {
        const [x, y, z] = v(vertices, i)
        const along = alongX ? x : y
        return grainAlongEdge ? new THREE.Vector2(z / w, along / h) : new THREE.Vector2(along / w, z / h)
      })
    },
  }
}

export function partGeometryKey(part, physW, physH) {
  return JSON.stringify([part.outline, Number(part.thickness), part.grain_direction, Number(physW) || 0, Number(physH) || 0])
}

export function buildPartGeometry(outline, thickness, { grain = 'height', physW, physH } = {}) {
  const shape = outlineToShape(outline)
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Number(thickness),
    bevelEnabled: false,
    steps: 1,
    curveSegments: 1,
    UVGenerator: uvGenerator(grain, physW, physH),
  })
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  return geometry
}

export function geometryFromKey(key) {
  const [outline, thickness, grain, physW, physH] = JSON.parse(key)
  try {
    return buildPartGeometry(outline, thickness, { grain, physW, physH })
  } catch {
    return null
  }
}

export function eulerFromDegrees(rotation = {}) {
  const d = Math.PI / 180
  return [(Number(rotation.x) || 0) * d, (Number(rotation.y) || 0) * d, (Number(rotation.z) || 0) * d]
}

export function partTransform(part) {
  const p = part.position || {}
  const m = part.mirror || {}
  return {
    position: [(Number(p.x) || 0) * MM, (Number(p.y) || 0) * MM, (Number(p.z) || 0) * MM],
    rotation: eulerFromDegrees(part.rotation),
    scale: [(m.x ? -1 : 1) * MM, (m.y ? -1 : 1) * MM, (m.z ? -1 : 1) * MM],
    mirrored: [m.x, m.y, m.z].filter(Boolean).length % 2 === 1,
  }
}
