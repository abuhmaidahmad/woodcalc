import * as THREE from 'three'
import { materialSignature } from './staticBatch'

export const GLB_EXPORT_ENABLED = (() => {
  if (import.meta.env.DEV) return true
  if (typeof window === 'undefined') return false
  const param = new URLSearchParams(window.location.search).get('exportglb')
  if (param !== null) {
    try { localStorage.setItem('exportglb', param === '0' ? '0' : '1') } catch { void 0 }
    return param !== '0'
  }
  try {
    return localStorage.getItem('exportglb') === '1'
  } catch {
    return false
  }
})()

const PART_NAMES = new Set(['floor', 'wall', 'window', 'door', 'ceiling_spot', 'led_strip', 'worktop', 'sink', 'faucet', 'hob'])

function textureCatalog(textureMap) {
  const byUrl = new Map()
  for (const t of Object.values(textureMap || {})) {
    if (t?.texture_image) byUrl.set(t.texture_image.replace(/^http:/i, 'https:'), t)
  }
  return byUrl
}

function isEmissive(m) {
  return m.emissive && m.emissiveIntensity > 0 && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.05
}

function isWorktopShader(m) {
  return typeof m.customProgramCacheKey === 'function' && m.customProgramCacheKey() === 'worktop-world-uv'
}

function materialKind(m, part) {
  if (part === 'floor') return 'floor'
  if (part === 'wall') return 'wall'
  if (part === 'window' && m.isMeshBasicMaterial) return 'window_sky'
  if (part === 'led_strip') return isEmissive(m) ? 'led_lens' : 'led_channel'
  if (part === 'ceiling_spot') return 'spot_lens'
  if (isEmissive(m)) return 'emissive'
  if (m.transmission > 0 || (m.transparent && m.opacity < 0.99)) return 'glass'
  if (part === 'worktop') return 'worktop'
  if (part === 'sink' || part === 'faucet') return m.metalness >= 0.5 ? 'stainless' : 'sink_composite'
  if (part === 'hob') return 'hob'
  if (m.metalness >= 0.5) return 'metal'
  if (m.clearcoat >= 0.5) return 'gloss'
  if (m.map) return 'textured'
  return 'matt'
}

function slug(s) {
  return String(s).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)
}

function bakeWorktopUv(geometry, matrixWorld) {
  const g = geometry.clone()
  const pos = g.attributes.position
  const nrm = g.attributes.normal
  const e = matrixWorld.elements
  const ax = new THREE.Vector3(e[0], e[1], e[2]).normalize()
  const ay = new THREE.Vector3(e[4], e[5], e[6]).normalize()
  const az = new THREE.Vector3(e[8], e[9], e[10]).normalize()
  const uv = new Float32Array(pos.count * 2)
  const p = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld)
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i)), nz = Math.abs(nrm.getZ(i))
    let u, v
    if (ny >= nx && ny >= nz) { u = p.dot(ax); v = -p.dot(az) }
    else if (nz >= nx) { u = p.dot(ax); v = p.dot(ay) }
    else { u = p.dot(az); v = p.dot(ay) }
    uv[i * 2] = u
    uv[i * 2 + 1] = v
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

function lightMarker(light, part, kind) {
  const marker = new THREE.Object3D()
  marker.name = kind
  light.matrixWorld.decompose(marker.position, marker.quaternion, marker.scale)
  marker.scale.set(1, 1, 1)
  marker.userData.wc = {
    light: kind,
    part,
    color: `#${light.color.getHexString()}`,
    intensity: light.intensity,
    width: light.width ?? null,
    height: light.height ?? null,
    distance: light.distance ?? null,
  }
  return marker
}

