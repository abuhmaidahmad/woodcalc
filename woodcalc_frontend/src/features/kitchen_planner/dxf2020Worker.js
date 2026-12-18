// Web Worker — streams and parses a 2020 Design ASCII DXF file.
// Never sends the file to the server; posts {type:'done', blocks, inserts} when complete.
//
// Vertex flag bits (group 70):
//   bit 6 (64)  = 3D polygon mesh vertex → bbox source
//   bit 7 (128) = face index record       → skip coords
//   bit 5 (32)  = 3D polyline vertex      → outline point (WT/PLS/WALL/WIN/DOOR blocks only)
//
// Memory contract: only bboxes are kept per mesh, never raw vertex lists.

const DECOR_LAYERS = new Set([
  '3D-OTHER',
  '3D-FLOOR DECORATIONS',
  '3D-LIGHTINGS',
  '3D-FLOOR MOUNTED ITEMS',
  '3D-TILES',
])

// Blocks whose outline (flag-32) vertices we want to keep.
function wantOutline(blockName) {
  if (!blockName) return false
  const code = blockName.replace(/-\d+$/, '')
  return (
    code === 'WT' || code.startsWith('WT-') ||
    code === 'PLS' || code.startsWith('PLS-') ||
    code.startsWith('WALL') ||  // matches WALL, WALL1, WALL-2, WALL1-3, etc.
    code.startsWith('WIN-') ||
    code.startsWith('DOOR-')
  )
}

let cancelled = false

self.onmessage = ({ data }) => {
  if (data.type === 'cancel') {
    cancelled = true
  } else if (data.type === 'parse') {
    parseDxf(data.file).catch(err => self.postMessage({ type: 'error', message: err.message }))
  }
}

