import { PLANNER_SCALE } from '../kitchen_planner/wallGeometry'
import { cabinetHeights } from '../kitchen_planner/elevations'
import { hasCountertop, countertopOverhang } from '../kitchen_planner/countertopOverhang'
import { shelfCountFor, shelfThicknessFor } from '../kitchen_planner/formulaEngine'
import { isFloating } from '../kitchen_planner/floating'
import { DEFAULT_WALL_HEIGHT_MM, defaultInProposal, isDecor } from './categories'

export const SNAP_MM = 150
export const BOARD_MM = 18

const rad = (deg) => ((Number(deg) || 0) * Math.PI) / 180
const deg = (r) => {
  const d = Math.round(((r * 180) / Math.PI) * 10) / 10
  return ((d % 360) + 360) % 360
}
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d)

export function itemSize(item) {
  const s = item?.snapshot || {}
  return { w: num(s.width_mm, 100), h: num(s.height_mm, 100), d: num(s.depth_mm, 100) }
}

export function mountOf(item) {
  return item?.snapshot?.mount_type || 'floor'
}

function cabinetCenter(cab) {
  return { x: num(cab.x) + num(cab.width) / 2, y: num(cab.y) + num(cab.depth) / 2 }
}

function toLocal(cab, p) {
  const c = cabinetCenter(cab)
  const a = rad(cab.rotation)
  const dx = p.x - c.x, dy = p.y - c.y
  return { x: dx * Math.cos(a) + dy * Math.sin(a), y: -dx * Math.sin(a) + dy * Math.cos(a) }
}

function toWorld(cab, l) {
  const c = cabinetCenter(cab)
  const a = rad(cab.rotation)
  return { x: c.x + l.x * Math.cos(a) - l.y * Math.sin(a), y: c.y + l.x * Math.sin(a) + l.y * Math.cos(a) }
}

function cabinetBase(cab) {
  const { bottom, leg } = cabinetHeights(cab)
  return isFloating(cab) ? bottom - leg : bottom
}

export function cabinetSurfaces(cab, countertopThickness = 30) {
  const W = num(cab.width), D = num(cab.depth), H = num(cab.height)
  if (!W || !D) return []
  const base = cabinetBase(cab)
  const out = []
  if (hasCountertop(cab)) {
    const o = countertopOverhang(cab)
    out.push({
      cabinetId: cab.id, surface: 'countertop', z: base + H + num(countertopThickness, 30),
      x0: -W / 2 - o.left, x1: W / 2 + o.right, y0: -D / 2 - o.back, y1: D / 2 + o.front,
    })
  } else if (cab.subtype === 'Shelf' || cab.category === 'wall' || cab.category === 'tall' || cab.subtype === 'Open Shelf') {
    out.push({ cabinetId: cab.id, surface: 'top', z: base + H, x0: -W / 2, x1: W / 2, y0: -D / 2, y1: D / 2 })
  }
  if (cab.subtype === 'Open Shelf') {
    const n = shelfCountFor(cab)
    const t = shelfThicknessFor(cab)
    const usable = H - BOARD_MM * 2
    for (let i = 1; i <= n; i++) {
      out.push({
        cabinetId: cab.id, surface: `shelf:${i}`, z: base + BOARD_MM + (usable * i) / (n + 1) + t / 2,
        x0: -W / 2 + BOARD_MM, x1: W / 2 - BOARD_MM, y0: -D / 2 + BOARD_MM, y1: D / 2,
      })
    }
    out.push({ cabinetId: cab.id, surface: 'bottom', z: base + BOARD_MM, x0: -W / 2 + BOARD_MM, x1: W / 2 - BOARD_MM, y0: -D / 2 + BOARD_MM, y1: D / 2 })
  }
  return out
}

export function surfacesUnder(cabinets, p, countertopThickness = 30) {
  const hits = []
  for (const cab of cabinets || []) {
    const l = toLocal(cab, p)
    for (const s of cabinetSurfaces(cab, countertopThickness)) {
      if (l.x >= s.x0 && l.x <= s.x1 && l.y >= s.y0 && l.y <= s.y1) hits.push({ ...s, local: l })
    }
  }
  return hits
}

