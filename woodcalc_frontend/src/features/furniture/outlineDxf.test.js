import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { evaluate, rectangleSource } from './editorOps'
import { measure, parseOutline } from './outline'
import { customDesignPieces } from './furniturePieces'
import { outlineEntities, pieceFrame, pieceOutlineDxf } from './outlineDxf'
import { designDxfFiles, designZip, pieceDxfFile } from './designExport'
import { cncExport, pieceDxf } from '../kitchen_planner/machining/cncExport'
import { partToDxf } from '../kitchen_planner/machining/dxf'

const headSource = {
  ...rectangleSource(1200, 650),
  contour: [
    { type: 'line', to: [1200, 0] },
    { type: 'line', to: [1200, 650] },
    { type: 'arc', to: [0, 650], center: [600, 2090], clockwise: true },
    { type: 'line', to: [0, 0] },
  ],
  corner_treatments: [0, 1, 2, 3].map((vertex) => ({ vertex, type: 'round', size: 40 })),
  holes: [
    { type: 'slot', cx: 150, cy: 500, length: 120, width: 30 },
    { type: 'slot', cx: 1050, cy: 500, length: 120, width: 30 },
  ],
}
const headOutline = evaluate(headSource).outline
const circleOutline = evaluate({ ...rectangleSource(400, 300), holes: [{ type: 'circle', cx: 200, cy: 150, diameter: 35 }] }).outline

const headPart = (extra) => ({
  id: 1, label: 'Headboard', material_sku: 'OAK18', material_name: 'Oak 18', thickness: '18.00',
  width: '1200.00', height: '631.20', outline: headOutline, edge_banding: {}, grain_direction: 'width',
  part_role: 'panel', excluded_from_bom: false, ...extra,
})
const roomWith = (parts) => ({ room_type: 'furniture', room_number: 3, custom_designs: [{ id: 10, name: 'Bunk bed', parts }] })
const headPiece = (extra, trimAllowance = 0) => customDesignPieces({ order_number: 'WO5' }, roomWith([headPart(extra)]), { trimAllowance })[0]

function parseDxf(text) {
  const lines = text.split('\n')
  const pairs = []
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i]), lines[i + 1]])
  const start = pairs.findIndex(([c, v]) => c === 2 && v === 'ENTITIES')
  const header = {}
  pairs.slice(0, start).forEach(([c, v], i, all) => {
    if (c === 9) header[v] = all.slice(i + 1, i + 4).filter(([k]) => [10, 20, 30].includes(k)).map(([, n]) => Number(n))
  })
  const layers = pairs.slice(0, start).filter(([c], i, all) => c === 2 && all[i - 1][1] === 'LAYER').map(([, v]) => v)
  const ents = []
  for (const [c, v] of pairs.slice(start + 1)) {
    if (c === 0) { if (v === 'ENDSEC') break; ents.push({ type: v, g: [] }); continue }
    ents[ents.length - 1].g.push([c, c === 8 ? v : Number(v)])
  }
  const val = (e, code) => e.g.find(([c]) => c === code)?.[1]
  return { header, layers, ents: ents.map((e) => ({ type: e.type, layer: val(e, 8), val: (code) => val(e, code), g: e.g })) }
}

const rad = (d) => (d * Math.PI) / 180
const near = (a, b, tol = 0.002) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol

function endpoints(e) {
  if (e.type === 'LINE') return [[e.val(10), e.val(20)], [e.val(11), e.val(21)]]
  const c = [e.val(10), e.val(20)]
  const r = e.val(40)
  const at = (deg) => [c[0] + r * Math.cos(rad(deg)), c[1] + r * Math.sin(rad(deg))]
  return [at(e.val(50)), at(e.val(51))]
}

function polylines(ents) {
  const out = []
  ents.forEach((e) => {
    if (e.type === 'POLYLINE') out.push({ layer: e.layer, closed: e.val(70), v: [] })
    else if (e.type === 'VERTEX') out[out.length - 1].v.push({ p: [e.val(10), e.val(20)], bulge: e.val(42) || 0 })
  })
  return out
}

function polylineArea({ v }) {
  let area = 0
  v.forEach(({ p, bulge }, i) => {
    const q = v[(i + 1) % v.length].p
    area += (p[0] * q[1] - q[0] * p[1]) / 2
    if (bulge) {
      const theta = 4 * Math.atan(bulge)
      const chord = Math.hypot(q[0] - p[0], q[1] - p[1])
      const r = chord / (2 * Math.sin(Math.abs(theta) / 2))
      area += Math.sign(theta) * (r * r / 2) * (Math.abs(theta) - Math.sin(Math.abs(theta)))
    }
  })
  return area
}

