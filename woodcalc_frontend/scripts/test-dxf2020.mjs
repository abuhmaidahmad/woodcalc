#!/usr/bin/env node
/**
 * Acceptance test for the 2020 Design DXF importer.
 *
 * Usage:
 *   node woodcalc_frontend/scripts/test-dxf2020.mjs [path/to/file.dxf]
 *
 * Defaults to test-fixtures/Design_final.dxf (gitignored — not in repo).
 * Compares analyzer output against the 28-row acceptance table in
 * docs/2020-dxf-import-spec.md.
 */

import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { analyze } from '../src/features/kitchen_planner/dxf2020Analyze.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT  = path.resolve(__dirname, '../..')
const DXF_PATH   = process.argv[2] || path.join(REPO_ROOT, 'test-fixtures/Design_final.dxf')

// ── DXF parser (mirrors dxf2020Worker.js — keep in sync) ─────────────────

const DECOR_LAYERS = new Set([
  '3D-OTHER', '3D-FLOOR DECORATIONS', '3D-LIGHTINGS',
  '3D-FLOOR MOUNTED ITEMS', '3D-TILES',
])

function wantOutline(blockName) {
  if (!blockName) return false
  const code = blockName.replace(/-\d+$/, '')
  return (
    code === 'WT' || code.startsWith('WT-') ||
    code === 'PLS' || code.startsWith('PLS-') ||
    code.startsWith('WALL') ||
    code.startsWith('WIN-') ||
    code.startsWith('DOOR-')
  )
}

function expandBbox(b, x, y, z) {
  if (x < b.minX) b.minX = x; if (x > b.maxX) b.maxX = x
  if (y < b.minY) b.minY = y; if (y > b.maxY) b.maxY = y
  if (z < b.minZ) b.minZ = z; if (z > b.maxZ) b.maxZ = z
}

