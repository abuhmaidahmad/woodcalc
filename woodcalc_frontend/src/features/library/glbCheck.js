export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const WARN_FILE_BYTES = 500 * 1024
export const MAX_TRIANGLES = 150000
export const WARN_TRIANGLES = 50000
export const PROPORTION_TOLERANCE = 0.1
const MIN_EXTENT_M = 0.001
const MAX_EXTENT_M = 20
const CHUNK_JSON = 0x4e4f534a
const CHUNK_BIN = 0x004e4942
const SUPPORTED = new Set([
  'KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_mesh_quantization',
  'KHR_materials_transmission', 'KHR_materials_clearcoat', 'KHR_materials_ior', 'KHR_materials_specular',
  'KHR_materials_volume', 'KHR_materials_sheen', 'KHR_materials_emissive_strength', 'KHR_materials_unlit',
  'KHR_texture_transform', 'KHR_lights_punctual', 'KHR_materials_iridescence', 'KHR_materials_anisotropy',
])

export class GlbError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

const mb = (n) => `${(n / (1024 * 1024)).toFixed(1)} MB`
const kb = (n) => `${Math.round(n / 1024)} KB`
const fmt = (n) => n.toLocaleString('en-US')

export function checkSize(size) {
  if (!(size > 0)) throw new GlbError('empty', 'The file is empty.')
  if (size > MAX_FILE_BYTES) throw new GlbError('too_large', `The file is ${mb(size)}. The limit is ${mb(MAX_FILE_BYTES)}. Compress it (Draco or Meshopt) or simplify the model, then upload it again.`)
}

function chunks(buffer) {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  if (bytes.length < 12 || String.fromCharCode(...bytes.slice(0, 4)) !== 'glTF') {
    throw new GlbError('not_glb', 'This is not a GLB file. Export the model as binary glTF (.glb) and upload it again.')
  }
  const version = view.getUint32(4, true)
  if (version !== 2) throw new GlbError('bad_version', `This GLB is version ${version}. Only glTF 2.0 is supported.`)
  if (view.getUint32(8, true) !== bytes.length) throw new GlbError('truncated', 'The GLB file is incomplete or damaged (its length does not match). Export it again.')
  let offset = 12
  let json = null
  let bin = null
  while (offset + 8 <= bytes.length) {
    const size = view.getUint32(offset, true)
    const kind = view.getUint32(offset + 4, true)
    if (offset + 8 + size > bytes.length) throw new GlbError('truncated', 'The GLB file is incomplete or damaged (a chunk is cut short). Export it again.')
    const body = bytes.subarray(offset + 8, offset + 8 + size)
    if (kind === CHUNK_JSON && !json) json = body
    else if (kind === CHUNK_BIN && !bin) bin = body
    offset += 8 + size
  }
  if (!json) throw new GlbError('no_json', 'The GLB file has no scene description. Export it again.')
  let doc
  try { doc = JSON.parse(new TextDecoder().decode(json)) } catch { doc = null }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new GlbError('bad_json', 'The scene description inside the GLB is damaged. Export it again.')
  return { doc, bin }
}

const isData = (uri) => typeof uri === 'string' && uri.startsWith('data:')

function checkResources(doc, bin) {
  ;(doc.buffers || []).forEach((buf) => {
    if (buf.uri == null) {
      if (!bin) throw new GlbError('missing_buffer', 'The GLB file has no binary data. Export it again with geometry embedded.')
    } else if (!isData(buf.uri)) {
      throw new GlbError('missing_buffer', `The model needs a separate file "${buf.uri}" that is not inside the GLB. Export as a single .glb with everything embedded.`)
    }
  })
  const missing = (doc.images || []).filter((img) => img.bufferView == null && !isData(img.uri)).map((img) => img.uri)
  if (missing.length) {
    const names = [...new Set(missing.filter(Boolean).map(String))].sort().join(', ') || 'unnamed images'
    throw new GlbError('missing_textures', `The model uses texture files that are not inside the GLB: ${names}. Export as a single .glb with textures embedded.`)
  }
  const images = (doc.images || []).length
  ;(doc.textures || []).forEach((tex) => {
    const sources = [tex.source, ...Object.values(tex.extensions || {}).map((e) => e?.source)]
    if (!sources.some((s) => Number.isInteger(s) && s >= 0 && s < images)) {
      throw new GlbError('missing_textures', 'A texture in the model points to an image that is missing. Export it again with textures embedded.')
    }
  })
  const required = (doc.extensionsRequired || []).filter((e) => !SUPPORTED.has(e)).sort()
  if (required.length) throw new GlbError('unsupported', `The model needs glTF extensions the planner cannot load: ${required.join(', ')}.`)
}

