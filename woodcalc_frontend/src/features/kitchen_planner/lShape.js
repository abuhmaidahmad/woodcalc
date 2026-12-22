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

// The corner door gap, mm.
export const L_DOOR_GAP = 3

// Each arm's door width, mm: the arm's length less the other arm's depth, the
// side panel (panelT) and the door gap. 900 corner, 590 arms: 289 and 289.
// The cut list and the 3D view both size the doors from this.
export function lShapeDoorWidths(cab, panelT = 18) {
  const leg = lShapeLeg(cab)
  const round2 = (n) => Math.round(n * 100) / 100
  return [
    round2((Number(cab.width) || 0) - leg - panelT - L_DOOR_GAP),
    round2((Number(cab.depth) || 0) - leg - panelT - L_DOOR_GAP),
  ]
}

export function lShapeOutline(W, D, leg, side) {
  const pts = [[0, 0], [W, 0], [W, leg], [leg, leg], [leg, D], [0, D]]
  return side === 'right' ? pts.map(([x, y]) => [W - x, y]).reverse() : pts
}