describe('outline DXF, lines and arcs', () => {
  const dxf = parseDxf(pieceOutlineDxf(headPiece(), { mode: 'lines' }))

  it('puts the contour on OUTLINE and the slots on HOLES as true ARC entities', () => {
    expect(dxf.layers).toEqual(['OUTLINE', 'HOLES'])
    const outline = dxf.ents.filter((e) => e.layer === 'OUTLINE')
    const holes = dxf.ents.filter((e) => e.layer === 'HOLES')
    const { contour, holes: holeLoops } = parseOutline(headOutline)
    expect(outline.map((e) => e.type)).toEqual(contour.map((s) => (s.kind === 'arc' ? 'ARC' : 'LINE')))
    expect(outline.filter((e) => e.type === 'ARC')).toHaveLength(5)
    expect(holes.map((e) => e.type).sort()).toEqual(['ARC', 'ARC', 'ARC', 'ARC', 'LINE', 'LINE', 'LINE', 'LINE'])
    expect(holeLoops).toHaveLength(2)
    expect(dxf.ents.some((e) => e.type === 'POLYLINE' || e.type === 'LWPOLYLINE')).toBe(false)
  })

  it('draws every segment between the outline points, arcs with the right center and radius', () => {
    const { contour, holes } = parseOutline(headOutline)
    const segs = [...contour, ...holes.flat()]
    segs.forEach((seg, i) => {
      const e = dxf.ents[i]
      const [a, b] = endpoints(e)
      const ends = e.type === 'ARC' && seg.clockwise ? [seg.p1, seg.p0] : [seg.p0, seg.p1]
      expect(near(a, ends[0]) && near(b, ends[1])).toBe(true)
      if (e.type === 'ARC') {
        expect(near([e.val(10), e.val(20)], seg.c)).toBe(true)
        expect(e.val(40)).toBeCloseTo(seg.r, 3)
      }
    })
  })

  it('keeps the large concave arc along the top', () => {
    const top = dxf.ents.filter((e) => e.type === 'ARC' && e.layer === 'OUTLINE').sort((a, b) => b.val(40) - a.val(40))[0]
    expect(top.val(40)).toBeCloseTo(1560, 3)
    expect(top.val(20)).toBeGreaterThan(631.2)
  })

  it('has extents equal to the finished size and the thickness', () => {
    expect(dxf.header.$EXTMIN).toEqual([0, 0, 0])
    expect(dxf.header.$EXTMAX).toEqual([1200, 631.2, 18])
  })

  it('writes a full circle hole as one CIRCLE', () => {
    const piece = customDesignPieces(null, roomWith([headPart({ width: '400.00', height: '300.00', outline: circleOutline })]))[0]
    const ents = parseDxf(pieceOutlineDxf(piece)).ents.filter((e) => e.layer === 'HOLES')
    expect(ents.map((e) => e.type)).toEqual(['CIRCLE'])
    expect([ents[0].val(10), ents[0].val(20), ents[0].val(40)]).toEqual([200, 150, 17.5])
  })
})

describe('outline DXF, one closed polyline', () => {
  const dxf = parseDxf(pieceOutlineDxf(headPiece(), { mode: 'polyline' }))
  const plines = polylines(dxf.ents)

  it('writes one closed polyline per loop with bulges for the arcs', () => {
    expect(plines.map((p) => [p.layer, p.closed])).toEqual([['OUTLINE', 1], ['HOLES', 1], ['HOLES', 1]])
    expect(dxf.ents.filter((e) => e.type === 'SEQEND')).toHaveLength(3)
    expect(dxf.ents.some((e) => e.type === 'LINE' || e.type === 'ARC')).toBe(false)
    const { contour } = parseOutline(headOutline)
    expect(plines[0].v).toHaveLength(contour.length)
    expect(plines[0].v.filter((v) => v.bulge !== 0)).toHaveLength(5)
    expect(plines[0].v.some((v) => v.bulge < 0)).toBe(true)
  })

  it('encloses the same area as the outline', () => {
    const m = measure(headOutline)
    const holes = plines.slice(1).reduce((s, p) => s + polylineArea(p), 0)
    expect(polylineArea(plines[0]) + holes).toBeCloseTo(m.area_mm2, 0)
  })

  it('writes a circle as a two-vertex polyline with half-circle bulges', () => {
    const piece = customDesignPieces(null, roomWith([headPart({ width: '400.00', height: '300.00', outline: circleOutline })]))[0]
    const hole = polylines(parseDxf(pieceOutlineDxf(piece, { mode: 'polyline' })).ents)[1]
    expect(hole.v.map((v) => Math.abs(v.bulge))).toEqual([1, 1])
  })
})

