// A blind corner's hidden section: 650 mm unless the cabinet sets its own
// blindWidth. Every place that sizes or draws the blind section reads it from
// here (formula engine, elevations, the 2D and 3D views, corner fittings), so
// the cut list and the drawings always agree.
export const BLIND_PANEL_WIDTH = 650 // mm, the default
export const BLIND_FILLER_WIDTH = 150 // mm, front-material fascia beside the door

export function blindPanelWidth(cab) {
  const w = Number(cab?.blindWidth)
  return w > 0 ? w : BLIND_PANEL_WIDTH
}

// Which side the blind section is on; the door is on the other side.
export function blindSideOf(cab) {
  return cab?.blindSide === 'right' ? 'right' : 'left'
}
