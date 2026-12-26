// Converts raw DXF parse output (blocks + inserts) into a structured layout
// summary (cabinets, walls, openings, appliances) ready for the preview and
// for the POST body sent to the backend import endpoint.
//
// All dimensions in mm, world coordinates from the DXF.

// ── Layer → category ──────────────────────────────────────────────────────

const LAYER_CAT = {
  '3D-BASE CABINETS':          'base',
  '3D-WALL CABINETS':          'wall',
  '3D-TALL CABINETS':          'tall',
  '3D-COUNTERTOPS':            'worktop',
  '3D-TOE KICKS':              'plinth',
  '3D-WALL - CONSTRUCTION LINES': 'wall_line',
  '3D-OPENINGS - OBSTACLES':   'opening',
  '3D-SINKS':                  'appliance',
  '3D-DISHWASHERS':            'appliance',
  '3D-REFRIGERATORS':          'appliance',
  '3D-OTHER':                  'decor',
  '3D-FLOOR DECORATIONS':      'decor',
  '3D-LIGHTINGS':              'decor',
  '3D-FLOOR MOUNTED ITEMS':    'decor',
  '3D-TILES':                  'decor',
}

// ── Default code → WoodCalc type mapping ──────────────────────────────────
// Keys are prefix patterns matched against the DXF code (longest match wins).

export const DEFAULT_CODE_MAPS = [
  { prefix: 'BFC',    category: 'corner',       subtype: 'L-Shape',     note: 'corner' },
  { prefix: 'BF',     category: 'base',         subtype: 'Standard' },
  { prefix: 'BP',     category: 'base',         subtype: 'Drawers' },
  { prefix: 'BO',     category: 'base',         subtype: 'Hob + Oven' },
  { prefix: 'TAS',    category: 'tall',         subtype: 'Standard' },
  { prefix: 'WE',     category: 'wall',         subtype: 'Standard' },
  { prefix: 'WM',     category: 'wall',         subtype: 'Standard' },
  { prefix: 'WTESP',  category: 'accessories',  subtype: 'Side Panel' },
  { prefix: 'SINK',   category: 'base',         subtype: 'Sink' },
  { prefix: 'WT',     category: null,           subtype: null },
  { prefix: 'PLS',    category: null,           subtype: null },
  { prefix: 'WALL',   category: null,           subtype: null },
  { prefix: 'WIN',    category: null,           subtype: null },
  { prefix: 'DOOR',   category: null,           subtype: null },
]

export function mapCode(code, companyMaps) {
  const all = [...(companyMaps || []), ...DEFAULT_CODE_MAPS]
  for (const m of all) {
    if (code.startsWith(m.prefix)) return m
  }
  return null
}

// ── Utilities ─────────────────────────────────────────────────────────────

export function extractCode(blockName) {
  return blockName.replace(/-\d+$/, '')
}

function categoryFromLayers(meshes) {
  const counts = {}
  for (const m of meshes) {
    const cat = LAYER_CAT[m.layer]
    if (cat) counts[cat] = (counts[cat] || 0) + 1
  }
  if (!Object.keys(counts).length) return 'unknown'
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
}

// Apply INSERT transform to a block-local bbox, returning world-space bbox.
// Rotation is around Z axis (degrees). Scale then rotate then translate.
function transformBbox(bbox, ins) {
  const { minX, maxX, minY, maxY, minZ, maxZ } = bbox
  const cosR = Math.cos((ins.rot || 0) * Math.PI / 180)
  const sinR = Math.sin((ins.rot || 0) * Math.PI / 180)
  const sx = ins.sx || 1, sy = ins.sy || 1, sz = ins.sz || 1
  const tx = ins.x || 0, ty = ins.y || 0, tz = ins.z || 0

  let wx0 = Infinity, wx1 = -Infinity
  let wy0 = Infinity, wy1 = -Infinity
  let wz0 = Infinity, wz1 = -Infinity

  for (const lx of [minX, maxX]) {
    for (const ly of [minY, maxY]) {
      for (const lz of [minZ, maxZ]) {
        const sx2 = lx * sx, sy2 = ly * sy, sz2 = lz * sz
        const wx = sx2 * cosR - sy2 * sinR + tx
        const wy = sx2 * sinR + sy2 * cosR + ty
        const wz = sz2 + tz
        if (wx < wx0) wx0 = wx
        if (wx > wx1) wx1 = wx
        if (wy < wy0) wy0 = wy
        if (wy > wy1) wy1 = wy
        if (wz < wz0) wz0 = wz
        if (wz > wz1) wz1 = wz
      }
    }
  }

  return { minX: wx0, maxX: wx1, minY: wy0, maxY: wy1, minZ: wz0, maxZ: wz1 }
}

function bboxDims(bb) {
  return { dx: bb.maxX - bb.minX, dy: bb.maxY - bb.minY, dz: bb.maxZ - bb.minZ }
}

function minDim(bb) {
  const { dx, dy, dz } = bboxDims(bb)
  return Math.min(dx, dy, dz)
}

function unionBbox(bboxes) {
  let minX = Infinity, maxX = -Infinity
  let minY = Infinity, maxY = -Infinity
  let minZ = Infinity, maxZ = -Infinity
  for (const bb of bboxes) {
    if (bb.minX < minX) minX = bb.minX
    if (bb.maxX > maxX) maxX = bb.maxX
    if (bb.minY < minY) minY = bb.minY
    if (bb.maxY > maxY) maxY = bb.maxY
    if (bb.minZ < minZ) minZ = bb.minZ
    if (bb.maxZ > maxZ) maxZ = bb.maxZ
  }
  return { minX, maxX, minY, maxY, minZ, maxZ }
}

