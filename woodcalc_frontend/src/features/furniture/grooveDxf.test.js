import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { evaluate, rectangleSource } from './editorOps'
import { customDesignPieces } from './furniturePieces'
import { grooveLayer, grooveTable, pieceOutlineDxf } from './outlineDxf'
import { designDxfFiles } from './designExport'
import { partGrooves } from './features'
import { cncExport, toolsCsv, grooveToolRows } from '../kitchen_planner/machining/cncExport'
import { endpoints, parseDxf, polylines } from './dxfRead.testutil'

const CASES = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/feature_cases.json', import.meta.url), 'utf8'))
const caseNamed = (name) => CASES.find((c) => c.name === name)

const sheet = evaluate(rectangleSource(1200, 2400)).outline
const curved = evaluate(caseNamed('spacing_along_curved_top').outline_source).outline
const vArray = (patch = {}) => ({ id: 'a1', type: 'flute_array', profile: 'v', angle: 90, depth: 3, bit: 'V90', spacing: 30, direction: 'vertical', ...patch })

const part = (extra) => ({
  id: 1, label: 'Wall panel', material_sku: 'OAK18', material_name: 'Oak 18', thickness: '18.00',
  width: '1200.00', height: '2400.00', outline: sheet, edge_banding: {}, grain_direction: 'none',
  part_role: 'panel', excluded_from_bom: false, features: [vArray()], ...extra,
})
const room = (parts) => ({ room_type: 'furniture', room_number: 2, custom_designs: [{ id: 5, name: 'Fluted wall', parts }] })
const pieceOf = (extra, trimAllowance = 0) => customDesignPieces({ order_number: 'WO8' }, room([part(extra)]), { trimAllowance })[0]
const byLayer = (dxf, layer) => dxf.ents.filter((e) => e.layer === layer)

describe('acceptance a: 1200 x 2400 sheet, 90 degree V-grooves every 30 mm at 3 mm depth', () => {
  const piece = pieceOf()
  const text = pieceOutlineDxf(piece, { mode: 'lines' })
  const dxf = parseDxf(text)

  it('exports 39 lines on layer VGROOVE_90_3, one per groove, edge to edge', () => {
    const grooves = byLayer(dxf, 'VGROOVE_90_3')
    expect(grooves).toHaveLength(39)
    expect(grooves.every((e) => e.type === 'LINE')).toBe(true)
    const xs = grooves.map((e) => e.val(10)).sort((a, b) => a - b)
    expect(xs).toEqual(Array.from({ length: 39 }, (_, i) => 30 * (i + 1)))
    grooves.forEach((e) => {
      expect(e.val(11)).toBe(e.val(10))
      expect([e.val(20), e.val(21)].sort((a, b) => a - b)).toEqual([0, 2400])
    })
  })

  it('keeps the outline and its layers unchanged and adds only the groove layer', () => {
    const plain = parseDxf(pieceOutlineDxf({ ...piece, features: [] }, { mode: 'lines' }))
    expect(byLayer(dxf, 'OUTLINE_D6_Z18').map((e) => e.g)).toEqual(byLayer(plain, 'OUTLINE_D6_Z18').map((e) => e.g))
    expect(dxf.layers).toEqual(['OUTLINE_D6_Z18', 'VGROOVE_90_3'])
    expect(dxf.ents).toHaveLength(4 + 39)
  })

  it('writes the side table of layer, bit and depth', () => {
    expect(text).toContain('\n999\nTOOLS: layer | tool | bit | depth mm | cut width mm | face | count | length mm\n')
    expect(text).toContain('\n999\nOUTLINE_D6_Z18 | cutter 6 mm | - | 18 | 6 | through | 1 | 7200\n')
    expect(text).toContain('\n999\nVGROOVE_90_3 | V 90 deg | V90 | 3 | 6 | front | 39 | 93600\n')
  })

  it('writes one open polyline per groove in polyline mode', () => {
    const lines = polylines(parseDxf(pieceOutlineDxf(piece, { mode: 'polyline' })).ents).filter((p) => p.layer === 'VGROOVE_90_3')
    expect(lines).toHaveLength(39)
    lines.forEach((p) => {
      expect(p.closed).toBe(0)
      expect(p.v).toHaveLength(2)
    })
  })

  it('puts tools.csv next to the DXF files and reports the totals on the piece', () => {
    expect(piece.grooveCount).toBe(39)
    expect(piece.grooveLength).toBe(93600)
    const files = designDxfFiles([piece])
    expect(files.map((f) => f.name)).toEqual(['Flutedwall-F1-PN1.dxf', 'parts.csv', 'tools.csv'])
    const csv = files[2].data
    expect(csv).toContain('Part ID,Layer,Profile,V angle (deg),Tool width (mm),Bit,Depth (mm),Cut width (mm),Face,Grooves,Length (mm)')
    expect(csv).toContain('\r\nFlutedwall-F1-PN1,VGROOVE_90_3,v,90,,V90,3,6,front,39,93600\r\n')
  })

  it('adds tools.csv to the work order CNC export too', () => {
    const out = cncExport({ order_number: 'WO8' }, room([part()]), { dxfMode: 'lines' })
    expect(out.errors).toEqual([])
    expect(out.files.map((f) => f.name)).toEqual(['WO8-R2-F1-PN1.dxf', 'parts.csv', 'tools.csv'])
    expect(byLayer(parseDxf(out.files[0].data), 'VGROOVE_90_3')).toHaveLength(39)
  })
})

