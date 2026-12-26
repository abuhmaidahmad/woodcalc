// Where the 3D camera starts: the side of the room from which the walls hide the
// fewest cabinets. All coordinates are in one plan unit (mm).

// Plan directions from the room towards the camera, the usual front view first.
const DIRECTIONS = [
  [0.38, 1], [-0.38, 1], [1, 0.38], [-1, 0.38], [1, -0.38], [-1, -0.38], [0.38, -1], [-0.38, -1],
]

function segmentsCross([ax, ay], [bx, by], [cx, cy], [dx, dy]) {
  const side = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px))
  return side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) &&
    side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by)
}

// walls: [[x1, y1], [x2, y2]][]; cabinets: planner cabinets; distance: camera to
// centre. Keeps the front view unless walls hide more than half of the kitchen
// from it and another side sees clearly more.
export function chooseViewDirection(walls, cabinets, center, distance) {
  const front = DIRECTIONS[0]
  if (!walls?.length || !cabinets?.length) return front
  const points = cabinets.map(c => [c.x + c.width / 2, c.y + c.depth / 2])
  const hidden = ([dx, dy]) => {
    const len = Math.hypot(dx, dy)
    const camera = [center[0] + (dx / len) * distance, center[1] + (dy / len) * distance]
    return points.filter(p => walls.some(([a, b]) => segmentsCross(camera, p, a, b))).length / points.length
  }
  const frontHidden = hidden(front)
  if (frontHidden <= 0.5) return front
  let best = front, bestHidden = frontHidden
  for (const d of DIRECTIONS) {
    const h = hidden(d)
    if (h < bestHidden) { best = d; bestHidden = h }
  }
  return bestHidden <= frontHidden - 0.25 ? best : front
}