// ── Panel classification ──────────────────────────────────────────────────
// In a 2020 export every board is its own mesh, so a mesh's thinnest dimension
// says what it is. Only meshes with a known panel thickness count as panels;
// anything else is appliance / handle / trim geometry ("other") and is kept out
// of the carcass bbox, facing, fronts, drawers, shelves and glass.
// See docs/2020-dxf-import-fixes.md.

export const PANEL_THICKNESS = {
  front:   { t: 19, tol: 1.5 },
  carcass: { t: 16, tol: 1 },
  back:    { t: 13, tol: 1 },   // backs and drawer-box bottoms
  glass:   { t: 3,  tol: 0.5 },
}

const MIN_MESH_THICK     = 1    // thinner = a 2D surface, not a board → ignored
const APPLIANCE_ZONE_MIN = 100  // "other" mesh with every dim ≥ this = appliance body
const GLASS_MIN_SIZE     = 200  // glass pane: both face dims at least this
const GLASS_MAX_BEHIND   = 30   // glass sits at most this far behind the front
const STRIP_MAX_H        = 60   // front piece this low = handle/profile strip
const STRIP_MERGE_GAP    = 1    // strip merges into a main panel it touches
const SPAN_TOL           = 2    // same horizontal span tolerance
const WALL_CHECK_DIST    = 400  // back of a carcass is within this of its wall
const FIXED_SHELF_RATIO  = 0.95 // shelf depth ≥ 95 % of bottom depth = fixed shelf
const FIXED_PANEL_MAX_H  = 200  // oven units: front without drawer box below this = fixed panel
const DRAWER_SIDE_SHORT  = 20   // drawer-box side is at least this shorter than the carcass

const AXES = ['X', 'Y', 'Z']
const OPPOSITE = { minX: 'maxX', maxX: 'minX', minY: 'maxY', maxY: 'minY' }

// Planner rotation from which face the fronts appear on.
// rotation 0 = facing +Y (south), 90 = facing -X (west),
// 180 = facing -Y (north), 270 = facing +X (east).
const FACE_TO_ROTATION = { maxY: 0, minY: 180, maxX: 270, minX: 90 }

const faceAxis  = face => face.slice(3)                 // 'minX' → 'X'
const alongAxis = axis => (axis === 'X' ? 'Y' : 'X')    // horizontal axis in the face plane
const extent    = (bb, axis) => bb['max' + axis] - bb['min' + axis]
const midOf     = (bb, axis) => (bb['min' + axis] + bb['max' + axis]) / 2

function classifyMesh(bb) {
  const d = [bb.maxX - bb.minX, bb.maxY - bb.minY, bb.maxZ - bb.minZ]
  let ai = 0
  if (d[1] < d[ai]) ai = 1
  if (d[2] < d[ai]) ai = 2
  const t = d[ai], axis = AXES[ai]
  if (t < MIN_MESH_THICK) return { cls: 'junk', axis, t }
  for (const cls of ['front', 'carcass', 'back', 'glass']) {
    const spec = PANEL_THICKNESS[cls]
    if (Math.abs(t - spec.t) <= spec.tol) return { cls, axis, t }
  }
  return { cls: 'other', axis, t }
}

function containsBbox(outer, inner, tol = 2) {
  return inner.minX >= outer.minX - tol && inner.maxX <= outer.maxX + tol &&
         inner.minY >= outer.minY - tol && inner.maxY <= outer.maxY + tol &&
         inner.minZ >= outer.minZ - tol && inner.maxZ <= outer.maxZ + tol
}

// ── Walls behind a carcass side ───────────────────────────────────────────

function isHorizontalWall(w) {
  return Math.abs(w.to[0] - w.from[0]) >= Math.abs(w.to[1] - w.from[1])
}

// Nearest wall behind `side` of bbox (side = the carcass side that would be the
// back). Distance is measured from that side to the wall's inner face. The
// cabinet must overlap the wall along its length.
function wallBehind(bb, side, walls) {
  const axis = faceAxis(side)
  const along = alongAxis(axis)
  const ai = axis === 'X' ? 0 : 1, bi = 1 - ai
  let best = null
  for (const w of walls) {
    if ((isHorizontalWall(w) ? 'Y' : 'X') !== axis) continue
    const cross = (w.from[ai] + w.to[ai]) / 2
    const wLo = Math.min(w.from[bi], w.to[bi]), wHi = Math.max(w.from[bi], w.to[bi])
    if (bb['max' + along] < wLo - 50 || bb['min' + along] > wHi + 50) continue
    const half = (w.thickness || 0) / 2
    let dist
    if (side.startsWith('max')) {
      if (cross < midOf(bb, axis)) continue
      dist = Math.abs((cross - half) - bb['max' + axis])
    } else {
      if (cross > midOf(bb, axis)) continue
      dist = Math.abs(bb['min' + axis] - (cross + half))
    }
    if (!best || dist < best.dist) best = { wall: w, dist }
  }
  return best
}

// Wall within WALL_CHECK_DIST behind any side → the facing that implies.
function facingFromWalls(bb, walls) {
  let hit = null
  for (const side of ['minX', 'maxX', 'minY', 'maxY']) {
    const r = wallBehind(bb, side, walls)
    if (r && r.dist <= WALL_CHECK_DIST && (!hit || r.dist < hit.dist)) hit = { ...r, side }
  }
  return hit ? { facing: OPPOSITE[hit.side], wall: hit.wall, dist: hit.dist } : null
}

// ── Fronts ────────────────────────────────────────────────────────────────

