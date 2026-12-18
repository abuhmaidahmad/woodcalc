import { PLANNER_SCALE } from '../kitchen_planner/wallGeometry'
import { cabinetHeights } from '../kitchen_planner/elevations'
import { hasCountertop, countertopOverhang } from '../kitchen_planner/countertopOverhang'
import { shelfCountFor, shelfThicknessFor } from '../kitchen_planner/formulaEngine'
import { isFloating } from '../kitchen_planner/floating'
import { DEFAULT_DROP_MM, DEFAULT_WALL_HEIGHT_MM, defaultInProposal, isDecor } from './categories'
import { applianceSlots, fitSize, fitWarnings, isFittable, slotFor } from './fitting'

export const SNAP_MM = 150
export const BOARD_MM = 18
export const DEFAULT_ROOM_HEIGHT = 2800
export const DEFAULT_CHAIR_CLEARANCE = 0
export const MAX_SET = 16

const rad = (deg) => ((Number(deg) || 0) * Math.PI) / 180
const deg = (r) => {
  const d = Math.round(((r * 180) / Math.PI) * 10) / 10
  return ((d % 360) + 360) % 360
}
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d)

export function itemSize(item) {
  if (item?.fitted) return { w: item.fitted.w, h: item.fitted.h, d: item.fitted.d }
  const s = item?.snapshot || {}
  return { w: num(s.width_mm, 100), h: num(s.height_mm, 100), d: num(s.depth_mm, 100) }
}

export function dropOf(item) {
  return num(item?.drop, num(item?.snapshot?.drop_mm, DEFAULT_DROP_MM))
}