export function buildExportScene(scene, { textureMap = {}, ceilingHeightM = 2.8, cabinetCount = null, floorTile = null, wallFinish = null } = {}) {
  scene.updateMatrixWorld(true)
  const out = new THREE.Scene()
  out.name = 'woodcalc_kitchen'
  const textures = textureCatalog(textureMap)
  const materials = new Map()
  const usedNames = new Map()
  const stats = { meshes: 0, lights: 0, cabinets: new Set(), skipped: 0 }

  const exportMaterial = (src, part) => {
    const key = `${materialSignature(src) || src.uuid}|${part}`
    if (materials.has(key)) return materials.get(key)
    const m = src.clone()
    const kind = materialKind(src, part)
    const srcUrl = src.map?.userData?.src || null
    const tex = srcUrl ? textures.get(srcUrl.replace(/^http:/i, 'https:')) : null
    const hex = src.color ? `#${src.color.getHexString()}` : null
    const label = tex ? `${tex.sku || tex.code || ''} ${tex.name || ''}`.trim() : hex || ''
    let name = slug(`${kind}__${label}`) || kind
    const n = usedNames.get(name) || 0
    usedNames.set(name, n + 1)
    if (n) name = `${name}.${n}`
    m.name = name
    m.userData = {
      wc: {
        kind,
        part: part || null,
        label,
        color: hex,
        roughness: src.roughness ?? null,
        metalness: src.metalness ?? null,
        clearcoat: src.clearcoat ?? 0,
        clearcoatRoughness: src.clearcoatRoughness ?? 0,
        transmission: src.transmission ?? 0,
        opacity: src.opacity,
        emissive: src.emissive ? `#${src.emissive.getHexString()}` : null,
        emissiveIntensity: src.emissiveIntensity ?? 0,
        textureUrl: srcUrl,
        textureCode: tex ? (tex.sku || tex.code || null) : null,
        texturePhysicalWidthMm: tex?.texture_physical_width_mm ?? null,
        texturePhysicalHeightMm: tex?.texture_physical_height_mm ?? null,
        textureRepeat: src.map ? [src.map.repeat.x, src.map.repeat.y] : null,
        textureRotation: src.map ? src.map.rotation : 0,
        uvSpace: isWorktopShader(src) ? 'world_m' : 'mesh',
        vertexColors: !!src.vertexColors,
      },
    }
    materials.set(key, m)
    return m
  }

  const visit = (o, part, cabinet) => {
    if (o.userData?.staticBatch) return
    if (!o.visible && !o.userData?.staticBatchSource) return
    let nextPart = part
    let nextCab = cabinet
    if (o.name && PART_NAMES.has(o.name)) nextPart = o.name
    if (o.name && o.name.startsWith('cabinet:')) {
      nextCab = o.name
      stats.cabinets.add(o.name)
    }
    if (o.isLight) {
      if (o.isRectAreaLight && nextPart === 'led_strip') { out.add(lightMarker(o, nextPart, 'led_light')); stats.lights++ }
      else if (o.isPointLight && nextPart === 'ceiling_spot') { out.add(lightMarker(o, nextPart, 'spot_light')); stats.lights++ }
      return
    }
    if (o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material)) {
      const src = o.material
      const skip = !src || src.isShaderMaterial || src.map?.isRenderTargetTexture || (src.isMeshBasicMaterial && src.transparent)
      if (skip) {
        stats.skipped++
      } else {
        const geometry = isWorktopShader(src) && src.map ? bakeWorktopUv(o.geometry, o.matrixWorld) : o.geometry
        const mesh = new THREE.Mesh(geometry, exportMaterial(src, nextPart))
        o.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale)
        mesh.name = slug([nextCab, nextPart, o.name].filter(Boolean).join('/')) || 'mesh'
        if (nextCab || nextPart) mesh.userData.wc = { cabinet: nextCab || null, part: nextPart || null }
        out.add(mesh)
        stats.meshes++
      }
    }
    for (const c of o.children) visit(c, nextPart, nextCab)
  }
  for (const c of scene.children) visit(c, null, null)

  const box = new THREE.Box3()
  for (const c of out.children) if (c.isMesh && c.userData.wc?.part === 'wall') box.expandByObject(c)
  const meta = new THREE.Object3D()
  meta.name = 'woodcalc_meta'
  meta.userData.wc = {
    exporter: 'woodcalc-dev-glb',
    exportedAt: new Date().toISOString(),
    ceilingHeightM,
    floorTile,
    wallFinish,
    cabinetCount: cabinetCount ?? stats.cabinets.size,
    cabinetGroups: stats.cabinets.size,
    meshes: stats.meshes,
    lights: stats.lights,
    materials: materials.size,
    roomMin: box.isEmpty() ? null : box.min.toArray(),
    roomMax: box.isEmpty() ? null : box.max.toArray(),
  }
  out.add(meta)
  return { scene: out, stats: meta.userData.wc }
}

export async function exportKitchenGlb(scene, options = {}) {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
  const { scene: out, stats } = buildExportScene(scene, options)
  const buffer = await new GLTFExporter().parseAsync(out, { binary: true, onlyVisible: true, maxTextureSize: 2048 })
  const blob = new Blob([buffer], { type: 'model/gltf-binary' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = options.fileName || `woodcalc-kitchen-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.glb`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return { ...stats, bytes: blob.size }
}
