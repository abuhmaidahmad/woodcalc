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
  { prefix: 'BFC',    category: 'base',         subtype: 'Standard',    note: 'corner' },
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

// ── Front / drawer / glass / shelf detection ──────────────────────────────

const FRONT_THICK = 19   // mm nominal front thickness
const FRONT_TOL   = 4    // ± tolerance
const CARCASS_THICK = 16
const DRAWERBOX_THICK = 13
const GLASS_MAX_THICK = 4

function isFrontPanel(bb) {
  const t = minDim(bb)
  return t >= FRONT_THICK - FRONT_TOL && t <= FRONT_THICK + FRONT_TOL
}

// Which outer face of blockBbox does meshBb sit on?
// Returns 'minX'|'maxX'|'minY'|'maxY' or null.
// Only considers a face if the mesh is thin (≤ PANEL_MAX mm) in that face's
// normal direction — this excludes horizontal top/bottom/shelf panels (thin in Z)
// and panels that span the full block extent in XY.
const PANEL_MAX = 25  // max panel thickness we recognise as a face panel (mm)

function outerFace(meshBb, blockBb, tol = 8) {
  const { dx, dy } = bboxDims(meshBb)
  const checks = []
  if (dx <= PANEL_MAX) {
    checks.push(['minX', Math.abs(meshBb.minX - blockBb.minX)])
    checks.push(['maxX', Math.abs(meshBb.maxX - blockBb.maxX)])
  }
  if (dy <= PANEL_MAX) {
    checks.push(['minY', Math.abs(meshBb.minY - blockBb.minY)])
    checks.push(['maxY', Math.abs(meshBb.maxY - blockBb.maxY)])
  }
  if (!checks.length) return null
  checks.sort((a, b) => a[1] - b[1])
  return checks[0][1] <= tol ? checks[0][0] : null
}

// Planner rotation from which face the fronts appear on.
// rotation 0 = facing +Y (south), 90 = facing -X (west),
// 180 = facing -Y (north), 270 = facing +X (east).
const FACE_TO_ROTATION = { maxY: 0, minY: 180, maxX: 270, minX: 90 }

// Merge front meshes that share the same horizontal span (±2mm) and
// touch vertically (gap ≤ 2mm), combining the 679+51 handle-strip pattern.
function mergeFronts(fronts, facing) {
  if (!fronts.length) return []

  // Sort bottom → top
  const sorted = [...fronts].sort((a, b) => a.wbbox.minZ - b.wbbox.minZ)

  function hSpan(m) {
    if (facing === 'maxX' || facing === 'minX') return [m.wbbox.minY, m.wbbox.maxY]
    return [m.wbbox.minX, m.wbbox.maxX]
  }

  const groups = []
  for (const m of sorted) {
    const [lo, hi] = hSpan(m)
    let placed = false
    for (const g of groups) {
      const last = g[g.length - 1]
      const [glo, ghi] = hSpan(last)
      if (Math.abs(glo - lo) <= 2 && Math.abs(ghi - hi) <= 2) {
        if (m.wbbox.minZ - last.wbbox.maxZ <= 2) {
          g.push(m)
          placed = true
          break
        }
      }
    }
    if (!placed) groups.push([m])
  }

  return groups.map(g => {
    const wbbox = unionBbox(g.map(m => m.wbbox))
    return { wbbox, parts: g }
  })
}

function checkDrawer(front, carcassMeshes) {
  // Drawer box bottom: horizontal panel ~13mm Z-thick, inside carcass,
  // mid-Z within the front's Z range.
  // Tolerance ±2 (not ±3) so that 16mm shelves are excluded — only 13mm
  // drawer-box bottoms match [11,15].
  const fz0 = front.wbbox.minZ, fz1 = front.wbbox.maxZ
  for (const m of carcassMeshes) {
    const { dx, dy, dz } = bboxDims(m.wbbox)
    if (dz >= DRAWERBOX_THICK - 2 && dz <= DRAWERBOX_THICK + 2 &&
        dx > dz * 3 && dy > dz * 3) {           // horizontal, wider than thick
      const midZ = (m.wbbox.minZ + m.wbbox.maxZ) / 2
      if (midZ >= fz0 && midZ <= fz1) return true
    }
  }
  return false
}

