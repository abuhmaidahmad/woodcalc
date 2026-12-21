import { workOrderPieces } from '../kitchen_planner/machining/pieces'
import { wardrobePieces } from '../wardrobe/wardrobePieces'
import { isWardrobeRoom } from '../wardrobe/wardrobeRoom'
import { customDesignPieces } from '../furniture/furniturePieces'
import { getCncTrimAllowance } from '../../api/companySettings'

function basePieces(workOrder, room, options) {
  if (room?.room_type === 'furniture') return []
  if (isWardrobeRoom(room)) return wardrobePieces(workOrder, room, { trimAllowance: options.trimAllowance })
  return workOrderPieces(workOrder, room, options)
}

// A Quick Order work order carries its piece list frozen at send time
// (WorkOrder.bom_pieces), so a sent order never changes when the catalog or the
// formula engine does. It has no room. Planner work orders are rebuilt from
// their room as always.
export function hasFrozenBom(workOrder) {
  return workOrder?.source === 'quick_order'
}

export function roomPieces(workOrder, room, options = {}) {
  if (hasFrozenBom(workOrder)) return (workOrder.bom_pieces || []).map(p => ({ errors: [], ...p }))
  const trimAllowance = options.trimAllowance ?? getCncTrimAllowance()
  return [...basePieces(workOrder, room, { ...options, trimAllowance }), ...customDesignPieces(workOrder, room, { trimAllowance })]
}