async function parseDxf(filePath) {
  const blocks = {}, inserts = []

  let section = null, blockName = null, entityType = null
  let meshLayer = null, meshBbox = null, meshOutline = null, skipMesh = false
  let inVertex = false, vx = 0, vy = 0, vz = 0, vflags = 0
  let insRef = null, insX = 0, insY = 0, insZ = 0
  let insSx = 1, insSy = 1, insSz = 1, insRot = 0

  function commitVertex() {
    if (!inVertex || !meshBbox || skipMesh) { inVertex = false; return }
    if      (vflags & 64) expandBbox(meshBbox, vx, vy, vz)
    else if (vflags & 32) meshOutline?.push([vx, vy, vz])
    inVertex = false
  }

  function commitMesh() {
    if (!blockName || !meshBbox) return
    if (meshBbox.minX === Infinity && meshOutline?.length > 0) {
      for (const [ox, oy, oz] of meshOutline) expandBbox(meshBbox, ox, oy, oz || 0)
    }
    if (!skipMesh && meshBbox.minX < Infinity) {
      if (!blocks[blockName]) blocks[blockName] = { meshes: [] }
      blocks[blockName].meshes.push({ layer: meshLayer, bbox: { ...meshBbox }, outline: meshOutline })
    }
    meshBbox = null; meshOutline = null; meshLayer = null; skipMesh = false
  }

  function commitInsert() {
    if (insRef) inserts.push({ blockRef: insRef, x: insX, y: insY, z: insZ,
      sx: insSx, sy: insSy, sz: insSz, rot: insRot })
    insRef = null; insX = 0; insY = 0; insZ = 0
    insSx = 1; insSy = 1; insSz = 1; insRot = 0
  }

  function onEntity(value) {
    if (inVertex) commitVertex()
    if (entityType === 'INSERT') commitInsert()
    switch (value) {
      case 'SECTION':  commitMesh(); entityType = '__SECTION_HDR'; break
      case 'ENDSEC':   commitMesh(); section = null; entityType = null; blockName = null; break
      case 'BLOCK':    commitMesh(); entityType = '__BLOCK_HDR'; break
      case 'ENDBLK':   commitMesh(); blockName = null; entityType = null; break
      case 'POLYLINE':
        commitMesh()
        if (section === 'BLOCKS' && blockName) {
          entityType = 'POLYLINE'; meshLayer = null; skipMesh = false
          meshBbox = { minX:Infinity, maxX:-Infinity, minY:Infinity, maxY:-Infinity, minZ:Infinity, maxZ:-Infinity }
          meshOutline = wantOutline(blockName) ? [] : null
        } else { entityType = null }
        break
      case 'VERTEX':
        if (section === 'BLOCKS' && meshBbox !== null) {
          entityType = 'VERTEX'; inVertex = true; vx = 0; vy = 0; vz = 0; vflags = 0
        }
        break
      case 'SEQEND':  commitMesh(); entityType = 'SEQEND'; break
      case 'INSERT':
        if (section === 'ENTITIES') {
          entityType = 'INSERT'
          insRef = null; insX = 0; insY = 0; insZ = 0
          insSx = 1; insSy = 1; insSz = 1; insRot = 0
        } else { entityType = null }
        break
      default:
        if (entityType === 'INSERT') commitInsert()
        entityType = null
    }
  }

  function processCodeValue(code, value) {
    if (code === 0) { onEntity(value); return }
    switch (entityType) {
      case '__SECTION_HDR': if (code === 2) section = value; break
      case '__BLOCK_HDR':   if (code === 2) { blockName = value; entityType = null } break
      case 'POLYLINE':
        if (code === 8) { meshLayer = value; if (DECOR_LAYERS.has(value)) skipMesh = true }
        break
      case 'VERTEX':
        if      (code === 10) vx     = parseFloat(value)
        else if (code === 20) vy     = parseFloat(value)
        else if (code === 30) vz     = parseFloat(value)
        else if (code === 70) vflags = parseInt(value, 10)
        break
      case 'INSERT':
        if      (code === 2)  insRef = value
        else if (code === 10) insX   = parseFloat(value)
        else if (code === 20) insY   = parseFloat(value)
        else if (code === 30) insZ   = parseFloat(value)
        else if (code === 41) insSx  = parseFloat(value)
        else if (code === 42) insSy  = parseFloat(value)
        else if (code === 43) insSz  = parseFloat(value)
        else if (code === 50) insRot = parseFloat(value)
        break
    }
  }

  const rl = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity })
  let isCode = true, pendingCode = null

  for await (const line of rl) {
    const trimmed = line.trim()
    if (isCode) {
      const c = parseInt(trimmed, 10)
      if (!isNaN(c)) pendingCode = c
      isCode = false
    } else {
      if (pendingCode !== null) processCodeValue(pendingCode, trimmed)
      pendingCode = null; isCode = true
    }
  }
  if (entityType === 'INSERT' && insRef) commitInsert()
  return { blocks, inserts }
}

// ── Stacked-box merge (mirrors Dxf2020Preview.jsx) ───────────────────────

function detectStackedGroups(cabs) {
  const groups = {}
  for (const c of cabs) {
    if (c.panel || c.corner) continue
    const cat = c.mappedCategory || c.category
    if (cat !== 'base') continue  // wall/tall cabinets at same footprint are intentional
    const key = `${c.code}|${c.wall}|${Math.round(c.cx / 5) * 5}|${Math.round(c.cy / 5) * 5}`
    if (!groups[key]) groups[key] = []
    groups[key].push(c)
  }
  return Object.values(groups).filter(g => g.length > 1)
}

function applyStackedMerge(cabs) {
  const stackedGroups = detectStackedGroups(cabs)
  if (!stackedGroups.length) return cabs
  const mergedNames = new Set(stackedGroups.flatMap(g => g.map(c => c.blockName)))
  const added = new Set()
  const result = []
  for (const c of cabs) {
    if (!mergedNames.has(c.blockName)) {
      result.push(c)
    } else if (!added.has(c.blockName)) {
      const group = stackedGroups.find(g => g.some(x => x.blockName === c.blockName))
      if (group) {
        const sorted = [...group].sort((a, b) => a.z0 - b.z0)
        const bottom = sorted[0]
        const top    = sorted[sorted.length - 1]
        const totalH = (top.z0 + top.H) - bottom.z0
        const totalFronts = sorted.reduce((n, x) => n + (x.drawerCount || 0) + (x.doorCount || 0), 0)
        result.push({
          ...bottom,
          blockName:    `_merged_${sorted.map(x => x.blockName).join('_')}`,
          H:            totalH,
          drawerCount:  totalFronts || sorted.length,
          doorCount:    0,
          shelfCount:   0,
          fixedShelfCount: 0,
          frontSizes:   sorted.flatMap(x => x.frontSizes || []),
          _merged:      true,
          warnings:     [],
        })
        group.forEach(x => added.add(x.blockName))
      }
    }
  }
  return result
}