// Which outer face of the unit a vertical front mesh is on.
function frontFace(m, unitBb) {
  const axis = m.axis
  return (midOf(m.wbbox, axis) < midOf(unitBb, axis) ? 'min' : 'max') + axis
}

function frontArea(m) {
  const along = alongAxis(m.axis)
  return extent(m.wbbox, along) * extent(m.wbbox, 'Z')
}

// Merge handle/profile strips (≤ STRIP_MAX_H high) into the main panel they
// touch with the same horizontal span. Two main panels are never merged: the
// 2 mm gap between stacked drawer fronts must keep them apart.
function mergeFronts(fronts, face) {
  const along = alongAxis(faceAxis(face))
  const h = m => m.wbbox.maxZ - m.wbbox.minZ
  const sameSpan = (a, b) =>
    Math.abs(a['min' + along] - b['min' + along]) <= SPAN_TOL &&
    Math.abs(a['max' + along] - b['max' + along]) <= SPAN_TOL

  const mains = fronts.filter(m => h(m) > STRIP_MAX_H)
    .map(m => ({ wbbox: { ...m.wbbox }, main: m.wbbox, parts: [m], face }))
  const out = [...mains]
  for (const s of fronts.filter(m => h(m) <= STRIP_MAX_H)) {
    let best = null, bestGap = Infinity
    for (const g of mains) {
      if (!sameSpan(g.main, s.wbbox)) continue
      const gap = Math.max(s.wbbox.minZ - g.main.maxZ, g.main.minZ - s.wbbox.maxZ)
      if (gap <= STRIP_MERGE_GAP && gap < bestGap) { best = g; bestGap = gap }
    }
    if (best) {
      best.parts.push(s)
      best.wbbox = unionBbox(best.parts.map(p => p.wbbox))
    } else {
      out.push({ wbbox: { ...s.wbbox }, main: s.wbbox, parts: [s], face })
    }
  }
  return out.sort((a, b) => a.wbbox.minZ - b.wbbox.minZ)
}

// A drawer has a box behind the front: a horizontal 13 mm bottom inside the
// carcass within the front's z-range, and a 16 mm box side (parallel to the
// carcass sides) shorter than the carcass depth.
function hasDrawerBox(front, panels, carcBb) {
  const depthAxis = faceAxis(front.face)
  const widthAxis = alongAxis(depthAxis)
  const D = extent(carcBb, depthAxis)
  const fz0 = front.wbbox.minZ, fz1 = front.wbbox.maxZ
  const inRange = bb => { const z = midOf(bb, 'Z'); return z >= fz0 && z <= fz1 }

  const bottom = panels.some(p =>
    p.cls === 'back' && p.axis === 'Z' &&
    containsBbox(carcBb, p.wbbox) && inRange(p.wbbox))
  if (!bottom) return false

  return panels.some(p =>
    p.cls === 'carcass' && p.axis === widthAxis &&
    extent(p.wbbox, depthAxis) < D - DRAWER_SIDE_SHORT &&
    containsBbox(carcBb, p.wbbox) && inRange(p.wbbox))
}

// Glass: 3 mm pane parallel to the front, ≥ 200 × 200, within 30 mm behind
// it and inside its outline.
function hasGlass(front, glassParts) {
  const n = faceAxis(front.face), along = alongAxis(n)
  const fb = front.wbbox
  const atMin = front.face.startsWith('min')
  for (const g of glassParts) {
    if (g.axis !== n) continue
    const gb = g.wbbox
    if (extent(gb, along) < GLASS_MIN_SIZE || extent(gb, 'Z') < GLASS_MIN_SIZE) continue
    const behind = atMin
      ? gb['min' + n] >= fb['min' + n] - 0.5 && gb['max' + n] <= fb['max' + n] + GLASS_MAX_BEHIND
      : gb['max' + n] <= fb['max' + n] + 0.5 && gb['min' + n] >= fb['min' + n] - GLASS_MAX_BEHIND
    if (!behind) continue
    if (gb['min' + along] < fb['min' + along] - 2 || gb['max' + along] > fb['max' + along] + 2) continue
    if (gb.minZ < fb.minZ - 2 || gb.maxZ > fb.maxZ + 2) continue
    return true
  }
  return false
}

// Shelves: horizontal 16 mm panels strictly between bottom and top. Depth
// ≥ 95 % of the bottom panel's depth = fixed shelf, shallower = adjustable.
// Corner units: shelves are L/square, depth means nothing → all adjustable.
function countShelves(parts, carcBb, depthAxis, corner) {
  const horiz = parts.filter(p => p.cls === 'carcass' && p.axis === 'Z')
  const bottoms = horiz.filter(p => p.wbbox.minZ <= carcBb.minZ + 2)
    .sort((a, b) => extent(b.wbbox, 'X') * extent(b.wbbox, 'Y') - extent(a.wbbox, 'X') * extent(a.wbbox, 'Y'))
  const bottomDepth = bottoms.length ? extent(bottoms[0].wbbox, depthAxis) : extent(carcBb, depthAxis)
  const widthAxis = alongAxis(depthAxis)

  let adjustable = 0, fixed = 0
  for (const p of horiz) {
    const bb = p.wbbox
    if (bb.minZ <= carcBb.minZ + 2 || bb.maxZ >= carcBb.maxZ - 2) continue  // bottom / top / rails
    if (extent(bb, depthAxis) < 150 || extent(bb, widthAxis) < 150) continue  // rails, strips
    if (!corner && extent(bb, depthAxis) >= FIXED_SHELF_RATIO * bottomDepth) fixed++
    else adjustable++
  }
  return { adjustable, fixed }
}

