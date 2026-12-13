import { num, opEntities, writeDxf } from '../kitchen_planner/machining/dxf'
import { faceToPart, isMirrored } from '../unitPanels/faceMap'
import { parseOutline } from './outline'
import { grooveLength, partGrooves } from './features'
import { getCncCutTool } from '../../api/companySettings'

export const DXF_OUTLINE_MODES = ['lines', 'polyline']
export const OUTLINE_LAYER = 'OUTLINE'
export const HOLES_LAYER = 'HOLES'
export const DEFAULT_CUT_TOOL = { diameter: 6, name: '' }

const CIRCLE_TOL = 0.01
const PROFILE_LAYER = { v: 'VGROOVE', flat: 'FLATGROOVE', round: 'ROUNDGROOVE' }
const PROFILE_NAME = { v: 'V', flat: 'flat', round: 'round' }

const tag = (v) => num(v).replace('.', '_').replace('-', 'M')
const r2 = (v) => Math.round(v * 100) / 100

const fine = (v) => String(Math.round(v * 1e6) / 1e6).replace(/^-0$/, '0')

const degrees = (rad) => {
  const d = ((rad * 180) / Math.PI) % 360
  return d < 0 ? d + 360 : d
}

export function pieceFrame(piece) {
  const t = Number(piece.trim) || 0
  const fw = Number(piece.finishedWidth) || 0
  if (piece.grainDirection === 'height') return { trim: t, rotated: true, map: ([x, y]) => [y + t, fw - x + t] }
  return { trim: t, rotated: false, map: ([x, y]) => [x + t, y + t] }
}

function mapLoop(loop, map, mirrored = false) {
  return loop.map((seg) => {
    const out = { kind: seg.kind, p0: map(seg.p0), p1: map(seg.p1) }
    if (seg.kind === 'arc') Object.assign(out, { c: map(seg.c), r: seg.r, clockwise: mirrored ? !seg.clockwise : seg.clockwise, sweep: mirrored ? -seg.sweep : seg.sweep })
    return out
  })
}

function circleOf(loop) {
  if (loop.length !== 2 || loop.some((s) => s.kind !== 'arc')) return null
  const [a, b] = loop
  if (Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]) > CIRCLE_TOL || Math.abs(a.r - b.r) > CIRCLE_TOL) return null
  if (Math.abs(Math.abs(a.sweep + b.sweep) - 2 * Math.PI) > 1e-6) return null
  return { c: a.c, r: (a.r + b.r) / 2 }
}

const point = (p) => [[10, p[0]], [20, p[1]], [30, 0]]

function segmentEntity(seg, layer) {
  if (seg.kind === 'line') return ['LINE', layer, ...point(seg.p0), [11, seg.p1[0]], [21, seg.p1[1]], [31, 0]]
  const [from, to] = seg.clockwise ? [seg.p1, seg.p0] : [seg.p0, seg.p1]
  const angle = (p) => degrees(Math.atan2(p[1] - seg.c[1], p[0] - seg.c[0]))
  return ['ARC', layer, ...point(seg.c), [40, seg.r], [50, fine(angle(from))], [51, fine(angle(to))]]
}

function lineEntities(loop, layer) {
  const circle = circleOf(loop)
  if (circle) return [['CIRCLE', layer, ...point(circle.c), [40, circle.r]]]
  return loop.map((seg) => segmentEntity(seg, layer))
}

function polylineEntities(loop, layer) {
  const vertices = loop.map((seg) => {
    const pairs = ['VERTEX', layer, ...point(seg.p0)]
    if (seg.kind === 'arc') pairs.push([42, fine(Math.tan(seg.sweep / 4))])
    return pairs
  })
  return [['POLYLINE', layer, [66, 1], ...point([0, 0]), [70, 1]], ...vertices, ['SEQEND', layer]]
}