// ── Acceptance table (26 rows — 3 BF60 merged into 1 drawer unit) ─────────
// Columns: [#, code, W, H, D, wall, offset, elev, doors, glass, drawers, shelves, fixedShelves]

const SPEC = [
  // ── Wall A: sink ──────────────────────────────────────────────────────
  [ 1, 'BF90',     700,  740, 590, 'A',    28,  130, 2, 0, 0, 2, 0],
  [ 2, 'BF90',     900,  740, 590, 'A',   728,  130, 2, 0, 0, 2, 0],
  [ 3, 'BF90',    1200,  740, 590, 'A',  2268,  130, 2, 0, 0, 2, 0],
  [ 4, 'BFC90',    900,  740, 590, 'A|C', 3468, 130, 2, 0, 0, 2, 0],
  // ── Wall B: fridge/oven ───────────────────────────────────────────────
  [ 5, 'BF90',    1000,  740, 443, 'B',    20,  130, 2, 0, 0, 2, 0],
  // ── Wall C: hob ──────────────────────────────────────────────────────
  [ 6, 'BF90',     580,  740, 590, 'C',   900,  130, 1, 0, 0, 2, 0],
  [ 7, 'BO90',     900,  740, 590, 'C',  1480,  130, 0, 0, 1, 0, 0],
  // Rows 8/9/10 merged → one 3-drawer unit
  [ 8, 'BF60',     450,  740, 590, 'C',  2380,  130, 0, 0, 3, 0, 0],
  [ 9, 'BP90',     900,  740, 590, 'C',  2830,  130, 0, 0, 2, 0, 0],
  // ── Wall B: tall ─────────────────────────────────────────────────────
  [10, 'TAS60-OV', 600, 1500, 590, 'B',  1040,  130, 1, 0, 0, 2, 2],
  // ── Wall B: wall cabinets ─────────────────────────────────────────────
  [11, 'WE60',    1000, 1080, 300, 'B',    20, 1470, 2, 0, 0, 3, 0],
  [12, 'WE60',    1000,  500, 300, 'B',    20, 2550, 2, 0, 0, 3, 0],
  // ── Wall C: wall cabinets lower row ──────────────────────────────────
  [13, 'WE60',     900, 1080, 450, 'C',   130, 1470, 2, 0, 0, 3, 0],
  [14, 'WE60',     450, 1080, 450, 'C',  1030, 1470, 1, 1, 0, 3, 0],
  [15, 'WE60',     900, 1080, 450, 'C',  1480, 1470, 2, 0, 0, 3, 0],
  [16, 'WE60',     450, 1080, 450, 'C',  2380, 1470, 1, 1, 0, 3, 0],
  [17, 'WE60',     900, 1080, 450, 'C',  2830, 1470, 2, 0, 0, 3, 0],
  // ── Wall C: wall cabinets top boxes ──────────────────────────────────
  [18, 'WE60',     900,  500, 450, 'C',   130, 2550, 2, 0, 0, 3, 0],
  [19, 'WE60',     450,  500, 450, 'C',  1030, 2550, 1, 1, 0, 0, 0],
  [20, 'WE60',     900,  500, 280, 'C',  1480, 2550, 2, 2, 0, 0, 0],
  [21, 'WE60',     450,  500, 450, 'C',  2380, 2550, 1, 1, 0, 0, 0],
  [22, 'WE60',     900,  500, 450, 'C',  2830, 2550, 2, 0, 0, 3, 0],
  // ── Wall B: over fridge / oven tower ─────────────────────────────────
  [23, 'WM30',     920,  720, 300, 'B',  1640, 1830, 2, 0, 0, 2, 0],
  [24, 'WM90',     600,  920, 590, 'B',  1040, 1630, 1, 0, 0, 2, 0],
  [25, 'WM30',     920,  500, 300, 'B',  1640, 2550, 2, 0, 0, 1, 0],
  [26, 'WM90',     600,  500, 590, 'B',  1040, 2550, 1, 0, 0, 1, 0],
]

