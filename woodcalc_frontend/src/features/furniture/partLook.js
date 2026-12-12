import { useEffect, useMemo } from 'react'
import { finishOf } from '../wardrobe/wardrobeMaterials'
import { geometryFromKey, partGeometryKey } from './outlineShape'
import { evaluateFeatures } from './features'
import { carveGrooves, grooveOverlay } from './grooveMesh'

export const DEFAULT_PART_COLOR = '#d8cbb8'

export function partFinish(part, textureMap) {
  return finishOf(part.material_sku ? textureMap?.[part.material_sku] : null, DEFAULT_PART_COLOR)
}

export function partGrooves(part) {
  if (!Array.isArray(part.features) || !part.features.length || !part.outline) return null
  return evaluateFeatures(part.features, part.outline, part.thickness).resolved
}

export function usePartGeometry(part, finish, quality = 'low') {
  const key = partGeometryKey(part, finish?.physW, finish?.physH)
  const base = useMemo(() => geometryFromKey(key), [key])
  useEffect(() => () => base?.dispose(), [base])
  const groovesKey = JSON.stringify([key, part.features || []])
  const resolved = useMemo(() => {
    const [k, features] = JSON.parse(groovesKey)
    const [outline, thickness] = JSON.parse(k)
    return partGrooves({ outline, thickness, features })
  }, [groovesKey])
  const carved = useMemo(() => {
    if (quality !== 'high' || !base || !resolved) return null
    const [, thickness, grain, physW, physH] = JSON.parse(key)
    try {
      return carveGrooves(base, resolved, thickness, { grain, physW, physH })
    } catch {
      return null
    }
  }, [quality, base, resolved, key])
  useEffect(() => () => carved?.dispose(), [carved])
  const overlay = useMemo(() => {
    if (!resolved || carved) return null
    return grooveOverlay(resolved, JSON.parse(key)[1])
  }, [resolved, carved, key])
  useEffect(() => () => overlay?.dispose(), [overlay])
  return { geometry: carved || base, overlay }
}
