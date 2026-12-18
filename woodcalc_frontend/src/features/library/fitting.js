import { DOUBLE_OVEN_BOTTOM, isOvenMicroTower, ovenMicroTowerSpec, nicheDoorHeights, APPLIANCE_NICHE } from '../kitchen_planner/formulaEngine'
import { cabinetBaseHeight } from '../kitchen_planner/heights'

export const FIT_TOLERANCE = 0.1
const OVEN_H = 595
const EDGE_GAP = 3
const BOARD = 18

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d)

export const NICHE_KINDS = ['microwave', 'oven', 'fridge', 'coffee_machine', 'kettle', 'toaster']

function full(cab, slot, kinds) {
  return { slot, kinds, w: num(cab.width), h: num(cab.height), d: num(cab.depth), z: 0, scale: true }
}

function ovenBand(cab, slot, z, kinds = ['oven']) {
  return { slot, kinds, w: num(cab.width) - EDGE_GAP * 2, h: OVEN_H, d: num(cab.depth), z, scale: true }
}

function hobSlot(cab, countertopThickness) {
  const W = num(cab.width), D = num(cab.depth)
  return { slot: 'hob', kinds: ['hob'], w: Math.min(W - 40, 860), h: null, d: Math.min(D - 50, 510), z: num(cab.height) + num(countertopThickness, 30), scale: true }
}

export function applianceSlots(cab, { countertopThickness = 30 } = {}) {
  const st = cab?.subtype
  const H = num(cab?.height)
  switch (st) {
    case 'Fridge':
    case 'Freestanding Fridge':
      return [full(cab, 'fridge', ['fridge'])]
    case 'Freestanding Oven':
      return [full(cab, 'oven', ['oven'])]
    case 'Freestanding Dishwasher':
      return [full(cab, 'dishwasher', ['dishwasher'])]
    case 'Freestanding Hood':
      return [full(cab, 'hood', ['hood'])]
    case 'Oven Tower':
      return [ovenBand(cab, 'oven', cabinetBaseHeight(cab))]
    case 'Double Oven':
      return [ovenBand(cab, 'oven', DOUBLE_OVEN_BOTTOM), ovenBand(cab, 'oven2', DOUBLE_OVEN_BOTTOM + OVEN_H)]
    case 'Hob + Oven': {
      const fascia = Math.min(H * 0.14, 90)
      const ovenH = Math.min(OVEN_H, Math.max(300, H - fascia - 50))
      return [{ ...ovenBand(cab, 'oven', H - fascia - ovenH), h: ovenH }, hobSlot(cab, countertopThickness)]
    }
    case APPLIANCE_NICHE: {
      const n = nicheDoorHeights(cab)
      return [{ slot: 'niche', kinds: NICHE_KINDS, w: num(cab.width) - BOARD * 2, h: n.opening, d: num(cab.depth) - BOARD, z: n.lower + 1.5, scale: false }]
    }
    default:
      break
  }
  if (isOvenMicroTower(cab)) {
    const s = ovenMicroTowerSpec(cab)
    return [
      ovenBand(cab, 'oven', s.ovenBottom),
      { slot: 'micro', kinds: ['microwave'], w: s.microW, h: s.microH, d: num(cab.depth), z: s.microBottom, scale: true },
    ]
  }
  if (cab?.category === 'wall' && st === 'Appliance') return [full(cab, 'hood', ['hood'])]
  if (cab?.hob === true) return [hobSlot(cab, countertopThickness)]
  return []
}

export function isFittable(item) {
  const s = item?.snapshot || {}
  return (s.category === 'appliance' || s.category === 'small_appliance') && !!s.kind
}

export function slotFor(cab, kind, opts) {
  return applianceSlots(cab, opts).find((s) => s.kinds.includes(kind)) || null
}

export function fitSize(slot, item) {
  const s = item?.snapshot || {}
  const own = { w: num(s.width_mm, 100), h: num(s.height_mm, 100), d: num(s.depth_mm, 100) }
  if (!slot.scale) return own
  return { w: slot.w, h: slot.h == null ? own.h : slot.h, d: slot.d }
}

export function fitWarnings(slot, item) {
  const s = item?.snapshot || {}
  const own = { w: num(s.width_mm), h: num(s.height_mm), d: num(s.depth_mm) }
  const out = []
  const dims = slot.scale ? ['w', 'h'] : ['w', 'h', 'd']
  for (const k of dims) {
    const target = slot[k]
    if (target == null || !own[k]) continue
    if (slot.scale ? Math.abs(own[k] / target - 1) > FIT_TOLERANCE : own[k] > target) out.push({ dim: k, model: own[k], opening: Math.round(target) })
  }
  return out
}

export function fittedSlotsByCabinet(items) {
  const out = new Map()
  for (const it of items || []) {
    const f = it?.fitted
    if (!f) continue
    if (!out.has(f.cabinetId)) out.set(f.cabinetId, [])
    out.get(f.cabinetId).push(f.slot)
  }
  return out
}