// After merging 3 BF60 → 1 (3 drawers, 0 doors, 0 shelves):
//   doors:   41 − 3  = 38   (3 BF60 doors become 3 drawers)
//   drawers:  3 + 3  = 6
//   shelves: 48 − 1  = 47   (bottom BF60 had 1 adj shelf)
const EXPECTED = { doors: 38, glass: 6, drawers: 6, shelves: 47, fixedShelves: 2,
                   panels: 18, appliances: 4, openings: 2, walls: 3 }
const DIM_TOL = 2  // mm, W/H/D

// ── Offsets along each wall ───────────────────────────────────────────────
// Spec convention: walls along X (A, B) are measured from their west end
// (lowest X of the run), wall C (along Y) from its corner with wall A (highest Y).
// Run = all cabinets and panels assigned to that wall.

function computeOffsets(items, walls) {
  const byId = Object.fromEntries(walls.map(w => [w.id, w]))
  const start = {}
  for (const it of items) {
    const w = byId[it.wall]
    if (!w || !it.bbox) continue
    const alongX = Math.abs(w.to[0] - w.from[0]) >= Math.abs(w.to[1] - w.from[1])
    const v = alongX ? it.bbox.minX : it.bbox.maxY
    start[it.wall] = start[it.wall] === undefined ? v
      : alongX ? Math.min(start[it.wall], v) : Math.max(start[it.wall], v)
  }
  for (const it of items) {
    const w = byId[it.wall]
    if (!w || !it.bbox || start[it.wall] === undefined) { it.offset = null; continue }
    const alongX = Math.abs(w.to[0] - w.from[0]) >= Math.abs(w.to[1] - w.from[1])
    it.offset = Math.round(alongX ? it.bbox.minX - start[it.wall] : start[it.wall] - it.bbox.maxY)
  }
}

// ── Matcher: same code + wall, nearest by offset and elevation ────────────

function wallOk(cab, specWall) {
  const allowed = specWall.split('|')
  if (allowed.includes(cab.wall)) return true
  return !!cab.cornerWalls?.some(w => allowed.includes(w))
}

function matchCabinets(cabs, specRows) {
  const pairs = []
  specRows.forEach((row, ri) => {
    const [, code, , , , specWall, specOff, specElev] = row
    cabs.forEach((cab, ci) => {
      if (cab.code !== code || !wallOk(cab, specWall)) return
      const cost = Math.abs((cab.offset ?? 1e6) - specOff) + Math.abs(cab.z0 - specElev)
      pairs.push({ ri, ci, cost })
    })
  })
  pairs.sort((a, b) => a.cost - b.cost)
  const rowTaken = new Map(), cabTaken = new Set()
  for (const p of pairs) {
    if (rowTaken.has(p.ri) || cabTaken.has(p.ci)) continue
    rowTaken.set(p.ri, p.ci); cabTaken.add(p.ci)
  }
  return {
    matches: specRows.map((row, ri) => ({ row, cab: rowTaken.has(ri) ? cabs[rowTaken.get(ri)] : null })),
    leftover: cabs.filter((_, ci) => !cabTaken.has(ci)),
  }
}

// ── Main ──────────────────────────────────────────────────────────────────

console.log(`\nParsing ${DXF_PATH} …`)
const t0 = Date.now()
const { blocks, inserts } = await parseDxf(DXF_PATH)
const elapsed = ((Date.now() - t0) / 1000).toFixed(1)
console.log(`Parsed in ${elapsed}s — ${Object.keys(blocks).length} blocks, ${inserts.length} inserts\n`)

const { cabinets: items, walls, wallSegments, ceilingHeight, openings, appliances } = analyze(blocks, inserts)
computeOffsets(items, walls)
const cabinets       = items.filter(c => !c.panel)
const panels         = items.filter(c => c.panel)
const mergedCabinets = applyStackedMerge(cabinets)

