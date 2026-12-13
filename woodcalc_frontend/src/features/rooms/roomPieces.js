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

export function roomPieces(workOrder, room, options = {}) {
  const trimAllowance = options.trimAllowance ?? getCncTrimAllowance()
  return [...basePieces(workOrder, room, { ...options, trimAllowance }), ...customDesignPieces(workOrder, room, { trimAllowance })]
}
