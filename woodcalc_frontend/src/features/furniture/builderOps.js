import { compensateShift } from './placement'
import { r2 } from './ui'
import { shiftFeatures } from './grooveOps'

export function outlinePatch(part, kept, result) {
  if (!result?.ok) return null
  const shifted = !!(result.shift?.[0] || result.shift?.[1])
  const local = {
    outline_source: kept,
    outline: result.outline,
    width: result.measure.bbox.width,
    height: result.measure.bbox.height,
  }
  const remote = { outline_source: kept }
  if (shifted) {
    const position = compensateShift(part, result.shift)
    local.position = position
    remote.position = position
    if (part.features?.length) {
      const features = shiftFeatures(part.features, result.shift)
      local.features = features
      remote.features = features
    }
  }
  return { local, remote }
}

export function materialPatch(materials, materialId) {
  const m = materials.find((x) => x.id === materialId)
  const patch = { material: materialId }
  if (m?.board_thickness) patch.thickness = Number(m.board_thickness)
  return { local: { ...patch, material_sku: m?.sku || null, material_name: m?.name || null }, remote: patch }
}

export function partDims(part) {
  return `${r2(Number(part.width) || 0)} × ${r2(Number(part.height) || 0)} × ${r2(Number(part.thickness) || 0)}`
}