function checkGlass(front, allMeshes, facing) {
  // Glass: a mesh ≤ 4mm thin, behind the front, same Z range.
  const fz0 = front.wbbox.minZ, fz1 = front.wbbox.maxZ
  for (const m of allMeshes) {
    if (minDim(m.wbbox) > GLASS_MAX_THICK) continue
    const mz0 = m.wbbox.minZ, mz1 = m.wbbox.maxZ
    if (mz0 < fz0 - 20 || mz1 > fz1 + 20) continue  // not same Z band

    // The glass must be "behind" the front (inward from the front face)
    const BEHIND_TOL = 60  // glass is typically ≤60mm behind the front face
    if (facing === 'maxY' && m.wbbox.maxY < front.wbbox.minY + BEHIND_TOL) return true
    if (facing === 'minY' && m.wbbox.minY > front.wbbox.maxY - BEHIND_TOL) return true
    if (facing === 'maxX' && m.wbbox.maxX < front.wbbox.minX + BEHIND_TOL) return true
    if (facing === 'minX' && m.wbbox.minX > front.wbbox.maxX - BEHIND_TOL) return true
    if (!facing) return true  // no facing determined, assume glass
  }
  return false
}

function countShelves(carcassMeshes, carcassBbox) {
  const H = carcassBbox.maxZ - carcassBbox.minZ
  let count = 0
  for (const m of carcassMeshes) {
    const { dx, dy, dz } = bboxDims(m.wbbox)
    // Horizontal shelf: Z is the thinnest dimension, ≈ carcass thickness (16mm).
    // Lower bound -2 (not -3) so that 13mm drawer-box bottoms are excluded [14,19].
    if (dz >= CARCASS_THICK - 2 && dz <= CARCASS_THICK + 3 &&
        dx > dz * 3 && dy > dz * 3) {
      const relZ = (m.wbbox.minZ - carcassBbox.minZ) / H
      // 0.12/0.88 bounds: for 180–190 mm stacked boxes the carcass bottom sits
      // at relZ ≈ 0.08–0.09 and the top panel at ≈ 0.91–0.92 — both must be
      // excluded so they aren't counted as shelves.
      if (relZ > 0.12 && relZ < 0.88) count++
    }
  }
  return count
}

// ── Per-INSERT cabinet analysis ───────────────────────────────────────────