function isOvenUnit(code, mapping) {
  return mapping?.subtype === 'Hob + Oven' || /^TAS.*-OV/.test(code) || /^BO/.test(code)
}

// ── Cabinet analysis ──────────────────────────────────────────────────────

function analyzeWtesp(validWorld, code, blockName, blockBbox) {
  const { dx, dy, dz } = bboxDims(blockBbox)
  const t = Math.min(dx, dy, dz)
  let panelKind, W, D, H = Math.round(dz), rotation = 0
  if (t >= 100) {
    panelKind = 'bulkhead'
    W = Math.round(Math.max(dx, dy)); D = Math.round(Math.min(dx, dy))
  } else if (t === dz) {
    panelKind = 'shelf'
    W = Math.round(Math.max(dx, dy)); D = Math.round(Math.min(dx, dy))
  } else {
    panelKind = 'side_panel'
    if (t === dx) { W = Math.round(dy); D = Math.round(dx); rotation = 90 }
    else          { W = Math.round(dx); D = Math.round(dy) }
  }
  return {
    kind: 'cabinet', panel: true, panelKind,
    code, blockName, category: 'accessories',
    W, H, D, z0: Math.round(blockBbox.minZ),
    cx: (blockBbox.minX + blockBbox.maxX) / 2,
    cy: (blockBbox.minY + blockBbox.maxY) / 2,
    px: blockBbox.minX, py: blockBbox.minY,
    bbox: blockBbox,
    facing: null, rotation,
    doorCount: 0, drawerCount: 0, glassDoorCount: 0, shelfCount: 0,
    fixedShelfCount: 0, fixedPanelCount: 0,
    frontSizes: [],
    warnings: [],
  }
}