console.log(`Walls (${walls.length}):`)
for (const w of walls) {
  const isH = Math.abs(w.to[0] - w.from[0]) > Math.abs(w.to[1] - w.from[1])
  const len = Math.round(Math.max(Math.abs(w.to[0]-w.from[0]), Math.abs(w.to[1]-w.from[1])))
  const cross = Math.round(isH ? (w.from[1]+w.to[1])/2 : (w.from[0]+w.to[0])/2)
  console.log(`  ${w.id}: ${isH?'H':'V'} len=${len} cross=${cross} thick=${Math.round(w.thickness)}`)
}
console.log(`Cabinets: ${cabinets.length} → ${mergedCabinets.length} after merge  Panels: ${panels.length}  Appliances: ${appliances.length}  Openings: ${openings.length}`)
console.log()

const { matches, leftover } = matchCabinets(mergedCabinets, SPEC)

// ── Orientation check (#1) ────────────────────────────────────────────────
// After the Y-flip in the importer, the analyzer's wall labels must reflect:
//   Wall A = horizontal (sink), highest DXF Y → will be top of canvas
//   Wall B = horizontal (fridge/oven), lower DXF Y → will be bottom of canvas
//   Wall C = vertical (hob), highest DXF X → will be right of canvas
//   BFC90 (corner unit) is on wall A and near the high-X end of wall A
//     (i.e. in the top-right of the 2020 plan, same as the canvas after flip)

console.log('\nOrientation check (fix #1):')
let orientOk = true

function orientFail(msg) { console.log('  ✗ ' + msg); orientOk = false }
function orientPass(msg) { console.log('  ✓ ' + msg) }

const wallById = Object.fromEntries(walls.map(w => [w.id, w]))
const wA = wallById['A'], wB = wallById['B'], wC = wallById['C']

// A must exist and be horizontal
if (!wA) {
  orientFail('Wall A missing')
} else {
  const aIsH = Math.abs(wA.to[0] - wA.from[0]) >= Math.abs(wA.to[1] - wA.from[1])
  if (!aIsH) orientFail('Wall A should be horizontal (sink wall runs along X)')
  else orientPass('Wall A is horizontal')
}

// B must exist and be horizontal, at lower Y than A
if (!wB) {
  orientFail('Wall B missing')
} else if (wA && wB) {
  const aY = (wA.from[1] + wA.to[1]) / 2
  const bY = (wB.from[1] + wB.to[1]) / 2
  if (aY > bY) orientPass(`Wall A (Y≈${Math.round(aY)}) is higher than B (Y≈${Math.round(bY)}) — sink wall at top in DXF`)
  else orientFail(`Wall A (Y≈${Math.round(aY)}) should be higher than B (Y≈${Math.round(bY)})`)
}

// C must exist and be vertical
if (!wC) {
  orientFail('Wall C missing')
} else {
  const cIsV = Math.abs(wC.to[1] - wC.from[1]) > Math.abs(wC.to[0] - wC.from[0])
  if (!cIsV) orientFail('Wall C should be vertical (hob wall runs along Y)')
  else orientPass('Wall C is vertical')
  if (wA && wC) {
    // C should be on the high-X side of the room
    const cX = (wC.from[0] + wC.to[0]) / 2
    const aXMax = Math.max(wA.from[0], wA.to[0])
    if (Math.abs(cX - aXMax) < 200) orientPass(`Wall C (X≈${Math.round(cX)}) meets the east end of wall A`)
    else orientFail(`Wall C (X≈${Math.round(cX)}) should be near the east end of wall A (X≈${Math.round(aXMax)})`)
  }
}

