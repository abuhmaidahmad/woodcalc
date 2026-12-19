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

// ── Acceptance table ──────────────────────────────────────────────────────
// Columns: [#, code, W, H, D, wall, doors, glass, drawers, shelves]
// Tolerances used: W/H/D ±60mm, door/drawer/shelf counts exact (tol=0 or 1).

const SPEC = [
  // ── Wall A: sink ──────────────────────────────────────────────────────
  [ 1, 'BF90',    700,  740, 590, 'A', 2, 0, 0, 2],
  [ 2, 'BF90',    900,  740, 590, 'A', 2, 0, 0, 2],
  [ 3, 'BF90',   1200,  740, 590, 'A', 2, 0, 0, 2],
  [ 4, 'BFC90',   900,  740, 590, 'A', 2, 0, 0, 2],  // corner: D tolerance relaxed
  // ── Wall B: fridge/oven ───────────────────────────────────────────────
  [ 5, 'BF90',   1000,  740, 443, 'B', 2, 0, 0, 2],
  // ── Wall C: hob ──────────────────────────────────────────────────────
  [ 6, 'BF90',    580,  740, 590, 'C', 1, 0, 0, 2],
  [ 7, 'BO90',    900,  740, 590, 'C', 0, 0, 1, 0],
  [ 8, 'BF60',    450,  370, 590, 'C', 1, 0, 0, 1],
  [ 9, 'BF60',    450,  180, 590, 'C', 1, 0, 0, 0],
  [10, 'BF60',    450,  190, 590, 'C', 1, 0, 0, 0],
  [11, 'BP90',    900,  740, 590, 'C', 0, 0, 2, 0],
  // ── Wall B: tall ─────────────────────────────────────────────────────
  [12, 'TAS60-OV',600, 1500, 590, 'B', 1, 0, 0, 2],
  // ── Wall B: wall cabinets (over fridge/oven) ──────────────────────────
  [13, 'WE60',   1000, 1080, 300, 'B', 2, 0, 0, 3],
  [14, 'WE60',   1000,  500, 300, 'B', 2, 0, 0, 3],
  // ── Wall C: wall cabinets lower row ──────────────────────────────────
  [15, 'WE60',    900, 1080, 450, 'C', 2, 0, 0, 3],
  [16, 'WE60',    450, 1080, 450, 'C', 1, 1, 0, 3],
  [17, 'WE60',    900, 1080, 450, 'C', 2, 0, 0, 3],
  [18, 'WE60',    450, 1080, 450, 'C', 1, 1, 0, 3],
  [19, 'WE60',    900, 1080, 450, 'C', 2, 0, 0, 3],
  // ── Wall C: wall cabinets upper row ──────────────────────────────────
  [20, 'WE60',    900,  500, 450, 'C', 2, 0, 0, 3],
  [21, 'WE60',    450,  500, 450, 'C', 1, 1, 0, 0],
  [22, 'WE60',    450,  500, 280, 'C', 2, 2, 0, 0],
  [23, 'WE60',    450,  500, 450, 'C', 1, 1, 0, 0],
  [24, 'WE60',    900,  500, 450, 'C', 2, 0, 0, 3],
  // ── Wall B: wall over fridge/oven tower ──────────────────────────────
  [25, 'WM30',    920,  720, 300, 'B', 2, 0, 0, 2],
  [26, 'WM90',    600,  920, 590, 'B', 1, 0, 0, 2],
  [27, 'WM30',    920,  500, 300, 'B', 2, 0, 0, 1],
  [28, 'WM90',    600,  500, 590, 'B', 1, 0, 0, 1],
]

// ── Greedy matcher ────────────────────────────────────────────────────────

function score(cab, specW, specH, specD, specWall) {
  const wallPenalty = cab.wall === specWall ? 0 : 500
  return wallPenalty + Math.abs(cab.W - specW) + Math.abs(cab.H - specH) + Math.abs(cab.D - specD)
}

function matchCabinets(allCabs, specRows) {
  const unmatched = new Set(allCabs.map((_, i) => i))
  const matches = []

  for (const row of specRows) {
    const [num, code, specW, specH, specD, specWall] = row
    // Candidates: same code, not yet matched
    const candidates = [...unmatched]
      .map(i => ({ i, cab: allCabs[i], s: score(allCabs[i], specW, specH, specD, specWall) }))
      .filter(({ cab }) => cab.code === code)
      .sort((a, b) => a.s - b.s)

    if (candidates.length) {
      const { i, cab } = candidates[0]
      unmatched.delete(i)
      matches.push({ row, cab })
    } else {
      matches.push({ row, cab: null })
    }
  }

  return { matches, leftover: [...unmatched].map(i => allCabs[i]) }
}

// ── Main ──────────────────────────────────────────────────────────────────

console.log(`\nParsing ${DXF_PATH} …`)
const t0 = Date.now()
const { blocks, inserts } = await parseDxf(DXF_PATH)
const elapsed = ((Date.now() - t0) / 1000).toFixed(1)
console.log(`Parsed in ${elapsed}s — ${Object.keys(blocks).length} blocks, ${inserts.length} inserts\n`)

const { cabinets, walls, openings, appliances, stats } = analyze(blocks, inserts)