function analyzeCabinet(validWorld, code, blockName, category, blockBbox, walls, mapping) {
  if (code.startsWith('WTESP')) return analyzeWtesp(validWorld, code, blockName, blockBbox)

  const warnings = []
  const parts = validWorld.map(m => ({ ...m, ...classifyMesh(m.wbbox) }))
    .filter(p => p.cls !== 'junk')

  // Appliance bodies (oven cavity etc.): anything inside them is appliance too.
  const zones = parts
    .filter(p => p.cls === 'other' && Math.min(...Object.values(bboxDims(p.wbbox))) >= APPLIANCE_ZONE_MIN)
    .map(p => p.wbbox)
  for (const p of parts) {
    if (p.cls !== 'other' && zones.some(z => containsBbox(z, p.wbbox))) p.cls = 'other'
  }
  const ovenGeometry = parts.filter(p => p.cls === 'other')

  const isBody = p => p.cls === 'carcass' || p.cls === 'back'
  const frontParts = parts.filter(p => p.cls === 'front' && p.axis !== 'Z')
  const bodyParts = parts.filter(isBody)
  const unitBb = unionBbox([...bodyParts, ...frontParts].map(p => p.wbbox).concat(
    bodyParts.length || frontParts.length ? [] : [blockBbox]))

  // ── Facing: vote with front-thickness meshes only, weighted by area ──
  const votes = {}
  for (const f of frontParts) {
    f.face = frontFace(f, unitBb)
    votes[f.face] = (votes[f.face] || 0) + frontArea(f)
  }
  const ranked = Object.entries(votes).sort((a, b) => b[1] - a[1])
  const totalVote = ranked.reduce((s, [, v]) => s + v, 0)
  const perp = ranked.find(([f]) => ranked.length && faceAxis(f) !== faceAxis(ranked[0][0]))
  const cornerCode = mapping?.note === 'corner' || code.startsWith('BFC')
  const corner = !!(perp && (cornerCode || perp[1] >= 0.25 * totalVote))

  const prelimBb = bodyParts.length ? unionBbox(bodyParts.map(p => p.wbbox)) : unitBb
  let facing = null, faces = [], cornerWalls = null, cornerWall = null, withWalls = null

  if (corner) {
    // Fronts on two perpendicular faces. Report on the wall that comes first
    // in label order (spec: BFC90 on wall A, also touching C).
    const two = [ranked[0][0], perp[0]]
    withWalls = two.map(f => ({ face: f, hit: wallBehind(prelimBb, OPPOSITE[f], walls) }))
    withWalls.sort((a, b) => {
      const ia = a.hit?.wall?.id ?? '~', ib = b.hit?.wall?.id ?? '~'
      return ia < ib ? -1 : ia > ib ? 1 : 0
    })
    facing = withWalls[0].face
    faces = two
    cornerWalls = withWalls.map(x => x.hit?.wall?.id).filter(Boolean)
    cornerWall = withWalls[0].hit?.wall?.id ?? null
  } else {
    const voteFacing = ranked[0]?.[0] || null
    const byWall = facingFromWalls(prelimBb, walls)
    if (!voteFacing) {
      facing = byWall?.facing || null
      if (facing) warnings.push('No fronts found — facing taken from the nearest wall')
    } else if (byWall && byWall.facing !== voteFacing) {
      facing = byWall.facing
      warnings.push(`Fronts point ${voteFacing} but the back is ${Math.round(byWall.dist)} mm from wall ${byWall.wall.id} — using the wall`)
    } else {
      facing = voteFacing
    }
    if (facing) faces = [facing]
  }

  const fronts = frontParts.filter(f => faces.includes(f.face))

  // ── Carcass-thickness meshes sticking out in front of the fronts are
  //    appliance geometry (oven trims). Glass is left alone: it sits inside
  //    the front's own thickness. ──
  if (!corner && facing && fronts.length) {
    const n = faceAxis(facing)
    if (facing.startsWith('max')) {
      const inner = Math.min(...fronts.map(f => f.wbbox['min' + n]))
      for (const p of parts) if (isBody(p) && p.wbbox['max' + n] > inner + 2) p.cls = 'other'
    } else {
      const inner = Math.max(...fronts.map(f => f.wbbox['max' + n]))
      for (const p of parts) if (isBody(p) && p.wbbox['min' + n] < inner - 2) p.cls = 'other'
    }
  }

  const panels = parts.filter(isBody)
  const carcBb = panels.length ? unionBbox(panels.map(p => p.wbbox)) : unitBb

  // ── Size ──
  const { dx, dy, dz } = bboxDims(carcBb)
  let W, D, legDepth = null
  if (corner) {
    W = Math.round(dx); D = Math.round(dy)
    const sides = panels.filter(p => p.cls === 'carcass' && p.axis !== 'Z' && extent(p.wbbox, 'Z') >= 0.9 * dz)
      .map(p => extent(p.wbbox, alongAxis(p.axis)))
    if (sides.length) legDepth = Math.round(Math.min(...sides))
  } else if (facing === 'maxX' || facing === 'minX') {
    W = Math.round(dy); D = Math.round(dx)
  } else {
    W = Math.round(dx); D = Math.round(dy)
  }
  const H = Math.round(dz)
  const z0 = Math.round(carcBb.minZ)
  const rotation = facing != null ? (FACE_TO_ROTATION[facing] ?? 0) : 0

  // ── Fronts → doors / drawers / fixed panels ──
  const merged = faces.flatMap(f => mergeFronts(fronts.filter(m => m.face === f), f))
  const glassParts = parts.filter(p => p.cls === 'glass')
  const oven = isOvenUnit(code, mapping)
  const ovenZ0 = ovenGeometry.length ? Math.min(...ovenGeometry.map(p => p.wbbox.minZ)) : null

  let doorCount = 0, drawerCount = 0, glassDoorCount = 0, fixedPanelCount = 0
  const frontSizes = []
  for (const front of merged) {
    const fh = front.wbbox.maxZ - front.wbbox.minZ
    const fw = extent(front.wbbox, alongAxis(faceAxis(front.face)))
    let kind, glass = false
    if (hasDrawerBox(front, panels, carcBb)) {
      kind = 'drawer'
    } else if (oven && fh < FIXED_PANEL_MAX_H) {
      if (ovenZ0 != null && front.wbbox.maxZ <= ovenZ0 + 5) {
        kind = 'drawer'
        warnings.push(`Front ${Math.round(fw)} × ${Math.round(fh)} under the oven taken as a drawer (no drawer box drawn)`)
      } else {
        kind = 'fixed'
      }
    } else {
      kind = 'door'
      glass = hasGlass(front, glassParts)
    }
    if (kind === 'drawer') drawerCount++
    else if (kind === 'fixed') fixedPanelCount++
    else { doorCount++; if (glass) glassDoorCount++ }
    frontSizes.push({ W: Math.round(fw), H: Math.round(fh), kind, glass, face: front.face })
  }

  const depthAxis = facing ? faceAxis(facing) : 'Y'
  const shelves = countShelves(parts, carcBb, depthAxis, corner)

  const cab = {
    kind: 'cabinet',
    code,
    blockName,
    category: category === 'unknown' ? 'base' : category,
    W, H, D, z0,
    cx: (carcBb.minX + carcBb.maxX) / 2,
    cy: (carcBb.minY + carcBb.maxY) / 2,
    px: carcBb.minX,
    py: carcBb.minY,
    bbox: carcBb,
    facing,
    rotation,
    doorCount, drawerCount, glassDoorCount,
    shelfCount: shelves.adjustable,
    fixedShelfCount: shelves.fixed,
    fixedPanelCount,
    frontSizes,
    warnings,
  }
  if (corner) {
    cab.corner = true
    cab.cornerWalls = cornerWalls
    cab.wall = cornerWall
    if (legDepth) cab.legDepth = legDepth
    // Determine which arm is to the viewer's left (looking at the front).
    // LEFT_OF[f] = the face that is 90° CCW from f (the left-hand direction).
    const LEFT_OF = { maxY: 'minX', minY: 'maxX', maxX: 'maxY', minX: 'minY' }
    if (facing && withWalls[1]?.face) {
      cab.blindSide = withWalls[1].face === LEFT_OF[facing] ? 'left' : 'right'
    }
  }
  return cab
}

// ── Per-INSERT analysis ───────────────────────────────────────────────────

