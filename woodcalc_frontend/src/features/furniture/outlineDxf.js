import { num, writeDxf } from '../kitchen_planner/machining/dxf'
import { parseOutline } from './outline'

export const DXF_OUTLINE_MODES = ['lines', 'polyline']
export const OUTLINE_LAYER = 'OUTLINE'
export const HOLES_LAYER = 'HOLES'

const CIRCLE_TOL = 0.01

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

function mapLoop(loop, map) {
  return loop.map((seg) => {
    const out = { kind: seg.kind, p0: map(seg.p0), p1: map(seg.p1) }
    if (seg.kind === 'arc') Object.assign(out, { c: map(seg.c), r: seg.r, clockwise: seg.clockwise, sweep: seg.sweep })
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

function lineEntities(loop, layer) {
  const circle = circleOf(loop)
  if (circle) return [['CIRCLE', layer, ...point(circle.c), [40, circle.r]]]
  return loop.map((seg) => {
    if (seg.kind === 'line') return ['LINE', layer, ...point(seg.p0), [11, seg.p1[0]], [21, seg.p1[1]], [31, 0]]
    const [from, to] = seg.clockwise ? [seg.p1, seg.p0] : [seg.p0, seg.p1]
    const angle = (p) => degrees(Math.atan2(p[1] - seg.c[1], p[0] - seg.c[0]))
    return ['ARC', layer, ...point(seg.c), [40, seg.r], [50, fine(angle(from))], [51, fine(angle(to))]]
  })
}

function polylineEntities(loop, layer) {
  const vertices = loop.map((seg) => {
    const pairs = ['VERTEX', layer, ...point(seg.p0)]
    if (seg.kind === 'arc') pairs.push([42, fine(Math.tan(seg.sweep / 4))])
    return pairs
  })
  return [['POLYLINE', layer, [66, 1], ...point([0, 0]), [70, 1]], ...vertices, ['SEQEND', layer]]
}

export function outlineEntities(outline, { mode = 'lines', map = (p) => p } = {}) {
  const { contour, holes } = parseOutline(outline)
  const write = mode === 'polyline' ? polylineEntities : lineEntities
  return [
    ...write(mapLoop(contour, map), OUTLINE_LAYER),
    ...holes.flatMap((h) => write(mapLoop(h, map), HOLES_LAYER)),
  ]
}

export function pieceOutlineDxf(piece, { mode = 'lines', id = piece.id } = {}) {
  const frame = pieceFrame(piece)
  const fw = Number(piece.finishedWidth) || 0
  const fh = Number(piece.finishedHeight) || 0
  const [ew, eh] = frame.rotated ? [fh, fw] : [fw, fh]
  const t = frame.trim
  return writeDxf({
    comment: `WoodCalc part ${id || ''} ${piece.length} x ${piece.width} x ${piece.thickness} mm, shaped ${num(fw)} x ${num(fh)}, grain ${piece.grainDirection || 'none'}, trim ${num(t)}`,
    extMin: [t, t, 0],
    extMax: [t + ew, t + eh, piece.thickness],
    entities: outlineEntities(piece.outline, { mode, map: frame.map }),
  })
}
