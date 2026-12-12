export const L_LEG_DEPTH = 560

export function isLShape(cab) {
  return !!cab && cab.subtype === 'L-Shape'
}

export function lShapeSide(cab) {
  return cab && cab.blindSide === 'right' ? 'right' : 'left'
}

export function lShapeLeg(cab) {
  const W = Number(cab.width) || 0
  const D = Number(cab.depth) || 0
  const want = Number(cab.legDepth) > 0 ? Number(cab.legDepth) : L_LEG_DEPTH
  const max = Math.max(100, Math.min(W, D) - 150)
  return Math.max(100, Math.min(want, max))
}

export function lShapeOutline(W, D, leg, side) {
  const pts = [[0, 0], [W, 0], [W, leg], [leg, leg], [leg, D], [0, D]]
  return side === 'right' ? pts.map(([x, y]) => [W - x, y]).reverse() : pts
}
