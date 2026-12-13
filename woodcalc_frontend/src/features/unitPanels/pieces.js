import { inside, measure, parseOutline } from '../furniture/outline'
import { grooveTotals, partGrooves } from '../furniture/features'
import { isIrregularOutline } from '../furniture/furniturePieces'
import { asciiIdPart } from '../kitchen_planner/machining/pieces'
import { partToFace } from './faceMap'
import { r2 } from './panelOverrides'
import { kitchenUnitPanels } from './kitchenPanels'
import { closetUnitPanels } from './closetPanels'
import { unitOverrideState, closetUnits } from './sync'

const INWARD = { LEFT: [1, 0], RIGHT: [-1, 0], FRONT: [0, 1], BACK: [0, -1] }
const fmtPt = (p) => `(${r2(p[0])}, ${r2(p[1])})`

function opPoints(op) {
  if (op.type === 'HOLE') return [[op.x, op.y]]
  if (op.type === 'GROOVE') {
    const dx = op.x2 - op.x
    const dy = op.y2 - op.y
    const n = Math.hypot(dx, dy) || 1
    return [[op.x + dx / n, op.y + dy / n], [op.x2 - dx / n, op.y2 - dy / n]]
  }
  const [ix, iy] = INWARD[op.face] || [0, 0]
  return [[op.x + ix, op.y + iy]]
}

export function opsOutsideShape(part, faceMap, outline) {
  if (!part?.machining_ops?.length) return []
  const { contour, holes } = parseOutline(outline)
  const toFace = partToFace(faceMap.map, faceMap.length, faceMap.width)
  const clear = (p) => inside(contour, p) && !holes.some((h) => inside(h, p))
  return part.machining_ops.flatMap((op) => {
    const bad = opPoints(op).map(toFace).find((p) => !clear(p))
    if (!bad) return []
    const what = op.type === 'HOLE' ? 'hole' : op.type === 'GROOVE' ? 'groove' : 'edge hole'
    return [`${part.id}: the ${op.rule || 'machining'} ${what} at ${fmtPt([op.x, op.y])} is outside the edited outline; change the edit or move the panel`]
  })
}

export function shapeMetrics(override) {
  const m = measure(override.outline)
  const irregular = isIrregularOutline(override.outline, override.size.width, override.size.height)
  const totals = grooveTotals(partGrooves({ outline: override.outline, features: override.features, thickness: override.thickness }).resolved)
  return {
    irregular,
    areaM2: m.area_mm2 / 1e6,
    cutLength: irregular ? m.perimeter_mm + m.holes_perimeter_mm : m.holes_perimeter_mm,
    grooveCount: totals.count,
    grooveLength: r2(totals.length),
  }
}

export function shapePiece(piece, panel, override, { trimAllowance = 0 } = {}) {
  const metrics = shapeMetrics(override)
  const trim = metrics.irregular ? Number(trimAllowance) || 0 : 0
  const faceMap = { map: panel.map, length: panel.length, width: panel.width }
  const grooves = partGrooves({ outline: override.outline, features: override.features, thickness: override.thickness })
  return {
    ...piece,
    length: r2(panel.length + 2 * trim),
    width: r2(panel.width + 2 * trim),
    irregular: true,
    grainLocked: true,
    customized: true,
    trim,
    grainDirection: 'none',
    finishedWidth: panel.size.width,
    finishedHeight: panel.size.height,
    outline: override.outline,
    features: override.features,
    faceMap,
    role: panel.role,
    grooveCount: metrics.grooveCount,
    grooveLength: metrics.grooveLength,
    shapedAreaM2: metrics.areaM2,
    cutLength: r2(metrics.cutLength),
    errors: [...piece.errors, ...opsOutsideShape(piece.part, faceMap, override.outline), ...(grooves.error ? [grooves.error.message] : [])],
  }
}

function issueText(issue) {
  return issue.code === 'missing' ? issue.message : `${issue.message} The edit was drawn for ${r2(issue.drawn.width)} x ${r2(issue.drawn.height)} mm and is kept but not applied.`
}

export function applyUnitOverrides(pieces, state, panels, findPiece, options) {
  if (!Object.keys(state.applied).length && !state.issues.length) return pieces
  const byRole = new Map(panels.map((p) => [p.role, p]))
  const out = pieces.map((piece) => {
    const role = findPiece(piece)
    const ov = role && state.applied[role]
    return ov ? shapePiece(piece, byRole.get(role), ov, options) : piece
  })
  state.issues.forEach((issue) => {
    const idx = out.findIndex((p) => findPiece(p) === issue.role)
    const at = idx >= 0 ? idx : 0
    if (out[at]) out[at] = { ...out[at], errors: [...out[at].errors, issueText(issue)] }
  })
  return out
}

export function kitchenOverridePieces(cab, pieces, options = {}) {
  if (!cab?.panelOverrides || !pieces.length) return pieces
  const panels = kitchenUnitPanels(cab)
  const state = unitOverrideState(cab, panels)
  const flat = panels.length === 1 && panels[0].role === 'panel'
  const find = flat ? (p) => (p.code === pieces[0].code ? 'panel' : null) : (p) => p.part?.id || null
  return applyUnitOverrides(pieces, state, panels, find, options)
}

const groupOf = (section) => (section === 'ALL' ? '00' : asciiIdPart(section, '00'))

function closetFinder(label) {
  return (piece) => {
    const badge = String(piece.badge)
    if (label == null) return `${badge === '00' ? 'ALL' : badge}/${piece.code}`
    const unitGroup = groupOf(label)
    if (badge === unitGroup) return `ALL/${piece.code}`
    return badge.startsWith(unitGroup) ? `${badge.slice(unitGroup.length)}/${piece.code}` : null
  }
}

export function wardrobeOverridePieces(design, std, pieces, labelOf, options = {}) {
  const units = closetUnits(design)
  if (!units) {
    if (!design?.panelOverrides) return pieces
    const panels = closetUnitPanels(design, std)
    return applyUnitOverrides(pieces, unitOverrideState(design, panels), panels, closetFinder(null), options)
  }
  let out = pieces
  units.forEach((u, i) => {
    if (u.kind !== 'wardrobe' || !u.panelOverrides) return
    const panels = closetUnitPanels(u.design, std)
    out = applyUnitOverrides(out, unitOverrideState(u, panels), panels, closetFinder(labelOf(u, i)), options)
  })
  return out
}