function analyzeItem(blockData, ins, blockName, walls = [], companyMaps) {
  const meshes = (blockData?.meshes || []).filter(m => {
    const { dx, dy, dz } = bboxDims(m.bbox)
    return dx > 0.5 || dy > 0.5 || dz > 0.5
  })
  if (!meshes.length) return null

  const category = categoryFromLayers(meshes)

  // Transform all meshes to world space
  const world = meshes.map(m => ({ ...m, wbbox: transformBbox(m.bbox, ins) }))
  const validWorld = world.filter(m => bboxDims(m.wbbox).dx >= 0 &&
                                        bboxDims(m.wbbox).dy >= 0 &&
                                        bboxDims(m.wbbox).dz >= 0)
  if (!validWorld.length) return null

  const blockBbox = unionBbox(validWorld.map(m => m.wbbox))
  const code = extractCode(blockName)

  // ── Worktop ──
  if (category === 'worktop') {
    return {
      kind: 'worktop',
      code,
      blockName,
      thickness: Math.round(bboxDims(blockBbox).dz),
      outline: meshes[0]?.outline || null,
      ins,
    }
  }

  // ── Plinth ──
  if (category === 'plinth') {
    return {
      kind: 'plinth',
      code,
      blockName,
      height: Math.round(bboxDims(blockBbox).dz),
    }
  }

  // ── Wall segment ──
  if (category === 'wall_line') {
    // Collect outlines from every mesh — each polyline is typically one wall panel.
    const outlines = meshes
      .filter(m => m.outline?.length >= 4)
      .map(m => m.outline)
    return { kind: 'wall_line', code, blockName, ins, outlines, bbox: blockBbox }
  }

  // ── Opening (window / door) ──
  if (category === 'opening') {
    const { dx, dy } = bboxDims(blockBbox)
    // The block also holds flat plan symbols at z = 0: only solid meshes give the height.
    const solid = validWorld.filter(m => m.wbbox.maxZ - m.wbbox.minZ > 1)
    const minZ = solid.length ? Math.min(...solid.map(m => m.wbbox.minZ)) : blockBbox.minZ
    const maxZ = solid.length ? Math.max(...solid.map(m => m.wbbox.maxZ)) : blockBbox.maxZ
    const isWindow = code.startsWith('WIN')
    return {
      kind: 'opening',
      openingType: isWindow ? 'window' : 'door',
      code,
      blockName,
      W: Math.round(Math.max(dx, dy)),
      H: Math.round(maxZ - minZ),
      sill: Math.round(minZ),
      cx: (blockBbox.minX + blockBbox.maxX) / 2,
      cy: (blockBbox.minY + blockBbox.maxY) / 2,
    }
  }

  // ── Appliance ──
  if (category === 'appliance') {
    const isSink = code.startsWith('SINK')
    const isDish = blockName.toUpperCase().includes('DISHW')
    const isFridge = meshes.some(m => m.layer === '3D-REFRIGERATORS')
    const isHob = blockName.toUpperCase().includes('KOOKPLAAT')
    const appType = isSink ? 'sink' : isDish ? 'dishwasher' : isFridge ? 'fridge' : isHob ? 'hob' : 'appliance'
    return {
      kind: 'appliance',
      appType,
      code,
      blockName,
      W: Math.round(bboxDims(blockBbox).dx),
      D: Math.round(bboxDims(blockBbox).dy),
      H: Math.round(bboxDims(blockBbox).dz),
      cx: (blockBbox.minX + blockBbox.maxX) / 2,
      cy: (blockBbox.minY + blockBbox.maxY) / 2,
      z0: Math.round(blockBbox.minZ),
    }
  }

  // ── Cabinet (base / wall / tall / WTESP) ──
  if (!['base', 'wall', 'tall', 'accessories'].includes(category) && category !== 'unknown') {
    return null  // skip items in other categories
  }

  // Hob: lives on 3D-BASE CABINETS layer but is an appliance, not a cabinet
  if (blockName.toUpperCase().includes('KOOKPLAAT')) {
    const { dx, dy, dz } = bboxDims(blockBbox)
    return {
      kind: 'appliance', appType: 'hob', code, blockName,
      W: Math.round(Math.max(dx, dy)), D: Math.round(Math.min(dx, dy)), H: Math.round(dz),
      cx: (blockBbox.minX + blockBbox.maxX) / 2,
      cy: (blockBbox.minY + blockBbox.maxY) / 2,
      z0: Math.round(blockBbox.minZ),
    }
  }

  return analyzeCabinet(validWorld, code, blockName, category, blockBbox, walls, mapCode(code, companyMaps))
}

// ── Wall reconstruction from WALL-* outline points ───────────────────────

function wallFromOutline(outline, ins) {
  if (!outline || outline.length < 4) return null

  const cosR = Math.cos((ins.rot || 0) * Math.PI / 180)
  const sinR = Math.sin((ins.rot || 0) * Math.PI / 180)
  const sx = ins.sx || 1, sy = ins.sy || 1
  const tx = ins.x || 0, ty = ins.y || 0

  // Transform outline points to world XY
  const pts = outline.map(([bx, by]) => [
    bx * sx * cosR - by * sy * sinR + tx,
    bx * sx * sinR + by * sy * cosR + ty,
  ])

  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const dx = maxX - minX, dy = maxY - minY

  // Skip very short segments — likely door/window reveals, not room walls
  const length = Math.max(dx, dy)
  if (length < 300) return null

  // The longer dimension is the wall direction
  if (dx >= dy) {
    return { from: [minX, (minY + maxY) / 2], to: [maxX, (minY + maxY) / 2], thickness: dy }
  } else {
    return { from: [(minX + maxX) / 2, minY], to: [(minX + maxX) / 2, maxY], thickness: dx }
  }
}

// ── Wall assignment for cabinets ──────────────────────────────────────────

// A cabinet belongs to the wall behind its back. Panels (no facing) and units
// with no wall behind them go to the nearest wall face.
function assignWall(item, walls) {
  if (!walls.length) return null
  const bb = item.bbox
  if (bb && item.facing) {
    const hit = wallBehind(bb, OPPOSITE[item.facing], walls)
    if (hit) return hit.wall
  }
  if (bb) {
    let best = null
    for (const side of ['minX', 'maxX', 'minY', 'maxY']) {
      const hit = wallBehind(bb, side, walls)
      if (hit && (!best || hit.dist < best.dist)) best = hit
    }
    if (best) return best.wall
  }
  let fb = null, fbDist = Infinity
  for (const w of walls) {
    const d = Math.hypot(item.cx - (w.from[0] + w.to[0]) / 2, item.cy - (w.from[1] + w.to[1]) / 2)
    if (d < fbDist) { fbDist = d; fb = w }
  }
  return fb
}