export function pickSurface(cabinets, p, { countertopThickness = 30, heightMm = null, prefer = null } = {}) {
  const hits = surfacesUnder(cabinets, p, countertopThickness)
  if (!hits.length) return null
  if (heightMm != null) {
    const below = hits.filter((s) => s.z <= heightMm + 40)
    const pool = below.length ? below : hits
    return pool.reduce((a, b) => (Math.abs(b.z - heightMm) < Math.abs(a.z - heightMm) ? b : a))
  }
  if (prefer) {
    const same = hits.find((s) => s.cabinetId === prefer.cabinetId && s.surface === prefer.surface)
    if (same) return same
  }
  return hits.reduce((a, b) => (b.z > a.z ? b : a))
}

function clampInto(s, l, size, relRot) {
  const c = Math.abs(Math.cos(relRot)), sn = Math.abs(Math.sin(relRot))
  const hx = (c * size.w + sn * size.d) / 2
  const hy = (sn * size.w + c * size.d) / 2
  const fit = (v, a, b, h) => (b - a <= 2 * h ? (a + b) / 2 : Math.min(b - h, Math.max(a + h, v)))
  return { x: fit(l.x, s.x0, s.x1, hx), y: fit(l.y, s.y0, s.y1, hy) }
}

export function attachToSurface(item, cabinets, p, opts = {}) {
  const s = pickSurface(cabinets, p, { ...opts, prefer: item.attach })
  if (!s) return { ...item, x: p.x, y: p.y, z: 0, attach: null }
  const cab = cabinets.find((c) => c.id === s.cabinetId)
  const relRot = rad(num(item.rotation) - num(cab.rotation))
  const l = clampInto(s, s.local, itemSize(item), relRot)
  const w = toWorld(cab, l)
  return {
    ...item, x: w.x, y: w.y, z: s.z,
    attach: { cabinetId: s.cabinetId, surface: s.surface, dx: l.x, dy: l.y, rotation: deg(relRot) },
  }
}

export function resolvePlacement(item, cabinets, countertopThickness = 30) {
  const a = item?.attach
  if (!a) return item
  const cab = (cabinets || []).find((c) => c.id === a.cabinetId)
  if (!cab) return item
  const s = cabinetSurfaces(cab, countertopThickness).find((v) => v.surface === a.surface)
  if (!s) return item
  const w = toWorld(cab, { x: num(a.dx), y: num(a.dy) })
  return { ...item, x: w.x, y: w.y, z: s.z, rotation: deg(rad(num(cab.rotation) + num(a.rotation))) }
}

export function resolvePlacements(items, cabinets, countertopThickness = 30) {
  return (items || []).map((it) => resolvePlacement(it, cabinets, countertopThickness))
}

export function wallSegments(walls) {
  return (walls || []).map((w) => {
    const a = { x: num(w.x1) / PLANNER_SCALE, y: num(w.y1) / PLANNER_SCALE }
    const b = { x: num(w.x2) / PLANNER_SCALE, y: num(w.y2) / PLANNER_SCALE }
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    return { a, b, len, u: len ? { x: (b.x - a.x) / len, y: (b.y - a.y) / len } : { x: 1, y: 0 } }
  }).filter((s) => s.len > 0)
}

function edgeSnap(seg, p, depth, reach, inward) {
  const t = (p.x - seg.a.x) * seg.u.x + (p.y - seg.a.y) * seg.u.y
  if (t < 0 || t > seg.len) return null
  const foot = { x: seg.a.x + seg.u.x * t, y: seg.a.y + seg.u.y * t }
  let n = { x: -seg.u.y, y: seg.u.x }
  const side = (p.x - foot.x) * n.x + (p.y - foot.y) * n.y
  if (side < 0) n = { x: -n.x, y: -n.y }
  const dist = Math.abs(side)
  if (dist > depth / 2 + reach) return null
  const face = inward ? { x: -n.x, y: -n.y } : n
  return {
    dist,
    x: foot.x + n.x * (depth / 2),
    y: foot.y + n.y * (depth / 2),
    rotation: deg(Math.atan2(-face.x, face.y)),
  }
}

function quadEdges(pts) {
  return pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length]
    const A = { x: a[0], y: a[1] }, B = { x: b[0], y: b[1] }
    const len = Math.hypot(B.x - A.x, B.y - A.y)
    return { a: A, b: B, len, u: { x: (B.x - A.x) / len, y: (B.y - A.y) / len } }
  })
}

function countertopQuad(cab) {
  const o = countertopOverhang(cab)
  const W = num(cab.width), D = num(cab.depth)
  return [[-W / 2 - o.left, -D / 2 - o.back], [W / 2 + o.right, -D / 2 - o.back], [W / 2 + o.right, D / 2 + o.front], [-W / 2 - o.left, D / 2 + o.front]]
    .map(([x, y]) => { const w = toWorld(cab, { x, y }); return [w.x, w.y] })
}

