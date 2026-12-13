import { useEffect, useMemo } from 'react'
import { finishOf } from '../wardrobe/wardrobeMaterials'
import { geometryFromKey, partGeometryKey } from './outlineShape'
import { partGrooves as resolvePartGrooves } from './features'
import { carveGrooves, grooveOverlay } from './grooveMesh'
import { bendGeometry, bentBoxGeometry, isBent } from './claddingMesh'

export const DEFAULT_PART_COLOR = '#d8cbb8'

export function partFinish(part, textureMap) {
  return finishOf(part.material_sku ? textureMap?.[part.material_sku] : null, DEFAULT_PART_COLOR)
}

export function partGrooves(part) {
  const { resolved } = resolvePartGrooves(part)
  return resolved.length ? resolved : null
}

export function bentKey(part) {
  return isBent(part) ? JSON.stringify([Number(part.width), Number(part.height), Number(part.thickness), part.bend]) : null
}

export function usePartGeometry(part, finish, quality = 'low') {
  const key = partGeometryKey(part, finish?.physW, finish?.physH)
  const bent = bentKey(part)
  const base = useMemo(() => {
    if (!bent) return geometryFromKey(key)
    const [w, h, t, bend] = JSON.parse(bent)
    const [, , grain, physW, physH] = JSON.parse(key)
    return bentBoxGeometry(w, h, t, bend, { grain, physW, physH })
  }, [key, bent])
  useEffect(() => () => base?.dispose(), [base])
  const groovesKey = JSON.stringify([key, part.features || []])
  const resolved = useMemo(() => {
    const [k, features] = JSON.parse(groovesKey)
    const [outline, thickness] = JSON.parse(k)
    return partGrooves({ outline, thickness, features })
  }, [groovesKey])
  const carved = useMemo(() => {
    if (quality !== 'high' || !base || !resolved || bent) return null
    const [, thickness, grain, physW, physH] = JSON.parse(key)
    try {
      return carveGrooves(base, resolved, thickness, { grain, physW, physH })
    } catch {
      return null
    }
  }, [quality, base, resolved, key, bent])
  useEffect(() => () => carved?.dispose(), [carved])
  const overlay = useMemo(() => {
    if (!resolved || carved) return null
    const thickness = JSON.parse(key)[1]
    const overlay = grooveOverlay(resolved, thickness)
    if (!bent || !overlay) return overlay
    const [w, , t, bend] = JSON.parse(bent)
    return bendGeometry(overlay, w, t, bend)
  }, [resolved, carved, key, bent])
  useEffect(() => () => overlay?.dispose(), [overlay])
  return { geometry: carved || base, overlay }
}