describe('acceptance b: the same sheet with a curved top keeps equal spacing along the arc', () => {
  const trim = 3
  const piece = pieceOf({ outline: curved, features: [vArray({ spacing_along: 'arc' })] }, trim)
  const dxf = parseDxf(pieceOutlineDxf(piece, { mode: 'lines' }))
  const grooves = byLayer(dxf, 'VGROOVE_90_3')
  const centre = [600 + trim, 1650 + trim]
  const r = 750

  it('exports 47 vertical grooves on VGROOVE_90_3', () => {
    expect(piece.irregular).toBe(true)
    expect(grooves).toHaveLength(47)
    grooves.forEach((e) => expect(e.val(11)).toBeCloseTo(e.val(10), 6))
  })

  it('places the grooves 30 mm apart measured along the arc', () => {
    const tops = grooves.map((e) => endpoints(e).reduce((a, b) => (a[1] > b[1] ? a : b)))
    tops.forEach((p) => expect(Math.hypot(p[0] - centre[0], p[1] - centre[1])).toBeCloseTo(r, 2))
    const angles = tops.map((p) => Math.atan2(p[1] - centre[1], p[0] - centre[0])).sort((a, b) => a - b)
    const gaps = angles.slice(1).map((a, i) => (a - angles[i]) * r)
    gaps.forEach((g) => expect(g).toBeCloseTo(30, 2))
    const xs = grooves.map((e) => e.val(10)).sort((a, b) => a - b)
    const straight = xs.slice(1).map((x, i) => x - xs[i])
    expect(Math.max(...straight) - Math.min(...straight)).toBeGreaterThan(5)
  })

  it('reaches from the bottom edge to the arc, offset by the trim', () => {
    grooves.forEach((e) => expect(Math.min(...endpoints(e).map((p) => p[1]))).toBeCloseTo(trim, 6))
  })
})

describe('groove layers', () => {
  it('names one layer per tool and depth, with the back face apart', () => {
    expect(grooveLayer({ profile: 'v', angle: 90, depth: 3 })).toBe('VGROOVE_90_3')
    expect(grooveLayer({ profile: 'v', angle: 120, depth: 2.5, face: 'back' })).toBe('VGROOVE_120_2_5_BACK')
    expect(grooveLayer({ profile: 'flat', width: 6, depth: 4 })).toBe('FLATGROOVE_6_4')
    expect(grooveLayer({ profile: 'round', width: 8, depth: 3 })).toBe('ROUNDGROOVE_8_3')
  })

  it('merges features with the same tool and depth into one layer and lists both bits', () => {
    const features = [vArray({ id: 'a', count: 3, bit: 'V90 A' }), vArray({ id: 'b', count: 3, direction: 'horizontal', bit: 'V90 B' }), vArray({ id: 'c', depth: 2, count: 2, bit: 'V90 A' })]
    const table = grooveTable(partGrooves({ features, outline: sheet, thickness: 18 }).resolved)
    expect(table.map((t) => [t.layer, t.bit, t.count])).toEqual([['VGROOVE_90_3', 'V90 A / V90 B', 6], ['VGROOVE_90_2', 'V90 A', 2]])
  })

  it('exports explicit arc grooves as ARC entities in lines mode and bulges in polyline mode', () => {
    const arc = { id: 'g1', type: 'groove', profile: 'round', width: 8, depth: 3, face: 'back', path: { from: [300, 1200], segments: [{ type: 'arc', to: [900, 1200], center: [600, 1200], clockwise: true }] } }
    const piece = pieceOf({ features: [arc] })
    const lines = parseDxf(pieceOutlineDxf(piece, { mode: 'lines' }))
    const ents = byLayer(lines, 'ROUNDGROOVE_8_3_BACK')
    expect(ents.map((e) => e.type)).toEqual(['ARC'])
    expect([ents[0].val(10), ents[0].val(20), ents[0].val(40)]).toEqual([600, 1200, 300])
    const poly = polylines(parseDxf(pieceOutlineDxf(piece, { mode: 'polyline' })).ents).find((p) => p.layer === 'ROUNDGROOVE_8_3_BACK')
    expect(poly.v.map((v) => v.bulge)).toEqual([-1, 0])
  })

  it('maps grooves with the grain rotation like the outline', () => {
    const piece = pieceOf({ grain_direction: 'height', features: [vArray({ count: 1 })] })
    const [line] = byLayer(parseDxf(pieceOutlineDxf(piece, { mode: 'lines' })), 'VGROOVE_90_3')
    expect([line.val(20), line.val(21)]).toEqual([600, 600])
    expect([line.val(10), line.val(11)].sort((a, b) => a - b)).toEqual([0, 2400])
  })

  it('reports invalid grooves as a piece error and leaves them out of the DXF', () => {
    const piece = pieceOf({ features: [vArray({ depth: 18 })] })
    expect(piece.errors).toEqual(['Groove array 1: depth 18 mm must be less than the part thickness 18 mm.'])
    expect(parseDxf(pieceOutlineDxf(piece)).layers).toEqual(['OUTLINE_D6_Z18'])
    expect(grooveToolRows([piece])).toEqual([])
  })

  it('writes no tools.csv when no piece has grooves', () => {
    expect(designDxfFiles([pieceOf({ features: [] })]).map((f) => f.name)).not.toContain('tools.csv')
    expect(toolsCsv([]).trim()).toContain('Part ID,Layer')
  })
})