export function ceilingZ(item, roomHeight = DEFAULT_ROOM_HEIGHT) {
  return num(roomHeight, DEFAULT_ROOM_HEIGHT) - dropOf(item) - itemSize({ snapshot: item?.snapshot }).h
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

export function cabinetBase(cab) {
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

function resolveFitted(item, cab, countertopThickness) {
  const a = item.attach
  const slot = applianceSlots(cab, { countertopThickness }).find((s) => s.slot === a.slot)
  if (!slot) return null
  const size = fitSize(slot, item)
  const ly = slot.slot === 'hob' ? 0 : num(cab.depth) / 2 - size.d / 2
  const w = toWorld(cab, { x: 0, y: ly })
  return {
    ...item, x: w.x, y: w.y, z: cabinetBase(cab) + slot.z, rotation: deg(rad(num(cab.rotation))),
    fitted: { cabinetId: cab.id, slot: slot.slot, ...size, warnings: fitWarnings(slot, item) },
  }
}

export function resolvePlacement(item, cabinets, countertopThickness = 30, { roomHeight = DEFAULT_ROOM_HEIGHT } = {}) {
  const a = item?.attach
  if (!a) return mountOf(item) === 'ceiling' ? { ...item, z: ceilingZ(item, roomHeight) } : item
  const cab = (cabinets || []).find((c) => c.id === a.cabinetId)
  if (!cab) return item
  if (a.slot) return resolveFitted(item, cab, countertopThickness) || { ...item, attach: null }
  const s = cabinetSurfaces(cab, countertopThickness).find((v) => v.surface === a.surface)
  if (!s) return item
  const w = toWorld(cab, { x: num(a.dx), y: num(a.dy) })
  return { ...item, x: w.x, y: w.y, z: s.z, rotation: deg(rad(num(cab.rotation) + num(a.rotation))) }
}

export function resolvePlacements(items, cabinets, countertopThickness = 30, opts = {}) {
  return (items || []).map((it) => resolvePlacement(it, cabinets, countertopThickness, opts))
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

function tablesIn(placed, item) {
  return (placed || []).filter((t) => t.id !== item.id && t.snapshot?.category === 'table')
}

export function snapFloor(item, p, { walls = [], cabinets = [], placed = [], reach = SNAP_MM } = {}) {
  const { d } = itemSize(item)
  const cands = []
  if (item.snapshot?.category !== 'table') {
    for (const table of tablesIn(placed, item)) {
      const quad = placedFootprint(table)
      for (const seg of quadEdges(quad)) {
        const s = edgeSnap(seg, p, d, reach, true)
        if (s && !insideQuad(quad, p)) cands.push({ ...s, to: 'table', tableId: table.id })
      }
    }
  }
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

function insideQuad(quad, p) {
  let sign = 0
  for (let i = 0; i < quad.length; i++) {
    const [ax, ay] = quad[i], [bx, by] = quad[(i + 1) % quad.length]
    const c = (bx - ax) * (p.y - ay) - (by - ay) * (p.x - ax)
    if (c === 0) continue
    if (sign === 0) sign = Math.sign(c)
    else if (Math.sign(c) !== sign) return false
  }
  return true
}

function ceilingTargets(placed, cabinets, item) {
  const out = tablesIn(placed, item).map((t) => {
    const { w, d, h } = itemSize(t)
    return { kind: 'table', id: t.id, x: num(t.x), y: num(t.y), rotation: num(t.rotation), w, d, top: num(t.z) + h }
  })
  for (const cab of cabinets || []) {
    if (!hasCountertop(cab)) continue
    const c = cabinetCenter(cab)
    out.push({ kind: 'island', id: cab.id, x: c.x, y: c.y, rotation: num(cab.rotation), w: num(cab.width), d: num(cab.depth), top: null })
  }
  return out
}

function targetUnder(targets, p) {
  return targets.find((t) => {
    const a = rad(t.rotation)
    const dx = p.x - t.x, dy = p.y - t.y
    const lx = dx * Math.cos(a) + dy * Math.sin(a), ly = -dx * Math.sin(a) + dy * Math.cos(a)
    return Math.abs(lx) <= t.w / 2 && Math.abs(ly) <= t.d / 2
  }) || null
}

export function snapCeiling(item, p, { cabinets = [], placed = [], roomHeight = DEFAULT_ROOM_HEIGHT } = {}) {
  const target = targetUnder(ceilingTargets(placed, cabinets, item), p)
  const z = ceilingZ(item, roomHeight)
  if (!target) return { ...item, x: p.x, y: p.y, z, attach: null, snapped: null }
  const long = target.w >= target.d ? 0 : 90
  const a = rad(target.rotation + long)
  const along = (p.x - target.x) * Math.cos(a) + (p.y - target.y) * Math.sin(a)
  return {
    ...item, x: target.x + along * Math.cos(a), y: target.y + along * Math.sin(a), z,
    rotation: deg(a), attach: null, snapped: target.kind,
  }
}

export function surfaceBelow(item, { cabinets = [], placed = [], countertopThickness = 30 } = {}) {
  const p = { x: num(item.x), y: num(item.y) }
  const table = targetUnder(ceilingTargets(placed, [], item), p)
  const tops = []
  if (table) tops.push(table.top)
  for (const s of surfacesUnder(cabinets, p, countertopThickness)) if (s.surface === 'countertop' || s.surface === 'top') tops.push(s.z)
  return tops.length ? Math.max(...tops) : null
}

export function dropForClearance(item, clearance, below, roomHeight = DEFAULT_ROOM_HEIGHT) {
  const h = itemSize({ snapshot: item?.snapshot }).h
  return Math.max(0, Math.round(num(roomHeight, DEFAULT_ROOM_HEIGHT) - h - (num(below) + num(clearance))))
}

export function fitIntoCabinet(item, cabinets, p, countertopThickness = 30) {
  if (!isFittable(item)) return null
  for (const cab of cabinets || []) {
    const l = toLocal(cab, p)
    if (Math.abs(l.x) > num(cab.width) / 2 || Math.abs(l.y) > num(cab.depth) / 2) continue
    const slot = slotFor(cab, item.snapshot.kind, { countertopThickness })
    if (slot) return fitToSlot(item, cab, slot.slot, countertopThickness)
  }
  return null
}

export function fitToSlot(item, cab, slot, countertopThickness = 30) {
  return resolveFitted({ ...item, attach: { cabinetId: cab.id, slot } }, cab, countertopThickness)
}

export function fittableCabinets(item, cabinets, countertopThickness = 30) {
  if (!isFittable(item)) return []
  return (cabinets || []).flatMap((cab) => applianceSlots(cab, { countertopThickness })
    .filter((s) => s.kinds.includes(item.snapshot.kind))
    .map((s) => ({ cabinetId: cab.id, slot: s.slot })))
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
  ceiling: (item, p, ctx) => snapCeiling(item, p, ctx),
}

export function placeAt(item, p, ctx = {}) {
  const clean = item.fitted ? { ...item, fitted: undefined } : item
  const fitted = fitIntoCabinet(clean, ctx.cabinets, p, ctx.countertopThickness)
  if (fitted) return fitted
  const placer = MOUNT_PLACERS[mountOf(clean)] || MOUNT_PLACERS.floor
  const out = placer(clean, p, ctx)
  return out.attach?.slot ? { ...out, attach: null } : out
}

const newId = () => `pm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

export function pendantRow(item, count, spacing) {
  const n = Math.max(1, Math.min(MAX_SET, Math.round(num(count, 1))))
  const gap = Math.max(0, num(spacing))
  const a = rad(item.rotation)
  const rowId = item.rowId || `row-${newId()}`
  return Array.from({ length: n }, (_, i) => {
    const off = (i - (n - 1) / 2) * gap
    return { ...item, id: i === 0 ? item.id : newId(), rowId, x: num(item.x) + off * Math.cos(a), y: num(item.y) + off * Math.sin(a) }
  })
}

export function rowMembers(items, item) {
  return item?.rowId ? (items || []).filter((m) => m.rowId === item.rowId) : [item]
}

export function chairSet(table, chairModel, { count = 4, clearance = DEFAULT_CHAIR_CLEARANCE } = {}) {
  const n = Math.max(1, Math.min(MAX_SET, Math.round(num(count, 4))))
  const quad = placedFootprint(table)
  const sides = quadEdges(quad).map((seg, k) => ({ seg, len: seg.len, k, c: 0 }))
  const order = [...sides].sort((x, y) => y.len - x.len || x.k - y.k)
  for (let i = 0; i < n; i++) {
    const pick = order.reduce((best, s) => (s.len / (s.c + 1) > best.len / (best.c + 1) + 1e-9 ? s : best))
    pick.c += 1
  }
  const setId = `set-${newId()}`
  const proto = newPlacedModel(chairModel, { x: num(table.x), y: num(table.y) })
  const { d } = itemSize(proto)
  const center = { x: num(table.x), y: num(table.y) }
  const out = []
  for (const s of sides) {
    for (let i = 0; i < s.c; i++) {
      const t = ((i + 0.5) / s.c) * s.len
      const foot = { x: s.seg.a.x + s.seg.u.x * t, y: s.seg.a.y + s.seg.u.y * t }
      let n0 = { x: -s.seg.u.y, y: s.seg.u.x }
      if ((center.x - foot.x) * n0.x + (center.y - foot.y) * n0.y > 0) n0 = { x: -n0.x, y: -n0.y }
      const off = num(clearance) + d / 2
      out.push({
        ...proto, id: newId(), setId, tableId: table.id,
        x: foot.x + n0.x * off, y: foot.y + n0.y * off, z: 0,
        rotation: deg(Math.atan2(n0.x, -n0.y)),
      })
    }
  }
  return out
}

export function newPlacedModel(model, p, ctx = {}) {
  const snapshot = {
    name: model.name, brand: model.brand || '', category: model.category, kind: model.kind || '',
    mount_type: model.mount_type, width_mm: num(model.width_mm), height_mm: num(model.height_mm),
    depth_mm: num(model.depth_mm), file: model.file, thumbnail: model.thumbnail || null,
    unit_price: num(model.unit_price), mount_height_mm: model.mount_height_mm ?? null,
    ...(model.drop_mm != null ? { drop_mm: num(model.drop_mm) } : {}),
    ...(model.lod_file ? { lod_file: model.lod_file } : {}),
    ...(Array.isArray(model.material_slots) && model.material_slots.length ? { material_slots: model.material_slots } : {}),
  }
  const base = {
    id: newId(),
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

export function visiblePlaced(items, { quality = 'standard', share = false, view = null } = {}) {
  return (items || []).filter((it) => {
    if (share && it.hiddenInShare) return false
    if (!share && view && (it.hiddenIn || []).includes(view)) return false
    if (quality === 'low' && isDecor(it.snapshot)) return false
    return true
  })
}
