import { inspectGlb } from './glbCheck'

export const LOD_MIN_TRIANGLES = 4000
export const LOD_RATIO = 0.25
export const LOD_ERROR = 0.02

let toolsPromise = null

function tools() {
  if (!toolsPromise) {
    toolsPromise = Promise.all([
      import('@gltf-transform/core'),
      import('@gltf-transform/extensions'),
      import('@gltf-transform/functions'),
      import('meshoptimizer'),
    ]).then(async ([core, ext, fn, mo]) => {
      await Promise.all([mo.MeshoptEncoder.ready, mo.MeshoptDecoder.ready, mo.MeshoptSimplifier.ready])
      const io = new core.WebIO()
        .setLogger(new core.Logger(core.Logger.Verbosity.SILENT))
        .registerExtensions(ext.ALL_EXTENSIONS)
        .registerDependencies({ 'meshopt.encoder': mo.MeshoptEncoder, 'meshopt.decoder': mo.MeshoptDecoder })
      return { io, ext, fn, mo, core }
    })
  }
  return toolsPromise
}

async function encode(buffer, simplifyRatio = null) {
  const { io, ext, fn, mo, core } = await tools()
  const doc = await io.readBinary(new Uint8Array(buffer))
  const keep = [core.PropertyType.ACCESSOR, core.PropertyType.MESH, core.PropertyType.TEXTURE]
  const steps = [fn.dedup({ propertyTypes: keep }), fn.prune({ keepLeaves: true }), fn.weld()]
  if (simplifyRatio) steps.push(fn.simplify({ simplifier: mo.MeshoptSimplifier, ratio: simplifyRatio, error: LOD_ERROR }))
  steps.push(fn.reorder({ encoder: mo.MeshoptEncoder }), fn.quantize())
  await doc.transform(...steps)
  doc.createExtension(ext.EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: ext.EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  const out = await io.writeBinary(doc)
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength)
}

export async function compressGlb(buffer) {
  const before = inspectGlb(buffer)
  if (before.compression.includes('KHR_draco_mesh_compression')) {
    return { buffer, check: before, lod: null, compressed: false, before: buffer.byteLength }
  }
  let packed = buffer
  let check = before
  if (!before.compression.includes('EXT_meshopt_compression')) {
    const out = await encode(buffer)
    const outCheck = inspectGlb(out)
    if (out.byteLength < buffer.byteLength) { packed = out; check = outCheck }
  }
  let lod = null
  if (before.triangles >= LOD_MIN_TRIANGLES && !before.compression.length) {
    const lodBuffer = await encode(buffer, LOD_RATIO)
    const lodCheck = inspectGlb(lodBuffer)
    if (lodCheck.triangles < check.triangles * 0.8) lod = { buffer: lodBuffer, check: lodCheck }
  }
  return { buffer: packed, check, lod, compressed: packed !== buffer, before: buffer.byteLength }
}