function analyzeItem(blockData, ins, blockName) {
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
    const { dx, dy, dz } = bboxDims(blockBbox)
    const isWindow = code.startsWith('WIN')
    return {
      kind: 'opening',
      openingType: isWindow ? 'window' : 'door',
      code,
      blockName,
      W: Math.round(Math.max(dx, dy)),
      H: Math.round(dz),
      sill: Math.round(blockBbox.minZ),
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

  // Find front panel candidates: thin panels (≈ front thickness) that sit on an outer XY face.
  // Note: outerFace() already requires the mesh to be thin (≤ PANEL_MAX) in the face-normal
  // direction, so horizontal top/bottom/shelf panels (thin in Z only) are excluded automatically.
  const frontCandidates = validWorld.filter(m => isFrontPanel(m.wbbox))

  // Determine facing from which outer XY face has the most thin panels
  let facing = null
  if (frontCandidates.length > 0) {
    const faceCounts = {}
    for (const f of frontCandidates) {
      const face = outerFace(f.wbbox, blockBbox)
      if (face) faceCounts[face] = (faceCounts[face] || 0) + 1
    }
    const best = Object.entries(faceCounts).sort((a, b) => b[1] - a[1])
    facing = best[0]?.[0] || null
  }

  // Actual fronts = thin panels that are ON the facing outer face only.
  // This excludes carcass side panels (also ~18-19mm) which sit on perpendicular faces.
  const fronts = facing
    ? frontCandidates.filter(m => outerFace(m.wbbox, blockBbox) === facing)
    : frontCandidates

  const rotation = facing != null ? (FACE_TO_ROTATION[facing] ?? 0) : 0

  // Carcass = everything that is not a front panel
  const carcassMeshes = validWorld.filter(m => !fronts.includes(m))
  const carcassBbox = carcassMeshes.length > 0
    ? unionBbox(carcassMeshes.map(m => m.wbbox))
    : blockBbox

  // W / D based on facing
  const { dx, dy, dz } = bboxDims(carcassBbox)
  let W, D
  if (facing === 'maxX' || facing === 'minX') {
    W = Math.round(dy); D = Math.round(dx)
  } else {
    W = Math.round(dx); D = Math.round(dy)
  }
  const H = Math.round(dz)
  const z0 = Math.round(carcassBbox.minZ)

  // Merge fronts (handle+door strip pattern)
  const merged = mergeFronts(fronts, facing)

  let doorCount = 0, drawerCount = 0, glassDoorCount = 0
  for (const front of merged) {
    if (checkDrawer(front, carcassMeshes)) {
      drawerCount++
    } else {
      doorCount++
      if (checkGlass(front, validWorld, facing)) glassDoorCount++
    }
  }
  const shelfCount = countShelves(carcassMeshes, carcassBbox)

  // Front sizes for the report (before merging: raw panel dims)
  const frontSizes = merged.map(f => {
    const { dx: fw, dy: fd, dz: fh } = bboxDims(f.wbbox)
    const FW = facing === 'maxX' || facing === 'minX' ? Math.round(fw) : Math.round(fw)
    const FH = Math.round(fh)
    return { W: FW, H: FH }
  })

  // Cabinet center in world coords (of carcass)
  const cx = (carcassBbox.minX + carcassBbox.maxX) / 2
  const cy = (carcassBbox.minY + carcassBbox.maxY) / 2

  return {
    kind: 'cabinet',
    code,
    blockName,
    category: category === 'unknown' ? 'base' : category,
    W, H, D, z0,
    cx, cy,  // center of carcass bbox in world mm
    // planner top-left of unrotated footprint (before rotation):
    px: carcassBbox.minX,
    py: carcassBbox.minY,
    facing,
    rotation,
    doorCount, drawerCount, glassDoorCount, shelfCount,
    frontSizes,
    warnings: [],
  }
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

// Maximum plausible gap between a cabinet and the wall it backs against.
// Cabinets in 2020 Design are placed with backs flush or within a few mm of
// the wall face. 1500 mm is generous — if the best directional match is
// further than this the facing vote was wrong and we fall back to nearest wall.
const WALL_ASSIGN_MAX_DIST = 1500

function assignWall(item, walls) {
  if (!walls.length) return null

  let best = null, bestDist = Infinity

  for (const w of walls) {
    const [fx, fy] = w.from, [tx, ty] = w.to
    const isHoriz = Math.abs(tx - fx) > Math.abs(ty - fy)
    const wallCenter = [(fx + tx) / 2, (fy + ty) / 2]

    if (isHoriz) {
      // Wall runs along X: match cabinets facing ±Y
      if (item.facing === 'maxY' || item.facing === 'minY' || !item.facing) {
        const dist = Math.abs(item.cy - wallCenter[1])
        if (dist < bestDist) { bestDist = dist; best = w }
      }
    } else {
      // Wall runs along Y: match cabinets facing ±X
      if (item.facing === 'maxX' || item.facing === 'minX' || !item.facing) {
        const dist = Math.abs(item.cx - wallCenter[0])
        if (dist < bestDist) { bestDist = dist; best = w }
      }
    }
  }

  // If the directional match is implausibly far (facing was detected on the wrong
  // face — e.g. a tall oven unit that opens sideways at a wall junction), fall
  // back to nearest wall by cabinet-centre-to-wall-centre distance.
  if (!best || bestDist > WALL_ASSIGN_MAX_DIST) {
    let fbBest = null, fbDist = Infinity
    for (const w of walls) {
      const [fx, fy] = w.from, [tx, ty] = w.to
      const wcx = (fx + tx) / 2, wcy = (fy + ty) / 2
      const dist = Math.hypot(item.cx - wcx, item.cy - wcy)
      if (dist < fbDist) { fbDist = dist; fbBest = w }
    }
    if (fbBest && fbDist < bestDist) { best = fbBest; bestDist = fbDist }
  }

  // Extra override: a cabinet facing ±Y but whose centre is physically very close
  // to a vertical wall (within ~half a wall-cabinet depth, 400mm) is probably
  // backed against that V wall with its facing incorrectly detected.  Only apply
  // when the V wall is at least 2× closer than the winning H wall.
  if (item.facing === 'maxY' || item.facing === 'minY') {
    for (const w of walls) {
      const [fx, fy] = w.from, [tx, ty] = w.to
      const isV = Math.abs(ty - fy) > Math.abs(tx - fx)
      if (!isV) continue
      const wallX = (fx + tx) / 2
      const distToV = Math.abs(item.cx - wallX)
      if (distToV < 400 && distToV < bestDist * 0.5) {
        best = w; bestDist = distToV; break
      }
    }
  }

  return best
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

export function analyze(blocks, inserts, companyMaps) {
  const cabinets  = []
  const wallLines = []
  const openings  = []
  const appliances = []
  const worktops  = []
  let plinthHeight = 0
  let skippedCount = 0
  const warnings  = []

  for (const ins of inserts) {
    const blockData = blocks[ins.blockRef]
    if (!blockData) {
      skippedCount++
      continue
    }

    const meshes = blockData.meshes || []
    if (!meshes.length) { skippedCount++; continue }

    const cat = categoryFromLayers(meshes)
    // Skip decor and blocks whose layer we don't recognise (construction lines, etc.)
    if (cat === 'decor' || cat === 'unknown') { skippedCount++; continue }

    const result = analyzeItem(blockData, ins, ins.blockRef)
    if (!result) { skippedCount++; continue }

    switch (result.kind) {
      case 'cabinet':   cabinets.push(result);   break
      case 'wall_line': wallLines.push(result);  break
      case 'opening':   openings.push(result);   break
      case 'appliance': appliances.push(result); break
      case 'worktop':   worktops.push(result);   break
      case 'plinth':
        if (result.height > plinthHeight) plinthHeight = result.height
        break
      default:          skippedCount++;           break
    }
  }

  // ── Reconstruct walls ──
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

  if (!mergedWalls.length && cabinets.length) {
    warnings.push('Could not reconstruct walls from WALL-* blocks — cabinets placed by coordinates. Draw walls manually or verify the DXF export settings.')
  }

  // Order walls: horizontal walls south-first (A=sink, B=fridge/oven),
  // then vertical walls east-first (C=hob), matching the spec's label convention.
  const hW = mergedWalls.filter(w => Math.abs(w.to[0]-w.from[0]) >= Math.abs(w.to[1]-w.from[1]))
    .sort((a,b) => (b.from[1]+b.to[1]) - (a.from[1]+a.to[1]))   // south first (high Y)
  const vW = mergedWalls.filter(w => Math.abs(w.to[1]-w.from[1]) > Math.abs(w.to[0]-w.from[0]))
    .sort((a,b) => (b.from[0]+b.to[0]) - (a.from[0]+a.to[0]))   // east first (high X)
  const walls = labelWalls([...hW, ...vW])

  // ── Assign cabinets/openings to walls ──
  for (const cab of cabinets) {
    const w = assignWall(cab, walls)
    cab.wall = w ? w.id : null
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

  // ── Stats ──
  const stats = {
    cabinetCount: cabinets.length,
    wallCount:    walls.length,
    openingCount: openings.length,
    applianceCount: appliances.length,
    worktopCount: worktops.length,
    skippedCount,
    warningCount: warnings.length + cabinets.reduce((n, c) => n + c.warnings.length, 0),
    plinthHeight,
  }

  return { cabinets, walls, openings, appliances, worktops, plinthHeight, stats, warnings }
}