describe('outline DXF placement', () => {
  it('turns parts with grain along the height so X runs along the cut length', () => {
    const piece = headPiece({ grain_direction: 'height' })
    expect([piece.length, piece.width]).toEqual([631.2, 1200])
    const dxf = parseDxf(pieceOutlineDxf(piece))
    expect(dxf.header.$EXTMAX).toEqual([631.2, 1200, 18])
    const xs = dxf.ents.filter((e) => e.type === 'LINE').flatMap((e) => [e.val(10), e.val(11)])
    expect(Math.max(...xs)).toBeLessThanOrEqual(631.2)
  })

  it('offsets a shaped part by the trim allowance inside its cut size', () => {
    const piece = headPiece({}, 3)
    expect([piece.length, piece.width, piece.trim]).toEqual([1206, 637.2, 3])
    const dxf = parseDxf(pieceOutlineDxf(piece))
    expect(dxf.header.$EXTMIN).toEqual([3, 3, 0])
    expect(dxf.header.$EXTMAX).toEqual([1203, 634.2, 18])
    expect(pieceFrame(piece).map([0, 0])).toEqual([3, 3])
  })

  it('maps arcs without changing their direction', () => {
    const map = pieceFrame(headPiece({ grain_direction: 'height' })).map
    const plain = outlineEntities(headOutline)
    const turned = outlineEntities(headOutline, { map })
    expect(turned.map((e) => e[0])).toEqual(plain.map((e) => e[0]))
  })
})

describe('DXF downloads', () => {
  const room = roomWith([headPart(), headPart({ id: 2, label: 'Shelf', part_role: 'shelf', width: '400.00', height: '300.00', outline: circleOutline })])

  it('names part files by design and piece code', () => {
    const [head] = customDesignPieces(null, room)
    const file = pieceDxfFile(head)
    expect(file.name).toBe('Bunkbed-F1-PN1.dxf')
    expect(file.data).toContain('WoodCalc part Bunkbed-F1-PN1 1200 x 631.2 x 18 mm, shaped 1200 x 631.2')
  })

  it('zips one DXF per part of a design plus parts.csv', () => {
    const pieces = customDesignPieces(null, room)
    expect(designDxfFiles(pieces).map((f) => f.name)).toEqual(['Bunkbed-F1-PN1.dxf', 'Bunkbed-F1-SH1.dxf', 'parts.csv'])
    const zip = designZip(pieces, { mode: 'polyline' })
    expect(zip.name).toBe('Bunkbed-F1_DXF.zip')
    const dir = mkdtempSync(join(tmpdir(), 'dxf-'))
    writeFileSync(join(dir, 'out.zip'), zip.bytes)
    execFileSync('unzip', ['-q', join(dir, 'out.zip'), '-d', join(dir, 'x')])
    expect(readFileSync(join(dir, 'x', 'Bunkbed-F1-PN1.dxf'), 'utf8')).toContain('\nPOLYLINE\n')
    expect(readFileSync(join(dir, 'x', 'parts.csv'), 'utf8')).toContain('Bunkbed-F1-PN1,Bunk bed,Headboard,1200 x 631.2 x 18')
  })
})

describe('work order CNC export', () => {
  it('exports furniture pieces with their real outline and holes', () => {
    const out = cncExport({ order_number: 'WO5' }, roomWith([headPart()]), { dxfMode: 'lines' })
    expect(out.errors).toEqual([])
    expect(out.files.map((f) => f.name)).toEqual(['WO5-R3-F1-PN1.dxf', 'parts.csv'])
    const dxf = parseDxf(out.files[0].data)
    expect(dxf.ents.filter((e) => e.type === 'ARC')).toHaveLength(9)
    expect(dxf.ents.filter((e) => e.layer === 'HOLES')).toHaveLength(8)
    expect(out.files[0].data).toContain('WoodCalc part WO5-R3-F1-PN1 ')
  })

  it('honours the polyline option', () => {
    const out = cncExport({ order_number: 'WO5' }, roomWith([headPart()]), { dxfMode: 'polyline' })
    expect(polylines(parseDxf(out.files[0].data).ents)).toHaveLength(3)
  })

  it('leaves pieces without an outline on the rectangle writer', () => {
    const p = { id: 'WO1-R1-01-SL', length: 720, width: 560, thickness: 18, errors: [], part: null }
    expect(pieceDxf(p)).toBe(partToDxf({ length: 720, width: 560, thickness: 18, visibleFace: 'TOP', machining_ops: [], id: 'WO1-R1-01-SL' }))
  })
})
