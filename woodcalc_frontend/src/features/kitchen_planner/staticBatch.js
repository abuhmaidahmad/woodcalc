import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const SKIP_KEYS = new Set(['uuid', 'id', 'name', 'version', 'userData'])

export function materialSignature(m) {
  if (!m || m.isShaderMaterial || m.transparent || m.transmission > 0 || m.alphaTest > 0) return null
  if (Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile')) return `own:${m.uuid}`
  const parts = [m.type]
  for (const k of Object.keys(m)) {
    if (SKIP_KEYS.has(k)) continue
    const v = m[k]
    if (v === null || v === undefined) parts.push(`${k}=`)
    else if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') parts.push(`${k}=${v}`)
    else if (v.isColor) parts.push(`${k}=${v.getHexString()}`)
    else if (v.isTexture) parts.push(`${k}=${v.uuid}`)
    else if (v.isVector2) parts.push(`${k}=${v.x},${v.y}`)
    else if (v.isEuler || v.isVector3) parts.push(`${k}=${v.x},${v.y},${v.z}`)
  }
  return parts.join(';')
}

function geometrySignature(g) {
  if (!g || !g.attributes.position) return null
  if (Object.keys(g.morphAttributes || {}).length) return null
  const parts = []
  for (const name of Object.keys(g.attributes).sort()) {
    const a = g.attributes[name]
    if (a.isInterleavedBufferAttribute) return null
    parts.push(`${name}:${a.itemSize}:${a.normalized}`)
  }
  return parts.join(',') + (g.index ? '|i' : '|n')
}

function batchable(o) {
  if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material)) return false
  const r3f = o.__r3f
  if (r3f && (r3f.eventCount || r3f.props?.visible !== undefined)) return false
  return true
}

export function buildStaticBatch(root, minGroup = 2) {
  root.updateWorldMatrix(true, true)
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert()
  const buckets = new Map()
  root.traverseVisible((o) => {
    if (!batchable(o)) return
    const ms = materialSignature(o.material)
    const gs = geometrySignature(o.geometry)
    if (!ms || !gs) return
    const matrix = new THREE.Matrix4().multiplyMatrices(toRoot, o.matrixWorld)
    if (matrix.determinant() <= 0) return
    const key = `${ms}#${gs}#${o.castShadow}${o.receiveShadow}${o.renderOrder}${o.frustumCulled}`
    let b = buckets.get(key)
    if (!b) buckets.set(key, (b = []))
    b.push({ mesh: o, matrix, geometry: o.geometry, material: o.material })
  })
  const meshes = []
  const sources = []
  for (const entries of buckets.values()) {
    if (entries.length < minGroup) continue
    const parts = entries.map(e => e.geometry.clone().applyMatrix4(e.matrix))
    const merged = mergeGeometries(parts, false)
    parts.forEach(p => p.dispose())
    if (!merged) continue
    const first = entries[0].mesh
    const mesh = new THREE.Mesh(merged, first.material)
    mesh.castShadow = first.castShadow
    mesh.receiveShadow = first.receiveShadow
    mesh.renderOrder = first.renderOrder
    mesh.frustumCulled = first.frustumCulled
    mesh.matrixAutoUpdate = false
    mesh.userData.staticBatch = true
    root.add(mesh)
    meshes.push(mesh)
    for (const e of entries) {
      e.mesh.visible = false
      e.mesh.userData.staticBatchSource = true
      sources.push(e)
    }
  }
  return { root, meshes, sources }
}

function attached(o, root) {
  for (let p = o; p; p = p.parent) if (p === root) return true
  return false
}

export function staticBatchValid(batch) {
  for (const s of batch.sources) {
    if (s.mesh.geometry !== s.geometry || s.mesh.material !== s.material || !attached(s.mesh, batch.root)) return false
  }
  return true
}

export function clearStaticBatch(batch) {
  if (!batch) return
  for (const m of batch.meshes) {
    batch.root.remove(m)
    m.geometry.dispose()
  }
  for (const s of batch.sources) {
    s.mesh.visible = true
    delete s.mesh.userData.staticBatchSource
  }
  batch.meshes.length = 0
  batch.sources.length = 0
}