function meshTriangles(doc) {
  const acc = doc.accessors || []
  return (doc.meshes || []).map((mesh) => (mesh.primitives || []).reduce((total, prim) => {
    const mode = prim.mode ?? 4
    const ref = Number.isInteger(prim.indices) ? prim.indices : prim.attributes?.POSITION
    const count = Number.isInteger(ref) && acc[ref] ? acc[ref].count || 0 : 0
    if (mode === 4) return total + Math.floor(count / 3)
    if (mode === 5 || mode === 6) return total + Math.max(0, count - 2)
    return total
  }, 0))
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

function mul(a, b) {
  const out = new Array(16)
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    let s = 0
    for (let k = 0; k < 4; k++) s += a[r * 4 + k] * b[k * 4 + c]
    out[r * 4 + c] = s
  }
  return out
}

function nodeMatrix(node) {
  const m = node.matrix
  if (Array.isArray(m) && m.length === 16) return IDENTITY.map((_, i) => m[(i % 4) * 4 + Math.floor(i / 4)])
  const [tx, ty, tz] = node.translation || [0, 0, 0]
  const [qx, qy, qz, qw] = node.rotation || [0, 0, 0, 1]
  const [sx, sy, sz] = node.scale || [1, 1, 1]
  const r = [
    1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw),
    2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw),
    2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy),
  ]
  return [r[0] * sx, r[1] * sy, r[2] * sz, tx, r[3] * sx, r[4] * sy, r[5] * sz, ty, r[6] * sx, r[7] * sy, r[8] * sz, tz, 0, 0, 0, 1]
}

function* walk(doc) {
  const nodes = doc.nodes || []
  const scenes = doc.scenes || []
  const si = doc.scene ?? 0
  let roots
  if (scenes.length && Number.isInteger(si) && scenes[si]) roots = scenes[si].nodes || []
  else {
    const kids = new Set(nodes.flatMap((n) => n.children || []))
    roots = nodes.map((_, i) => i).filter((i) => !kids.has(i))
  }
  const stack = roots.filter((r) => nodes[r]).map((r) => [r, IDENTITY, 0])
  while (stack.length) {
    const [i, parent, depth] = stack.pop()
    if (depth > 64) throw new GlbError('bad_json', 'The model hierarchy is too deep or loops back on itself.')
    const world = mul(parent, nodeMatrix(nodes[i]))
    yield [nodes[i], world]
    ;(nodes[i].children || []).forEach((c) => { if (nodes[c]) stack.push([c, world, depth + 1]) })
  }
}

function bounds(doc, perMesh) {
  const acc = doc.accessors || []
  const meshes = doc.meshes || []
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  let triangles = 0
  for (const [node, m] of walk(doc)) {
    const mesh = meshes[node.mesh]
    if (!Number.isInteger(node.mesh) || !mesh) continue
    triangles += perMesh[node.mesh]
    ;(mesh.primitives || []).forEach((prim) => {
      const a = acc[prim.attributes?.POSITION]
      if (!a) return
      if (!(Array.isArray(a.min) && Array.isArray(a.max) && a.min.length >= 3 && a.max.length >= 3)) {
        throw new GlbError('no_bounds', 'The model geometry has no size information (POSITION min/max). Export it again from a standard glTF exporter.')
      }
      const unit = a.normalized ? NORMALIZED_MAX[a.componentType] : null
      const lo3 = unit ? a.min.map((v) => Math.max(v / unit, -1)) : a.min
      const hi3 = unit ? a.max.map((v) => Math.max(v / unit, -1)) : a.max
      for (const x of [lo3[0], hi3[0]]) for (const y of [lo3[1], hi3[1]]) for (const z of [lo3[2], hi3[2]]) {
        const p = [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]]
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]) }
      }
    })
  }
  if (triangles === 0 || lo[0] === Infinity) throw new GlbError('empty_model', 'The model has no visible geometry.')
  return { lo, hi, triangles }
}