async function parseDxf(file) {
  cancelled = false

  // Reject binary DXF before streaming
  const peek = await file.slice(0, 25).text()
  if (peek.startsWith('AutoCAD Binary DXF')) {
    self.postMessage({ type: 'error', message: 'Export as ASCII DXF from 2020 Design (File → Export → DXF)' })
    return
  }

  // Output containers
  const blocks = {}   // name → { meshes: Array<{layer, bbox, outline}> }
  const inserts = []  // { blockRef, x, y, z, sx, sy, sz, rot }

  // ── Parser state ──────────────────────────────────────────────────────────
  let section = null          // current DXF section name
  let blockName = null        // block being defined (inside BLOCKS section)
  let entityType = null       // current entity type string
  let codePending = null      // group code waiting for a value line

  // Current mesh (POLYLINE group)
  let meshLayer = null
  let meshBbox = null         // null = no active mesh
  let meshOutline = null      // null = not collecting outline
  let skipMesh = false        // true for decor-layer meshes

  // Current vertex
  let inVertex = false
  let vx = 0, vy = 0, vz = 0, vflags = 0

  // Current INSERT
  let insRef = null
  let insX = 0, insY = 0, insZ = 0
  let insSx = 1, insSy = 1, insSz = 1, insRot = 0

  let bytesRead = 0
  let lastProgressAt = 0
  const PROGRESS_EVERY = 1_048_576  // post progress every 1 MB

  // ── Helpers ───────────────────────────────────────────────────────────────

  function expandBbox(b, x, y, z) {
    if (x < b.minX) b.minX = x
    if (x > b.maxX) b.maxX = x
    if (y < b.minY) b.minY = y
    if (y > b.maxY) b.maxY = y
    if (z < b.minZ) b.minZ = z
    if (z > b.maxZ) b.maxZ = z
  }

  function commitVertex() {
    if (!inVertex || !meshBbox || skipMesh) { inVertex = false; return }
    if (vflags & 64) {        // 3D mesh vertex → update bbox
      expandBbox(meshBbox, vx, vy, vz)
    } else if (vflags & 32) { // 3D polyline vertex → outline
      if (meshOutline) meshOutline.push([vx, vy, vz])
    }
    // flag 128 alone = face record → coords not meaningful, skip
    inVertex = false
  }

  function commitMesh() {
    if (!blockName || !meshBbox) return
    // For outline-only polylines (walls), synthesise bbox from the outline points
    // so the mesh is committed and the outline reaches the analyzer.
    if (meshBbox.minX === Infinity && meshOutline?.length > 0) {
      for (const [ox, oy, oz] of meshOutline) expandBbox(meshBbox, ox, oy, oz || 0)
    }
    if (!skipMesh && meshBbox.minX < Infinity) {
      if (!blocks[blockName]) blocks[blockName] = { meshes: [] }
      blocks[blockName].meshes.push({
        layer: meshLayer,
        bbox: { ...meshBbox },
        outline: meshOutline,
      })
    }
    meshBbox = null; meshOutline = null; meshLayer = null; skipMesh = false
  }

  function commitInsert() {
    if (insRef) {
      inserts.push({
        blockRef: insRef,
        x: insX, y: insY, z: insZ,
        sx: insSx, sy: insSy, sz: insSz,
        rot: insRot,
      })
    }
    insRef = null; insX = 0; insY = 0; insZ = 0
    insSx = 1; insSy = 1; insSz = 1; insRot = 0
  }

  // ── Entity dispatch (called on code 0) ───────────────────────────────────

  function onEntity(value) {
    if (inVertex) commitVertex()
    if (entityType === 'INSERT') commitInsert()

    switch (value) {
      case 'SECTION':
        commitMesh()
        entityType = '__SECTION_HDR'
        break

      case 'ENDSEC':
        commitMesh()
        section = null; entityType = null; blockName = null
        break

      case 'BLOCK':
        commitMesh()
        entityType = '__BLOCK_HDR'
        break

      case 'ENDBLK':
        commitMesh()
        blockName = null; entityType = null
        break

      case 'POLYLINE':
        commitMesh()
        if (section === 'BLOCKS' && blockName) {
          entityType = 'POLYLINE'
          meshLayer = null; skipMesh = false
          meshBbox = {
            minX: Infinity, maxX: -Infinity,
            minY: Infinity, maxY: -Infinity,
            minZ: Infinity, maxZ: -Infinity,
          }
          meshOutline = wantOutline(blockName) ? [] : null
        } else {
          entityType = null
        }
        break

      case 'VERTEX':
        if (section === 'BLOCKS' && meshBbox !== null) {
          entityType = 'VERTEX'
          inVertex = true
          vx = 0; vy = 0; vz = 0; vflags = 0
        }
        break

      case 'SEQEND':
        commitMesh()
        entityType = 'SEQEND'
        break

      case 'INSERT':
        if (section === 'ENTITIES') {
          entityType = 'INSERT'
          insRef = null; insX = 0; insY = 0; insZ = 0
          insSx = 1; insSy = 1; insSz = 1; insRot = 0
        } else {
          entityType = null
        }
        break

      default:
        // Other entity types (LINE, ARC, 3DFACE, ATTRIB…) — ignore
        if (entityType === 'INSERT') commitInsert()  // shouldn't happen, but guard
        entityType = null
        break
    }
  }

  // ── Group code / value handler ────────────────────────────────────────────

  function processCodeValue(code, value) {
    if (code === 0) { onEntity(value); return }

    switch (entityType) {
      case '__SECTION_HDR':
        if (code === 2) section = value
        break

      case '__BLOCK_HDR':
        // code 2 = block name
        if (code === 2) { blockName = value; entityType = null }
        break

      case 'POLYLINE':
        if (code === 8) {
          meshLayer = value
          if (DECOR_LAYERS.has(value)) skipMesh = true
        }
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

  // ── Stream the file ───────────────────────────────────────────────────────

  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader()
  let tail = ''

  try {
    while (true) {
      if (cancelled) {
        reader.cancel()
        self.postMessage({ type: 'cancelled' })
        return
      }

      const { value, done } = await reader.read()
      if (done) break

      bytesRead += value.length  // approx (DXF is ASCII, one byte per char)

      const buf = tail + value
      let pos = 0

      while (true) {
        const nl = buf.indexOf('\n', pos)
        if (nl === -1) { tail = buf.slice(pos); break }

        const line = buf.slice(pos, nl).replace(/\r$/, '')
        pos = nl + 1

        if (codePending === null) {
          const c = parseInt(line, 10)
          if (!isNaN(c)) codePending = c
        } else {
          processCodeValue(codePending, line)
          codePending = null
        }
      }

      if (bytesRead - lastProgressAt >= PROGRESS_EVERY) {
        lastProgressAt = bytesRead
        self.postMessage({ type: 'progress', bytes: bytesRead, total: file.size })
      }
    }

    // Handle tail (file with no trailing newline)
    if (tail.trim() && codePending !== null) {
      processCodeValue(codePending, tail.trim())
    }

    // Flush any pending INSERT at EOF
    if (entityType === 'INSERT' && insRef) commitInsert()

    self.postMessage({ type: 'done', blocks, inserts })

  } catch (err) {
    self.postMessage({ type: 'error', message: err.message })
  }
}
