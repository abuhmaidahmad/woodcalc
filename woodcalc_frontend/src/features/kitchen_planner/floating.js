import { isCarcassCabinet, APPLIANCE_SUBTYPES, FLOATING_CATEGORIES } from './formulaEngine'
import { isLShape } from './lShape'
import { legHeightFor } from './heights'

export { hangingHardware, BRACKET_SPAN_MM, FLOATING_CATEGORIES } from './formulaEngine'

export const MIN_FLOAT_HEIGHT = 1
export const MAX_FLOAT_HEIGHT = 2000
export const VANITY_FLOAT_HEIGHT = 300

export function canFloat(cab) {
  if (!cab || !FLOATING_CATEGORIES.includes(cab.category)) return false
  if (isLShape(cab) || APPLIANCE_SUBTYPES.includes(cab.subtype)) return false
  return isCarcassCabinet(cab)
}

export const isFloating = (cab) => !!cab?.floating && canFloat(cab)

export function defaultFloatHeight(cab) {
  return legHeightFor(cab)
}

export function clampFloatHeight(v) {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n)) return MIN_FLOAT_HEIGHT
  return Math.min(MAX_FLOAT_HEIGHT, Math.max(MIN_FLOAT_HEIGHT, n))
}

export function setFloating(cab, on, height = null) {
  if (on) return { ...cab, floating: true, elevation: clampFloatHeight(height ?? (cab.floating ? cab.elevation : defaultFloatHeight(cab))) }
  const next = { ...cab }
  delete next.floating
  delete next.elevation
  delete next.ledStripUnder
  return next
}