export function toolTag(tool = DEFAULT_CUT_TOOL) {
  const name = String(tool?.name || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return name || `D${tag(Number(tool?.diameter) || DEFAULT_CUT_TOOL.diameter)}`
}

export function cutLayers(tool, depth) {
  const suffix = depth == null ? '' : `_${toolTag(tool)}_Z${tag(depth)}`
  return { outline: `${OUTLINE_LAYER}${suffix}`, holes: `${HOLES_LAYER}${suffix}` }
}

export function outlineEntities(outline, { mode = 'lines', map = (p) => p, layers = cutLayers(), mirrored = false } = {}) {
  const { contour, holes } = parseOutline(outline)
  const write = mode === 'polyline' ? polylineEntities : lineEntities
  return [
    ...write(mapLoop(contour, map, mirrored), layers.outline),
    ...holes.flatMap((h) => write(mapLoop(h, map, mirrored), layers.holes)),
  ]
}

export function cutTable(outline, tool, depth) {
  const { contour, holes } = parseOutline(outline)
  const layers = cutLayers(tool, depth)
  const diameter = Number(tool?.diameter) || DEFAULT_CUT_TOOL.diameter
  const loopLength = (loop) => loop.reduce((s, seg) => s + seg.length, 0)
  const row = (layer, loops) => ({
    layer, profile: 'cut', angle: null, toolWidth: diameter, bit: tool?.name || '', depth: Number(depth), cutWidth: diameter,
    face: 'through', count: loops.length, length: r2(loops.reduce((s, l) => s + loopLength(l), 0)),
  })
  return [row(layers.outline, [contour]), ...(holes.length ? [row(layers.holes, holes)] : [])]
}

export function grooveLayer(feature) {
  const size = feature.profile === 'v' ? tag(feature.angle) : tag(feature.width)
  const layer = `${PROFILE_LAYER[feature.profile]}_${size}_${tag(feature.depth)}`
  return feature.face === 'back' ? `${layer}_BACK` : layer
}

export function grooveTable(resolved) {
  const rows = new Map()
  resolved.forEach((r) => {
    const f = r.feature
    const layer = grooveLayer(f)
    const row = rows.get(layer) || {
      layer,
      profile: f.profile,
      angle: f.profile === 'v' ? f.angle : null,
      toolWidth: f.profile === 'v' ? null : f.width,
      bits: [],
      depth: f.depth,
      cutWidth: r2(r.cutWidth),
      face: f.face,
      count: 0,
      length: 0,
    }
    if (f.bit && !row.bits.includes(f.bit)) row.bits.push(f.bit)
    row.count += r.grooves.length
    row.length = r2(row.length + grooveLength(r))
    rows.set(layer, row)
  })
  return [...rows.values()].map(({ bits, ...row }) => ({ ...row, bit: bits.join(' / ') }))
}

export function grooveNotes(table) {
  if (!table.length) return []
  return [
    'TOOLS: layer | tool | bit | depth mm | cut width mm | face | count | length mm',
    ...table.map((t) => [
      t.layer,
      t.profile === 'v' ? `V ${num(t.angle)} deg` : t.profile === 'cut' ? `cutter ${num(t.toolWidth)} mm` : `${PROFILE_NAME[t.profile]} ${num(t.toolWidth)} mm`,
      t.bit || '-',
      num(t.depth),
      num(t.cutWidth),
      t.face,
      t.count,
      num(t.length),
    ].join(' | ')),
  ]
}

function openPolyline(segs, layer) {
  const vertices = segs.map((seg) => {
    const pairs = ['VERTEX', layer, ...point(seg.p0)]
    if (seg.kind === 'arc') pairs.push([42, fine(Math.tan(seg.sweep / 4))])
    return pairs
  })
  vertices.push(['VERTEX', layer, ...point(segs[segs.length - 1].p1)])
  return [['POLYLINE', layer, [66, 1], ...point([0, 0]), [70, 0]], ...vertices, ['SEQEND', layer]]
}

function openLines(segs, layer) {
  return segs.map((seg) => segmentEntity(seg, layer))
}

export function grooveEntities(resolved, { mode = 'lines', map = (p) => p, mirrored = false } = {}) {
  const write = mode === 'polyline' ? openPolyline : openLines
  return resolved.flatMap((r) => {
    const layer = grooveLayer(r.feature)
    return r.grooves.flatMap((g) => g.pieces.flatMap((segs) => write(mapLoop(segs, map, mirrored), layer)))
  })
}

export function pieceOutlineDxf(piece, { mode = 'lines', id = piece.id, tool = getCncCutTool() } = {}) {
  if (piece.faceMap) return faceMappedDxf(piece, { mode, id, tool })
  const frame = pieceFrame(piece)
  const fw = Number(piece.finishedWidth) || 0
  const fh = Number(piece.finishedHeight) || 0
  const [ew, eh] = frame.rotated ? [fh, fw] : [fw, fh]
  const t = frame.trim
  const grooves = partGrooves(piece).resolved
  return writeDxf({
    comment: `WoodCalc part ${id || ''} ${piece.length} x ${piece.width} x ${piece.thickness} mm, shaped ${num(fw)} x ${num(fh)}, grain ${piece.grainDirection || 'none'}, trim ${num(t)}`,
    extMin: [t, t, 0],
    extMax: [t + ew, t + eh, piece.thickness],
    notes: grooveNotes([...cutTable(piece.outline, tool, piece.thickness), ...grooveTable(grooves)]),
    entities: [...outlineEntities(piece.outline, { mode, map: frame.map, layers: cutLayers(tool, piece.thickness) }), ...grooveEntities(grooves, { mode, map: frame.map })],
  })
}

export function faceMappedDxf(piece, { mode = 'lines', id = piece.id, tool = getCncCutTool() } = {}) {
  const { map, length, width } = piece.faceMap
  const t = Number(piece.trim) || 0
  const toPart = faceToPart(map, length, width)
  const place = (p) => {
    const [x, y] = toPart(p)
    return [x + t, y + t]
  }
  const mirrored = isMirrored(map)
  const grooves = partGrooves(piece).resolved
  const ops = piece.part?.machining_ops || []
  return writeDxf({
    comment: `WoodCalc part ${id || ''} ${piece.length} x ${piece.width} x ${piece.thickness} mm, shaped ${num(length)} x ${num(width)}, drawn on the TOP face, show face ${piece.part?.visibleFace || 'TOP'}, trim ${num(t)}`,
    extMin: [t, t, 0],
    extMax: [t + length, t + width, piece.thickness],
    notes: grooveNotes([...cutTable(piece.outline, tool, piece.thickness), ...grooveTable(grooves)]),
    entities: [
      ...outlineEntities(piece.outline, { mode, map: place, mirrored, layers: cutLayers(tool, piece.thickness) }),
      ...grooveEntities(grooves, { mode, map: place, mirrored }),
      ...opEntities(ops, t),
    ],
  })
}