// Walls as drawn: 6 faces incl. the step by the fridge, all joined end to end;
// window and door heights; the cladding board is not an end panel.
{
  const joined = wallSegments.every((s, i) => i === 0 ||
    Math.hypot(s.from[0] - wallSegments[i - 1].to[0], s.from[1] - wallSegments[i - 1].to[1]) < 1)
  if (wallSegments.length === 6 && joined) orientPass('6 joined wall faces (step on wall B kept)')
  else orientFail(`Expected 6 joined wall faces, got ${wallSegments.length}${joined ? '' : ' (not joined)'}`)
  if (ceilingHeight === 3270) orientPass('Ceiling height 3270')
  else orientFail(`Ceiling height ${ceilingHeight}, expected 3270`)
  const win = openings.find(o => o.openingType === 'window')
  if (win?.sill === 910 && win?.H === 1500) orientPass('Window sill 910, height 1500')
  else orientFail(`Window sill ${win?.sill}, height ${win?.H} (expected 910, 1500)`)
  const clad = items.filter(c => c.panelKind === 'cladding').map(c => c.blockName).join()
  const special = items.filter(c => ['Glass Door', 'Oven Tower', 'Sink'].includes(c.mappedSubtype))
    .map(c => `${c.blockName}:${c.mappedSubtype}`).sort().join()
  const expected = ['BF90-8:Sink', 'TAS60-OV-80:Oven Tower', 'WE60-140:Glass Door', 'WE60-142:Glass Door',
    'WE60-145:Glass Door', 'WE60-146:Glass Door', 'WE60-147:Glass Door'].sort().join()
  if (special === expected) orientPass('Sink, oven tower and 5 glass-door units recognised')
  else orientFail(`Special units: ${special}`)
  if (clad === 'WTESP-29') orientPass('WTESP-29 is wall cladding')
  else orientFail(`Cladding: "${clad}", expected WTESP-29`)
}

// BFC90 corner unit must be on wall A (or A|C) at the high-X end of wall A
const bfc = cabinets.find(c => c.code === 'BFC90')
if (!bfc) {
  orientFail('BFC90 corner unit not found')
} else if (wA) {
  const wallOkBfc = bfc.wall === 'A' || bfc.wall === 'C' || (bfc.cornerWalls || []).some(w => w === 'A' || w === 'C')
  if (!wallOkBfc) orientFail(`BFC90 is on wall ${bfc.wall} (expected A or C)`)
  else {
    const aXMax = Math.max(wA.from[0], wA.to[0])
    const dist = Math.abs((bfc.cx || bfc.bbox?.minX || 0) - aXMax)
    if (dist < 1500) orientPass(`BFC90 near east end of wall A (Δ${Math.round(dist)} mm) — top-right position confirmed`)
    else orientFail(`BFC90 is ${Math.round(dist)} mm from east end of wall A (expected < 1500 mm)`)
  }
}

console.log()

// ── Opening placement check (fix #1) ─────────────────────────────────────
// The analyzer assigns each opening to its nearest wall and reports cx/cy in
// DXF world coords. Verify the assignments and that each centre lies within
// the wall's extent (± 50 mm tolerance for reveal geometry).

console.log('Opening placement check (fix #1):')
let openingOk = true
function openFail(msg) { console.log('  ✗ ' + msg); openingOk = false }
function openPass(msg) { console.log('  ✓ ' + msg) }

const win  = openings.find(o => o.openingType === 'window')
const door = openings.find(o => o.openingType === 'door')

if (!win) {
  openFail('No window found')
} else {
  if (win.wall === 'A') openPass(`Window is on wall A (cx=${Math.round(win.cx)})`)
  else openFail(`Window is on wall ${win.wall} (expected A)`)
  if (wA) {
    const aXMin = Math.min(wA.from[0], wA.to[0])
    const aXMax = Math.max(wA.from[0], wA.to[0])
    if (win.cx >= aXMin - 50 && win.cx <= aXMax + 50)
      openPass(`Window cx=${Math.round(win.cx)} within wall A X range ${Math.round(aXMin)}–${Math.round(aXMax)}`)
    else
      openFail(`Window cx=${Math.round(win.cx)} outside wall A X range ${Math.round(aXMin)}–${Math.round(aXMax)}`)
  }
}