// Merge wall segments that run in the same direction and are close in position.
// Groups: same direction, within perpTol mm in the perpendicular axis.
// Also filters out segments shorter than minLen or thinner than minThick.
function mergeWallSegments(segs, perpTol = 200, minLen = 1000, minThick = 50) {
  const used = new Set()
  const out = []

  for (let i = 0; i < segs.length; i++) {
    if (used.has(i)) continue
    const s = segs[i]
    const isH = Math.abs(s.to[0] - s.from[0]) >= Math.abs(s.to[1] - s.from[1])
    const cross = isH
      ? (s.from[1] + s.to[1]) / 2
      : (s.from[0] + s.to[0]) / 2
    let minMain = isH ? Math.min(s.from[0], s.to[0]) : Math.min(s.from[1], s.to[1])
    let maxMain = isH ? Math.max(s.from[0], s.to[0]) : Math.max(s.from[1], s.to[1])
    let thickness = s.thickness
    used.add(i)

    for (let j = i + 1; j < segs.length; j++) {
      if (used.has(j)) continue
      const t = segs[j]
      const isHt = Math.abs(t.to[0] - t.from[0]) >= Math.abs(t.to[1] - t.from[1])
      if (isHt !== isH) continue
      const crossT = isHt
        ? (t.from[1] + t.to[1]) / 2
        : (t.from[0] + t.to[0]) / 2
      if (Math.abs(crossT - cross) > perpTol) continue
      const minMainT = isHt ? Math.min(t.from[0], t.to[0]) : Math.min(t.from[1], t.to[1])
      const maxMainT = isHt ? Math.max(t.from[0], t.to[0]) : Math.max(t.from[1], t.to[1])
      minMain = Math.min(minMain, minMainT)
      maxMain = Math.max(maxMain, maxMainT)
      thickness = Math.max(thickness, t.thickness)
      used.add(j)
    }

    const len = maxMain - minMain
    if (len < minLen || thickness < minThick) continue

    if (isH) {
      out.push({ from: [minMain, cross], to: [maxMain, cross], thickness })
    } else {
      out.push({ from: [cross, minMain], to: [cross, maxMain], thickness })
    }
  }

  return out
}

// Assign a letter label (A/B/C/…) to each wall by their order in the layout
function labelWalls(walls) {
  return walls.map((w, i) => ({ ...w, id: String.fromCharCode(65 + i) }))
}

// ── Main entry point ──────────────────────────────────────────────────────

function buildWalls(wallLines) {
  // Each wall block may contain multiple polyline meshes, one per wall panel.
  const rawWalls = []
  for (const wl of wallLines) {
    const outlines = wl.outlines?.length > 0 ? wl.outlines : (wl.outline ? [wl.outline] : [])
    for (const outline of outlines) {
      const seg = wallFromOutline(outline, wl.ins)
      if (seg) rawWalls.push(seg)
    }
  }

  // Merge collinear segments (window/door reveals appear as short parallel pieces)
  // and filter out very short or very thin segments (construction lines, reveals).
  const mergedWalls = mergeWallSegments(rawWalls)

  // Order walls: horizontal walls south-first (A=sink, B=fridge/oven),
  // then vertical walls east-first (C=hob), matching the spec's label convention.
  const hW = mergedWalls.filter(w => Math.abs(w.to[0]-w.from[0]) >= Math.abs(w.to[1]-w.from[1]))
    .sort((a,b) => (b.from[1]+b.to[1]) - (a.from[1]+a.to[1]))   // south first (high Y)
  const vW = mergedWalls.filter(w => Math.abs(w.to[1]-w.from[1]) > Math.abs(w.to[0]-w.from[0]))
    .sort((a,b) => (b.from[0]+b.to[0]) - (a.from[0]+a.to[0]))   // east first (high X)
  return labelWalls([...hW, ...vW])
}

// The walls as drawn, for the planner: one segment per straight room-face run,
// so a stepped wall keeps its step (`walls` above merges it for the labels).
// 2020 outlines a wall piece as a 4-point polygon whose first edge is the room
// face; the body lies on the other side. `from`/`to` = room face.
function buildWallSegments(wallLines, minThick = 50) {
  const segs = []
  for (const wl of wallLines) {
    const { x = 0, y = 0, rot = 0, sx = 1, sy = 1 } = wl.ins || {}
    const c = Math.cos((rot || 0) * Math.PI / 180), s = Math.sin((rot || 0) * Math.PI / 180)
    for (const outline of wl.outlines || []) {
      if (!outline || outline.length < 4) continue
      const pts = outline.map(([bx, by]) => [
        bx * (sx || 1) * c - by * (sy || 1) * s + x,
        bx * (sx || 1) * s + by * (sy || 1) * c + y,
      ])
      const [from, to] = pts
      const len = Math.hypot(to[0] - from[0], to[1] - from[1])
      if (len < 1) continue
      const n = [-(to[1] - from[1]) / len, (to[0] - from[0]) / len]
      const depth = pts.slice(2).map(p => (p[0] - from[0]) * n[0] + (p[1] - from[1]) * n[1])
        .reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0)
      if (Math.abs(depth) < minThick) continue
      const sign = depth > 0 ? 1 : -1
      segs.push({ from, to, thickness: Math.round(Math.abs(depth)), out: [n[0] * sign, n[1] * sign] })
    }
  }
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1
  const out = []
  for (const seg of segs) {
    const join = out.find(o => o.thickness === seg.thickness &&
      o.out[0] * seg.out[0] + o.out[1] * seg.out[1] > 0.999 && (near(o.to, seg.from) || near(o.from, seg.to)))
    if (!join) out.push({ ...seg })
    else if (near(join.to, seg.from)) join.to = seg.to
    else join.from = seg.from
  }
  return out
}

