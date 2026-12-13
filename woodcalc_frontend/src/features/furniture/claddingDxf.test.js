import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { customDesignPieces } from './furniturePieces'
import { cutLayers, pieceOutlineDxf, toolTag } from './outlineDxf'
import { designDxfFiles } from './designExport'
import { rectangleOutline } from './cladding'
import { evaluate } from './editorOps'
import { parseDxf } from './dxfRead.testutil'

const CASES = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/cladding_cases.json', import.meta.url), 'utf8'))
const FEATURES = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/feature_cases.json', import.meta.url), 'utf8'))
const TOOL = { diameter: 6, name: '' }

function designOf(name) {
  const c = CASES.find((x) => x.name === name)
  const parts = c.expected.parts.map((p, i) => ({
    id: i + 1, label: p.label, material_sku: 'OAK18', material_name: 'Oak 18', thickness: String(p.thickness),
    width: String(p.width), height: String(p.height), outline: rectangleOutline(p.width, p.height), features: p.features,
    bend: p.bend, edge_banding: {}, grain_direction: p.grain_direction, part_role: p.part_role, excluded_from_bom: false,
  }))
  return { id: 9, name: 'Wall', template_key: 'cladding', parameters: c.spec, parts }
}
const piecesOf = (name) => customDesignPieces({ order_number: 'WO1' }, { room_number: 1, custom_designs: [designOf(name)] })
const layer = (dxf, name) => dxf.ents.filter((e) => e.layer === name)

describe('cladding acceptance (a): 2400 x 2800 mixed strips with 8 mm gaps', () => {
  const pieces = piecesOf('acceptance_a_mixed_strips_with_gaps')

  it('puts every strip and trim part in the cut list', () => {
    expect(pieces).toHaveLength(22)
    const strips = pieces.filter((p) => p.label.startsWith('Strip'))
    expect(strips).toHaveLength(18)
    expect(strips.slice(0, 3).map((p) => [p.finishedWidth, p.finishedHeight])).toEqual([[120, 2604], [60, 2604], [200, 2604]])
    expect(strips[17].finishedWidth).toBe(184)
    expect(pieces.filter((p) => p.code.startsWith('TM')).map((p) => p.label)).toEqual(['Bottom rail', 'Top rail', 'Left return', 'Right return'])
  })

  it('exports one outline per strip', () => {
    const files = designDxfFiles(pieces, { mode: 'lines' })
    const dxfs = files.filter((f) => f.name.endsWith('.dxf'))
    expect(dxfs).toHaveLength(22)
    dxfs.forEach((f) => {
      const dxf = parseDxf(f.data)
      expect(dxf.layers).toEqual(['OUTLINE_D6_Z18'])
      expect(layer(dxf, 'OUTLINE_D6_Z18')).toHaveLength(4)
    })
    expect(files.map((f) => f.name)).not.toContain('tools.csv')
  })
})

describe('cladding acceptance (b): 1200 x 2400 sheet, V90 every 30 mm, 3 mm deep', () => {
  const [piece] = piecesOf('acceptance_b_vgroove_sheet')
  const text = pieceOutlineDxf(piece, { mode: 'lines', tool: TOOL })
  const dxf = parseDxf(text)

  it('exports the V-groove layer with 39 lines', () => {
    expect(dxf.layers).toEqual(['OUTLINE_D6_Z18', 'VGROOVE_90_3'])
    expect(layer(dxf, 'VGROOVE_90_3')).toHaveLength(39)
    expect(piece.grainDirection).toBe('height')
    const xs = layer(dxf, 'VGROOVE_90_3').map((e) => 1200 - e.val(20)).sort((a, b) => a - b)
    expect(xs).toEqual(Array.from({ length: 39 }, (_, i) => 30 * (i + 1)))
  })

  it('writes the side table with outline and groove tools and depths', () => {
    expect(text).toContain('\n999\nOUTLINE_D6_Z18 | cutter 6 mm | - | 18 | 6 | through | 1 | 7200\n')
    expect(text).toContain('\n999\nVGROOVE_90_3 | V 90 deg | V90 | 3 | 6 | front | 39 | 93600\n')
  })
})

describe('cladding acceptance (c): the same sheet with a 600 mm arc depth', () => {
  const [piece] = piecesOf('acceptance_c_curved_vgroove_sheet')
  const dxf = parseDxf(pieceOutlineDxf(piece, { mode: 'lines', tool: TOOL }))

  it('cuts the sheet flat at the unrolled width with grooves every 30 mm', () => {
    expect(piece.finishedWidth).toBe(1884.96)
    const xs = layer(dxf, 'VGROOVE_90_3').map((e) => piece.finishedWidth - e.val(20)).sort((a, b) => a - b)
    expect(xs).toHaveLength(62)
    xs.slice(1).forEach((x, i) => expect(x - xs[i]).toBeCloseTo(30, 6))
    expect(xs[0]).toBeCloseTo(30, 6)
  })
})

describe('outline tool layers', () => {
  it('names layers by the cutter name or its diameter', () => {
    expect(toolTag({ diameter: 6, name: '' })).toBe('D6')
    expect(toolTag({ diameter: 8.5, name: '' })).toBe('D8_5')
    expect(toolTag({ diameter: 6, name: 't3 compression' })).toBe('T3_COMPRESSION')
    expect(cutLayers({ diameter: 6, name: '' }, 18)).toEqual({ outline: 'OUTLINE_D6_Z18', holes: 'HOLES_D6_Z18' })
    expect(cutLayers()).toEqual({ outline: 'OUTLINE', holes: 'HOLES' })
  })

  it('puts holes on their own layer with a side table row', () => {
    const c = FEATURES.find((x) => x.name === 'groove_skips_hole')
    const outline = evaluate(c.outline_source).outline
    const piece = {
      id: 'P1', length: 800, width: 600, thickness: 18, finishedWidth: 800, finishedHeight: 600, grainDirection: 'none', trim: 0,
      outline, features: c.features,
    }
    const text = pieceOutlineDxf(piece, { tool: { diameter: 8, name: 'T3' } })
    const dxf = parseDxf(text)
    expect(dxf.layers).toEqual(['OUTLINE_T3_Z18', 'HOLES_T3_Z18', 'VGROOVE_90_3'])
    expect(layer(dxf, 'VGROOVE_90_3')).toHaveLength(2)
    expect(text).toMatch(/\n999\nHOLES_T3_Z18 \| cutter 8 mm \| T3 \| 18 \| 8 \| through \| 1 \| 314\.16\n/)
  })
})