const NORMALIZED_MAX = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }
const r6 = (v) => Math.round(v * 1e6) / 1e6

export function inspectGlb(buffer) {
  checkSize(buffer.byteLength)
  const { doc, bin } = chunks(buffer)
  checkResources(doc, bin)
  const { lo, hi, triangles } = bounds(doc, meshTriangles(doc))
  if (triangles > MAX_TRIANGLES) throw new GlbError('too_many_triangles', `The model has ${fmt(triangles)} triangles. The limit is ${fmt(MAX_TRIANGLES)}. Simplify it (decimate) and upload it again.`)
  const size = [0, 1, 2].map((k) => r6(hi[k] - lo[k]))
  const largest = Math.max(...size)
  if (largest < MIN_EXTENT_M) throw new GlbError('empty_model', 'The model has no size: all of its geometry sits in one point.')
  const warnings = []
  if (buffer.byteLength > WARN_FILE_BYTES) warnings.push({ code: 'large_file', message: `The file is ${kb(buffer.byteLength)}. Models under ${kb(WARN_FILE_BYTES)} load faster; compress it with Draco or Meshopt if you can.` })
  if (triangles > WARN_TRIANGLES) warnings.push({ code: 'many_triangles', message: `The model has ${fmt(triangles)} triangles. Under ${fmt(WARN_TRIANGLES)} keeps the planner fast.` })
  if (largest > MAX_EXTENT_M || largest < 0.01) warnings.push({ code: 'units', message: `The model is ${largest} units across, so it was probably not exported in metres. It will still be scaled to the real size you enter.` })
  const used = new Set(doc.extensionsUsed || [])
  return {
    file_size: buffer.byteLength,
    triangles,
    bbox_m: size,
    textures: (doc.images || []).length,
    materials: [...new Set((doc.materials || []).map((m, i) => (typeof m?.name === 'string' && m.name.trim() ? m.name.trim() : `Material ${i + 1}`)))],
    compression: ['EXT_meshopt_compression', 'KHR_draco_mesh_compression'].filter((e) => used.has(e)).sort(),
    warnings,
  }
}

export function proportionWarnings(bbox, width, height, depth) {
  const pairs = [[bbox[0], width], [bbox[1], height], [bbox[2], depth]].filter(([b, r]) => b > MIN_EXTENT_M && r > 0)
  if (pairs.length < 2) return []
  const ratios = pairs.map(([b, r]) => r / (b * 1000))
  const mean = ratios.reduce((s, x) => s + x, 0) / ratios.length
  if (ratios.every((x) => Math.abs(x / mean - 1) <= PROPORTION_TOLERANCE)) return []
  const [w, h, d] = bbox.map((v) => Math.round(v * 1000))
  return [{ code: 'proportions', message: `The model is shaped ${w} x ${h} x ${d} (width x height x depth) but the real size is ${width} x ${height} x ${depth} mm, so it will be stretched by more than ${Math.round(PROPORTION_TOLERANCE * 100)}%. Check the size or the model.` }]
}

export function suggestedSize(bbox) {
  const largest = Math.max(...bbox)
  const toMm = largest <= MAX_EXTENT_M ? 1000 : largest <= 200 ? 10 : 1
  return bbox.map((v) => Math.max(1, Math.round(v * toMm)))
}
