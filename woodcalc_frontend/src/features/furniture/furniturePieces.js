import { asciiIdPart } from '../kitchen_planner/machining/pieces'
import { grooveTotals, partGrooves } from './features'

export const ROLE_CODES = {
  panel: 'PN',
  shelf: 'SH',
  drawer_front: 'DF',
  back: 'BK',
  stringer: 'ST',
  tread: 'TR',
  door: 'D',
  decor: 'DC',
  trim: 'TM',
}

const ROLE_KIND = { door: 'front', drawer_front: 'front', back: 'back' }
const NONE = 'None'
const EDGES = ['T', 'B', 'L', 'R']
const EPS = 0.01

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100

export function isIrregularOutline(outline, width, height) {
  const contour = outline?.contour
  if (!Array.isArray(contour) || !contour.length) return false
  if (contour.length !== 4 || contour.some((s) => s.type !== 'line')) return true
  const w = Number(width)
  const h = Number(height)
  const corners = [[0, 0], [w, 0], [w, h], [0, h]]
  return !contour.every((s) => corners.some(([x, y]) => Math.abs(s.to[0] - x) <= EPS && Math.abs(s.to[1] - y) <= EPS))
}

export function cutSize(part, trimAllowance = 0) {
  const irregular = isIrregularOutline(part.outline, part.width, part.height)
  const extra = irregular ? 2 * (Number(trimAllowance) || 0) : 0
  const w = r2(Number(part.width) + extra)
  const h = r2(Number(part.height) + extra)
  const grain = part.grain_direction || 'none'
  const [length, width] = grain === 'height' ? [h, w] : [w, h]
  return { length, width, thickness: r2(part.thickness), irregular, trim: extra / 2, grainLocked: grain !== 'none' }
}

function banding(edgeBanding) {
  const src = edgeBanding && typeof edgeBanding === 'object' ? edgeBanding : {}
  return Object.fromEntries(EDGES.map((k) => [k, src[k] && src[k] !== NONE ? String(src[k]) : NONE]))
}

export function customDesignPieces(workOrder, room, { trimAllowance = 0 } = {}) {
  const designs = Array.isArray(room?.custom_designs) ? room.custom_designs : []
  const wo = asciiIdPart(workOrder?.order_number || 'WO', 'WO')
  const out = []
  designs.forEach((design, di) => {
    const badge = `F${di + 1}`
    const counters = new Map()
    ;(design.parts || []).forEach((part) => {
      if (part.excluded_from_bom) return
      const code = ROLE_CODES[part.part_role] || 'PN'
      const n = (counters.get(code) || 0) + 1
      counters.set(code, n)
      const pieceCode = `${code}${n}`
      const size = cutSize(part, trimAllowance)
      const features = Array.isArray(part.features) ? part.features : []
      const grooves = partGrooves({ features, outline: part.outline, thickness: part.thickness })
      const totals = grooveTotals(grooves.resolved)
      out.push({
        id: `${wo}-R${room?.room_number ?? 0}-${badge}-${pieceCode}`,
        code: pieceCode,
        cabinetId: design.id,
        badge,
        cabinet: design.name,
        name: part.label,
        label: part.label,
        length: size.length,
        width: size.width,
        thickness: size.thickness,
        kind: ROLE_KIND[part.part_role] || 'carcass',
        sku: part.material_sku || null,
        materialName: part.material_name || part.material_sku || `Board ${size.thickness}mm`,
        grainLocked: size.grainLocked,
        irregular: size.irregular,
        trim: size.trim,
        grainDirection: part.grain_direction || 'none',
        finishedWidth: r2(part.width),
        finishedHeight: r2(part.height),
        outline: part.outline,
        features,
        grooveCount: totals.count,
        grooveLength: r2(totals.length),
        designPartId: part.id,
        edgeBanding: banding(part.edge_banding),
        part: null,
        errors: grooves.error ? [grooves.error.message] : [],
      })
    })
  })
  return out
}