if (!door) {
  openFail('No door found')
} else {
  if (door.wall === 'C') openPass(`Door is on wall C (cy=${Math.round(door.cy)})`)
  else openFail(`Door is on wall ${door.wall} (expected C)`)
  if (wC) {
    const cYMin = Math.min(wC.from[1], wC.to[1])
    const cYMax = Math.max(wC.from[1], wC.to[1])
    if (door.cy >= cYMin - 50 && door.cy <= cYMax + 50)
      openPass(`Door cy=${Math.round(door.cy)} within wall C Y range ${Math.round(cYMin)}–${Math.round(cYMax)}`)
    else
      openFail(`Door cy=${Math.round(door.cy)} outside wall C Y range ${Math.round(cYMin)}–${Math.round(cYMax)}`)
  }
}

console.log()

// ── Floor elevation check (fix #1) ───────────────────────────────────────
// Floor units (base, corner, tall) should report z0 == specElev so the Python
// importer produces elevation = max(0, z0 − skirting_h) = 0 for base units
// and correct stacked-box elevations.

console.log('Floor elevation check (fix #1):')
let floorElevOk = true
const FLOOR_CATS = new Set(['base', 'corner', 'tall'])
for (const { row, cab: c } of matches) {
  if (!c) continue
  const [num, code, , , , , , specElev] = row
  const cat = c.mappedCategory || c.category
  if (!FLOOR_CATS.has(cat)) continue
  if (c.z0 !== specElev) {
    console.log(`  ✗ #${num} ${code}: z0=${c.z0} expected ${specElev}`)
    floorElevOk = false
  }
}
if (floorElevOk) console.log('  ✓ All floor units have correct z0 (Python converts to elevation 0)')
console.log()

// ── Panel proximity check (fix #2) ───────────────────────────────────────
// Every side panel's DXF bbox must touch a non-panel cabinet's bbox within 1 mm.

console.log('Panel proximity check (fix #2):')
let panelProximityOk = true

function bboxGapXY(a, b) {
  const gx = Math.max(a.minX - b.maxX, b.minX - a.maxX, 0)
  const gy = Math.max(a.minY - b.maxY, b.minY - a.maxY, 0)
  return Math.max(gx, gy)
}

const sidePanels = panels.filter(p => p.panelKind === 'side_panel' && p.bbox)
if (sidePanels.length === 0) {
  console.log('  (no side panels found)')
  panelProximityOk = false
}
const PENINSULA_SKIP_MM = 800  // panels this far from all cabinets are island waterfall ends
for (const p of sidePanels) {
  let minGap = Infinity
  for (const c of cabinets) {
    if (!c.bbox) continue
    const gap = bboxGapXY(p.bbox, c.bbox)
    if (gap < minGap) minGap = gap
  }
  if (minGap > PENINSULA_SKIP_MM) {
    console.log(`  — ${p.blockName}: ${Math.round(minGap)} mm from nearest cabinet (peninsula island — not imported)`)
    continue
  }
  if (minGap <= 1) {
    console.log(`  ✓ ${p.blockName}: ${minGap.toFixed(1)} mm from nearest cabinet`)
  } else {
    console.log(`  ✗ ${p.blockName}: ${minGap.toFixed(1)} mm from nearest cabinet (expected ≤ 1)`)
    panelProximityOk = false
  }
}
console.log()

// ── Comparison table ──────────────────────────────────────────────────────

function ck(got, exp, tol = 0) {
  if (got === null || got === undefined) return `✗(—)`
  return Math.abs(got - exp) <= tol ? '✓' : `✗(${got})`
}

console.log(
  ' #'.padEnd(4), 'Code'.padEnd(10), 'Wall'.padEnd(6), 'Off'.padEnd(6), 'Elev'.padEnd(6),
  'W'.padEnd(8), 'H'.padEnd(8), 'D'.padEnd(8),
  'Doors'.padEnd(7), 'Glass'.padEnd(7), 'Drw'.padEnd(6), 'Shelf'.padEnd(7), 'Fixed'
)
console.log('─'.repeat(100))

let rowMismatches = 0
const tot = { doors: 0, glass: 0, drawers: 0, shelves: 0, fixedShelves: 0 }

