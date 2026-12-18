import * as THREE from 'three'

export const PRESET_PROPS = {
  steel: { metalness: 1, roughness: 0.28, color: '#c9cdd1' },
  chrome: { metalness: 1, roughness: 0.06, color: '#f2f2f2' },
  glass: { metalness: 0, roughness: 0.04, transmission: 1, thickness: 0.004, ior: 1.5, color: '#ffffff', map: null },
  gloss: { metalness: 0, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05 },
  fabric: { metalness: 0, roughness: 0.92, sheen: 1, sheenRoughness: 0.8 },
  leather: { metalness: 0, roughness: 0.45, clearcoat: 0.25, clearcoatRoughness: 0.4 },
  wood: { metalness: 0, roughness: 0.62 },
  matte: { metalness: 0, roughness: 0.95 },
}

export const GLOW_COLOR = '#ffd9a0'
export const GLOW_INTENSITY = 2.2
export const SHADE_GLOW_INTENSITY = 0.7
export const POINT_LIGHT_CAP = { low: 0, standard: 2, realistic: 4 }
const GLOW_NAME = /(bulb|lamp|light|glow|emiss|filament)/i

export function slotName(material, index) {
  const name = typeof material?.name === 'string' ? material.name.trim() : ''
  return name || `Material ${index + 1}`
}

export function effectiveLooks(item) {
  const out = {}
  for (const slot of item?.snapshot?.material_slots || []) {
    const own = item?.materials?.[slot.name] || {}
    const preset = own.preset ?? slot.preset ?? ''
    const color = own.color ?? slot.color ?? ''
    if (preset || color) out[slot.name] = { preset, color }
  }
  return out
}

export function looksKey(item, { glow = false } = {}) {
  const looks = effectiveLooks(item)
  const parts = Object.keys(looks).sort().map((k) => `${k}=${looks[k].preset}/${looks[k].color}`)
  if (glow) parts.push('glow')
  return parts.join(';')
}

export function isPendant(item) {
  return item?.snapshot?.category === 'light_pendant'
}

export function glowsFor(item) {
  return isPendant(item) && item?.lightOn !== false
}

export function lookProps(look, quality = 'standard') {
  const base = { ...(PRESET_PROPS[look?.preset] || {}) }
  if (look?.color) base.color = look.color
  if (base.transmission && quality === 'low') {
    delete base.transmission
    delete base.thickness
    base.transparent = true
    base.opacity = 0.35
  }
  return base
}

export function shouldGlow(material, index, { pendant, emissiveOnly = false } = {}) {
  if (!pendant) return false
  const e = material?.emissive
  const lit = e && (e.r > 0 || e.g > 0 || e.b > 0)
  return lit || (!emissiveOnly && GLOW_NAME.test(slotName(material, index)))
}

export function glowMode(meshes, pendantGlow) {
  if (!pendantGlow) return null
  return (meshes || []).some(({ mesh, matIndex }) => shouldGlow(mesh?.material, matIndex, { pendant: true })) ? 'bulb' : 'shade'
}

const cache = new Map()

export function lookMaterial(source, { look = null, glow = false, quality = 'standard' } = {}) {
  if (!look && !glow) return source
  const key = `${source.uuid}|${quality}|${look ? `${look.preset}/${look.color}` : ''}|${glow || 0}`
  if (cache.has(key)) return cache.get(key)
  if (!source?.isMeshStandardMaterial) return source
  const m = new THREE.MeshPhysicalMaterial()
  if (source.isMeshPhysicalMaterial) {
    m.copy(source)
  } else {
    THREE.MeshStandardMaterial.prototype.copy.call(m, source)
    m.defines = { STANDARD: '', PHYSICAL: '' }
  }
  m.name = source.name
  const props = look ? lookProps(look, quality) : {}
  for (const [k, v] of Object.entries(props)) {
    if (k === 'color') m.color.set(v)
    else m[k] = v
  }
  if (glow) {
    m.emissive = new THREE.Color(GLOW_COLOR)
    m.emissiveIntensity = glow === 'shade' ? SHADE_GLOW_INTENSITY : GLOW_INTENSITY
    m.toneMapped = glow === 'shade'
  }
  m.needsUpdate = true
  cache.set(key, m)
  return m
}

export function materialFor(source, index, item, quality, mode) {
  const looks = effectiveLooks(item)
  const look = looks[slotName(source, index)] || null
  const glow = mode === 'shade' ? 'shade' : mode && shouldGlow(source, index, { pendant: true }) ? 'bulb' : null
  return lookMaterial(source, { look, glow, quality })
}

export function cachedLookCount() {
  return cache.size
}

export function lightSlots(items, quality = 'standard') {
  const cap = POINT_LIGHT_CAP[quality] ?? 0
  return (items || []).filter(glowsFor).slice().sort((a, b) => String(a.id).localeCompare(String(b.id))).slice(0, cap)
}
