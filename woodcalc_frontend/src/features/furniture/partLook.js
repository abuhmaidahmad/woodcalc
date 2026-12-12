import { useEffect, useMemo } from 'react'
import { finishOf } from '../wardrobe/wardrobeMaterials'
import { geometryFromKey, partGeometryKey } from './outlineShape'

export const DEFAULT_PART_COLOR = '#d8cbb8'

export function partFinish(part, textureMap) {
  return finishOf(part.material_sku ? textureMap?.[part.material_sku] : null, DEFAULT_PART_COLOR)
}

export function usePartGeometry(part, finish) {
  const key = partGeometryKey(part, finish?.physW, finish?.physH)
  const geometry = useMemo(() => geometryFromKey(key), [key])
  useEffect(() => () => geometry?.dispose(), [geometry])
  return geometry
}
