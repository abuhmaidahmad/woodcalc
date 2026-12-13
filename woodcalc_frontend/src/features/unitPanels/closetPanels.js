import { computeWardrobe } from '../wardrobe/wardrobeEngine'
import { WARDROBE_PART_CODES } from '../wardrobe/wardrobePieces'
import { asciiIdPart } from '../kitchen_planner/machining/pieces'
import { FACE_MAPS, faceSize } from './kitchenPanels'

const UPRIGHT = new Set(['Side', 'Partition', 'Double partition', 'Door', 'Fixed front', 'Filler', 'Sliding door', 'Sliding door panel', 'Drawer spacer', 'Desk end panel'])
const EDITABLE = new Set(['Carcass', 'Front'])
const FRONTS = new Set(['Door', 'Fixed front', 'Drawer front', 'Sliding door', 'Sliding door panel'])

export function partCode(p) {
  return `${p.loft ? 'L' : ''}${WARDROBE_PART_CODES[p.name] || asciiIdPart(p.name, 'PC').toUpperCase()}`
}

export function closetMap(name) {
  return UPRIGHT.has(name) ? FACE_MAPS.front : FACE_MAPS.up
}

export function closetRole(section, code, n) {
  return `${asciiIdPart(section, 'ALL')}/${code}${n}`
}

export function expandRawParts(rawParts) {
  const counters = new Map()
  const out = []
  rawParts.forEach((p, index) => {
    const code = partCode(p)
    for (let k = 0; k < p.qty; k++) {
      const key = `${p.section === 'ALL' ? '00' : asciiIdPart(p.section, '00')}|${code}`
      const n = (counters.get(key) || 0) + 1
      counters.set(key, n)
      out.push({ raw: p, index, copy: k, role: closetRole(p.section, code, n), code: `${code}${n}` })
    }
  })
  return out
}

export function closetPanelsFromRaw(rawParts) {
  return expandRawParts(rawParts).flatMap(({ raw, role, index, copy }) => {
    if (!EDITABLE.has(raw.material) || /^Drawer (side|front\/back|bottom)$/.test(raw.name)) return []
    const map = closetMap(raw.name)
    return [{
      role, name: raw.name, kind: FRONTS.has(raw.name) ? 'front' : 'carcass', section: raw.section, map,
      length: raw.L, width: raw.W, thickness: raw.T, size: faceSize(map, raw.L, raw.W), rawIndex: index, copy,
    }]
  })
}

export function closetUnitPanels(design, std) {
  if (!design || !std) return []
  let result
  try { result = computeWardrobe(design, std) } catch { return [] }
  return closetPanelsFromRaw(result.rawParts || [])
}