for (const { row, cab: c } of matches) {
  const [num, code, sW, sH, sD, sWall, sOff, sElev, sDoors, sGlass, sDrawers, sShelves, sFixed] = row
  if (!c) {
    console.log(`!${String(num).padStart(2)} ${code.padEnd(10)} MISSING`)
    rowMismatches++
    continue
  }

  const D = c.corner ? (c.legDepth ?? c.D) : c.D
  const cells = [
    wallOk(c, sWall) ? '✓' : `✗(${c.wall})`,
    String(c.offset ?? '—'),
    String(c.z0),
    ck(c.W, sW, DIM_TOL),
    ck(c.H, sH, DIM_TOL),
    ck(D, sD, DIM_TOL),
    ck(c.doorCount, sDoors),
    ck(c.glassDoorCount, sGlass),
    ck(c.drawerCount, sDrawers),
    ck(c.shelfCount, sShelves),
    ck(c.fixedShelfCount ?? 0, sFixed),
  ]
  const anyMiss = cells.some(v => v.startsWith('✗'))
  if (anyMiss) rowMismatches++

  tot.doors        += c.doorCount
  tot.glass        += c.glassDoorCount
  tot.drawers      += c.drawerCount
  tot.shelves      += c.shelfCount
  tot.fixedShelves += c.fixedShelfCount ?? 0

  const [cw, co, ce, ...rest] = cells
  console.log(
    `${anyMiss ? '!' : ' '}${String(num).padStart(2)} ${c.code.padEnd(10)} ${cw.padEnd(6)} ${co.padEnd(6)} ${ce.padEnd(6)} ` +
    rest.map((v, i) => v.padEnd(i < 3 ? 8 : i < 5 ? 7 : i < 6 ? 6 : 7)).join(' ')
  )
}

console.log('─'.repeat(100))
console.log()

// ── Totals ────────────────────────────────────────────────────────────────

const totals = [
  ['Doors',         tot.doors,          EXPECTED.doors],
  ['Glass doors',   tot.glass,          EXPECTED.glass],
  ['Drawers',       tot.drawers,        EXPECTED.drawers],
  ['Shelves (adj)', tot.shelves,        EXPECTED.shelves],
  ['Fixed shelves', tot.fixedShelves,   EXPECTED.fixedShelves],
  ['Panels',        panels.length,      EXPECTED.panels],
  ['Appliances',    appliances.length,  EXPECTED.appliances],
  ['Openings',      openings.length,    EXPECTED.openings],
  ['Walls',         walls.length,       EXPECTED.walls],
]
let totalMismatches = 0
console.log('Totals (matched rows; panels/appliances/openings/walls overall):')
for (const [label, got, exp] of totals) {
  const ok = got === exp
  if (!ok) totalMismatches++
  console.log(`  ${label.padEnd(14)} ${String(got).padStart(3)}  (spec ${String(exp).padStart(2)})  ${ok ? '✓' : '✗'}`)
}
console.log()
console.log(`Rows passing: ${SPEC.length - rowMismatches} / ${SPEC.length}`)

if (leftover.length) {
  console.log(`\nUnmatched cabinets (${leftover.length}):`)
  for (const c of leftover) {
    console.log(`  ${c.blockName.padEnd(14)} wall=${c.wall||'?'} off=${c.offset} W=${c.W} H=${c.H} D=${c.D} z0=${c.z0} doors=${c.doorCount} dr=${c.drawerCount} sh=${c.shelfCount}`)
  }
}

console.log(`\nPanels (${panels.length}):`)
for (const p of [...panels].sort((a, b) => (a.wall || '').localeCompare(b.wall || '') || a.z0 - b.z0)) {
  console.log(`  ${p.blockName.padEnd(10)} ${p.panelKind.padEnd(10)} wall=${p.wall||'?'} off=${String(p.offset).padStart(5)} W=${p.W} H=${p.H} D=${p.D} z0=${p.z0}`)
}

const warned = items.filter(c => c.warnings.length)
if (warned.length) {
  console.log('\nWarnings:')
  for (const c of warned) for (const w of c.warnings) console.log(`  ${c.blockName}: ${w}`)
}

const failed = rowMismatches > 0 || totalMismatches > 0 || leftover.length > 0 || !orientOk || !openingOk || !floorElevOk || !panelProximityOk
console.log(failed ? '\nFAIL' : '\nPASS')
process.exitCode = failed ? 1 : 0