export function snapFloor(item, p, { walls = [], cabinets = [], reach = SNAP_MM } = {}) {
  const { d } = itemSize(item)
  const cands = []
  for (const seg of wallSegments(walls)) {
    const s = edgeSnap(seg, p, d, reach, false)
    if (s) cands.push({ ...s, to: 'wall' })
  }
  for (const cab of cabinets) {
    if (!hasCountertop(cab)) continue
    for (const seg of quadEdges(countertopQuad(cab))) {
      const s = edgeSnap(seg, p, d, reach, true)
      if (s && !surfacesUnder([cab], p).length) cands.push({ ...s, to: 'countertop', cabinetId: cab.id })
    }
  }
  if (!cands.length) return { ...item, x: p.x, y: p.y, z: 0, attach: null, snapped: null }
  const best = cands.reduce((a, b) => (b.dist < a.dist ? b : a))
  return { ...item, x: best.x, y: best.y, z: 0, rotation: best.rotation, attach: null, snapped: best.to }
}

export function snapWall(item, p, { walls = [], reach = 600 } = {}) {
  const { d } = itemSize(item)
  const z = num(item.snapshot?.mount_height_mm, DEFAULT_WALL_HEIGHT_MM)
  let best = null
  for (const seg of wallSegments(walls)) {
    const s = edgeSnap(seg, p, d, reach, false)
    if (s && (!best || s.dist < best.dist)) best = s
  }
  if (!best) return { ...item, x: p.x, y: p.y, z, attach: null, snapped: null }
  return { ...item, x: best.x, y: best.y, z, rotation: best.rotation, attach: null, snapped: 'wall' }
}

export const MOUNT_PLACERS = {
  floor: (item, p, ctx) => snapFloor(item, p, ctx),
  wall: (item, p, ctx) => snapWall(item, p, ctx),
  surface: (item, p, ctx) => attachToSurface(item, ctx.cabinets || [], p, ctx),
}

export function placeAt(item, p, ctx = {}) {
  const placer = MOUNT_PLACERS[mountOf(item)] || MOUNT_PLACERS.floor
  return placer(item, p, ctx)
}

export function newPlacedModel(model, p, ctx = {}) {
  const snapshot = {
    name: model.name, brand: model.brand || '', category: model.category, kind: model.kind || '',
    mount_type: model.mount_type, width_mm: num(model.width_mm), height_mm: num(model.height_mm),
    depth_mm: num(model.depth_mm), file: model.file, thumbnail: model.thumbnail || null,
    unit_price: num(model.unit_price), mount_height_mm: model.mount_height_mm ?? null,
  }
  const base = {
    id: `pm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    modelId: model.id, snapshot, x: p.x, y: p.y, z: 0, rotation: 0, attach: null,
    inProposal: model.in_proposal ?? defaultInProposal(model.category), hiddenInShare: false,
  }
  return placeAt(base, p, ctx)
}

export function rotateBy(item, delta, cabinets = []) {
  const rotation = deg(rad(num(item.rotation) + delta))
  if (!item.attach) return { ...item, rotation }
  const cab = cabinets.find((c) => c.id === item.attach.cabinetId)
  const rel = cab ? deg(rad(rotation - num(cab.rotation))) : num(item.attach.rotation) + delta
  return { ...item, rotation, attach: { ...item.attach, rotation: rel } }
}

export function fitTransform(bbox, size) {
  const min = bbox.min, max = bbox.max
  const ext = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map((v) => (v > 1e-9 ? v : 1e-9))
  const target = [size.w / 1000, size.h / 1000, size.d / 1000]
  const scale = target.map((t, i) => t / ext[i])
  const position = [
    -((min[0] + max[0]) / 2) * scale[0],
    -min[1] * scale[1],
    -((min[2] + max[2]) / 2) * scale[2],
  ]
  return { scale, position }
}

export function placedFootprint(item) {
  const { w, d } = itemSize(item)
  const a = rad(item.rotation)
  const c = Math.cos(a), s = Math.sin(a)
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
    .map(([lx, ly]) => [num(item.x) + lx * c - ly * s, num(item.y) + lx * s + ly * c])
}

export function visiblePlaced(items, { quality = 'standard', share = false } = {}) {
  return (items || []).filter((it) => {
    if (share && it.hiddenInShare) return false
    if (quality === 'low' && isDecor(it.snapshot)) return false
    return true
  })
}