// A vertical board lying flat on a wall face is wall cladding, not a cabinet
// end panel (which stands perpendicular to its wall).
const CLADDING_MAX_GAP = 30
function isCladding(panel, walls) {
  const sides = panel.rotation === 90 ? ['minX', 'maxX'] : ['minY', 'maxY']
  return sides.some(side => wallBehind(panel.bbox, side, walls)?.dist <= CLADDING_MAX_GAP)
}

export function analyze(blocks, inserts, companyMaps) {
  const cabinets  = []
  const wallLines = []
  const openings  = []
  const appliances = []
  const worktops  = []
  let plinthHeight = 0
  let skippedCount = 0
  const warnings  = []

  // Pass 1: walls first — cabinet facing is checked against them.
  const pending = []
  for (const ins of inserts) {
    const blockData = blocks[ins.blockRef]
    const meshes = blockData?.meshes || []
    if (!meshes.length) { skippedCount++; continue }

    const cat = categoryFromLayers(meshes)
    // Skip decor and blocks whose layer we don't recognise (construction lines, etc.)
    if (cat === 'decor' || cat === 'unknown') { skippedCount++; continue }
    if (cat === 'wall_line') {
      const result = analyzeItem(blockData, ins, ins.blockRef, [], companyMaps)
      if (result) wallLines.push(result); else skippedCount++
      continue
    }
    pending.push({ ins, blockData })
  }

  const walls = buildWalls(wallLines)
  const wallSegments = buildWallSegments(wallLines)
  const ceilingHeight = walls.length ? Math.round(Math.max(0, ...wallLines.map(w => w.bbox?.maxZ || 0))) : 0

  // Pass 2: everything else.
  for (const { ins, blockData } of pending) {
    const result = analyzeItem(blockData, ins, ins.blockRef, walls, companyMaps)
    if (!result) { skippedCount++; continue }

    switch (result.kind) {
      case 'cabinet':   cabinets.push(result);   break
      case 'opening':   openings.push(result);   break
      case 'appliance': appliances.push(result); break
      case 'worktop':   worktops.push(result);   break
      case 'plinth':
        if (result.height > plinthHeight) plinthHeight = result.height
        break
      default:          skippedCount++;           break
    }
  }

  if (!walls.length && cabinets.length) {
    warnings.push('Could not reconstruct walls from WALL-* blocks — cabinets placed by coordinates. Draw walls manually or verify the DXF export settings.')
  }

  // ── Assign cabinets/openings to walls ──
  for (const cab of cabinets) {
    if (cab.corner && cab.wall) continue   // corner units pick their wall themselves
    const w = assignWall(cab, walls)
    cab.wall = w ? w.id : null
    if (cab.panelKind === 'side_panel' && isCladding(cab, walls)) cab.panelKind = 'cladding'
  }
  for (const op of openings) {
    const nearest = walls.reduce((best, w) => {
      const d = Math.hypot(op.cx - (w.from[0] + w.to[0]) / 2,
                           op.cy - (w.from[1] + w.to[1]) / 2)
      return d < best.d ? { w, d } : best
    }, { w: null, d: Infinity })
    op.wall = nearest.w ? nearest.w.id : null
  }

  // ── Apply code mapping to cabinets ──
  for (const cab of cabinets) {
    const mapping = mapCode(cab.code, companyMaps)
    if (mapping && mapping.category) {
      cab.mappedCategory = mapping.category
      cab.mappedSubtype  = mapping.subtype
    } else {
      cab.mappedCategory = cab.category
      cab.mappedSubtype  = null
      if (!mapping) {
        cab.warnings.push(`Unmapped code: ${cab.code}`)
      }
    }
  }

  // ── Glass doors, oven towers and sink units → WoodCalc's own cabinet types ──
  // Only where the code maps to a plain cabinet, so a company mapping still wins.
  const sinks = appliances.filter(a => a.appType === 'sink')
  for (const cab of cabinets) {
    if (cab.panel || cab.mappedSubtype !== 'Standard') continue
    const bb = cab.bbox
    const sink = cab.mappedCategory === 'base' && bb && sinks.find(s =>
      s.cx > bb.minX && s.cx < bb.maxX && s.cy > bb.minY && s.cy < bb.maxY)
    if (cab.glassDoorCount > 0 && cab.glassDoorCount === cab.doorCount) cab.mappedSubtype = 'Glass Door'
    else if (cab.mappedCategory === 'tall' && /^TAS.*-OV/.test(cab.code)) cab.mappedSubtype = 'Oven Tower'
    else if (sink) {
      cab.mappedSubtype = 'Sink'
      cab.sinkKind = /2TUB/.test(sink.code) ? 'double' : 'single'
    }
  }

  // ── Stats ──
  const stats = {
    cabinetCount: cabinets.filter(c => !c.panel).length,
    panelCount:   cabinets.filter(c => c.panel).length,
    wallCount:    walls.length,
    openingCount: openings.length,
    applianceCount: appliances.length,
    worktopCount: worktops.length,
    skippedCount,
    warningCount: warnings.length + cabinets.reduce((n, c) => n + c.warnings.length, 0),
    plinthHeight,
  }

  return { cabinets, walls, wallSegments, ceilingHeight, openings, appliances, worktops, plinthHeight, stats, warnings }
}