console.log(`Walls (${walls.length}):`)
for (const w of walls) {
  const isH = Math.abs(w.to[0] - w.from[0]) > Math.abs(w.to[1] - w.from[1])
  const len = Math.round(Math.max(Math.abs(w.to[0]-w.from[0]), Math.abs(w.to[1]-w.from[1])))
  const cross = Math.round(isH ? (w.from[1]+w.to[1])/2 : (w.from[0]+w.to[0])/2)
  console.log(`  ${w.id}: ${isH?'H':'V'} len=${len} cross=${cross} thick=${Math.round(w.thickness)}`)
}
console.log(`Cabinets: ${cabinets.length}  Appliances: ${appliances.length}  Openings: ${openings.length}`)
console.log()

const { matches, leftover } = matchCabinets(cabinets, SPEC)

// ── Print comparison table ──────────────────────────────────────────────

const DIM_TOL  = 60  // mm — W/H/D
const SHF_TOL  = 1   // ± 1 shelf (top/bottom panel detection varies)

function ck(got, exp, tol) {
  if (exp === null || exp === undefined) return '—  '
  return Math.abs(got - exp) <= tol ? '✓  ' : `✗(${got})`
}
function ckExact(got, exp) {
  return got === exp ? '✓  ' : `✗(${got})`
}

console.log(
  '#'.padStart(2), 'Code'.padEnd(10), 'Wall',
  'W'.padEnd(10), 'H'.padEnd(10), 'D'.padEnd(10),
  'Doors'.padEnd(7), 'Glass'.padEnd(7), 'Drawers'.padEnd(8), 'Shelves'
)
console.log('─'.repeat(90))

let rowMismatches = 0
let totalDoors = 0, totalGlass = 0, totalDrawers = 0, totalShelves = 0

for (const { row, cab: c } of matches) {
  const [num, code, specW, specH, specD, specWall, specDoors, specGlass, specDrawers, specShelves] = row

  if (!c) {
    const [num2, code2] = row
    console.log(`! ${String(num2).padStart(2)} ${code2.padEnd(10)} —    MISSING`)
    rowMismatches++
    continue
  }

  const wOk  = ck(c.W, specW, DIM_TOL)
  const hOk  = ck(c.H, specH, DIM_TOL)
  const dOk  = code === 'BFC90' ? ck(c.D, specD, 350) : ck(c.D, specD, DIM_TOL)
  const wallOk = c.wall === specWall ? '✓' : `✗(${c.wall})`
  const doorsOk   = ckExact(c.doorCount,    specDoors)
  const glassOk   = ckExact(c.glassDoorCount, specGlass)
  const drawersOk = ckExact(c.drawerCount,  specDrawers)
  const shelvesOk = ck(c.shelfCount, specShelves, SHF_TOL)

  const anyMiss = [wOk, hOk, dOk, wallOk, doorsOk, glassOk, drawersOk, shelvesOk].some(v => v.startsWith('✗'))
  if (anyMiss) rowMismatches++

  totalDoors   += c.doorCount
  totalGlass   += c.glassDoorCount
  totalDrawers += c.drawerCount
  totalShelves += c.shelfCount

  const mark = anyMiss ? '!' : ' '
  console.log(
    `${mark}${String(num).padStart(2)} ${c.code.padEnd(10)} ${wallOk.padEnd(5)}` +
    ` ${wOk.padEnd(10)} ${hOk.padEnd(10)} ${dOk.padEnd(10)}` +
    ` ${doorsOk.padEnd(7)} ${glassOk.padEnd(7)} ${drawersOk.padEnd(8)} ${shelvesOk}`
  )
}

console.log('─'.repeat(90))
console.log()

// ── Totals ──────────────────────────────────────────────────────────────

console.log('Totals (matched rows only):')
console.log(`  Doors:   ${String(totalDoors).padStart(3)}  (spec 41)  ${totalDoors   === 41 ? '✓' : '✗'}`)
console.log(`  Glass:   ${String(totalGlass).padStart(3)}  (spec  6)  ${totalGlass   ===  6 ? '✓' : '✗'}`)
console.log(`  Drawers: ${String(totalDrawers).padStart(3)}  (spec  3)  ${totalDrawers ===  3 ? '✓' : '✗'}`)
console.log(`  Shelves: ${String(totalShelves).padStart(3)}  (spec 48)  ${totalShelves === 48 ? '✓' : '✗'}`)
console.log()
console.log(`Rows with mismatches: ${rowMismatches} / ${SPEC.length}`)

if (leftover.length) {
  console.log(`\nUnmatched cabinets (${leftover.length}):`)
  for (const c of leftover) {
    console.log(`  ${c.code.padEnd(14)} wall=${c.wall||'?'} W=${c.W} H=${c.H} D=${c.D} z0=${c.z0} doors=${c.doorCount} dr=${c.drawerCount} sh=${c.shelfCount}`)
  }
}

console.log('\nAll cabinets (sorted wall/z0/offset):')
const wallOrder = { A:0, B:1, C:2 }
const all = [...cabinets].sort((a,b) => {
  const wd = (wallOrder[a.wall]??9) - (wallOrder[b.wall]??9)
  if (wd) return wd
  const zd = a.z0 - b.z0
  if (Math.abs(zd) > 50) return zd
  return a.cx - b.cx
})
for (const c of all) {
  console.log(
    `  ${c.code.padEnd(14)} wall=${c.wall||'?'} W=${String(c.W).padStart(4)} H=${String(c.H).padStart(4)}` +
    ` D=${String(c.D).padStart(4)} z0=${String(c.z0).padStart(4)} rot=${c.rotation}` +
    ` doors=${c.doorCount} gl=${c.glassDoorCount} dr=${c.drawerCount} sh=${c.shelfCount}` +
    ` cx=${Math.round(c.cx)} cy=${Math.round(c.cy)}`
  )
}
