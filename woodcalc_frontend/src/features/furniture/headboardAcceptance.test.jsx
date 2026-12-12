import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToString } from 'react-dom/server'
import * as THREE from 'three'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { evaluate } from './editorOps'
import { measure } from './outline'
import { buildPartGeometry, outlineToShape, partTransform } from './outlineShape'
import { customDesignPieces } from './furniturePieces'
import FurnitureCutList from './FurnitureCutList'
import { cncExport } from '../kitchen_planner/machining/cncExport'
import { piecesToGroups } from '../manufacturing/CuttingOptimizerModule'
import { parseDxf, polylineArea, polylines } from './dxfRead.testutil'

const FIXTURE = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/headboard_acceptance.json', import.meta.url), 'utf8'))
const EXPECTED = FIXTURE.expected
const TRIM = FIXTURE.trim_allowance_mm

const TESSELLATION_MM = 0.2

const round2 = (v) => {
  if (Array.isArray(v)) return v.map(round2)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round2(x)]))
  return typeof v === 'number' ? Math.round(v * 100) / 100 : v
}

const evaluated = evaluate(FIXTURE.source)
const outline = evaluated.outline
const bbox = measure(outline).bbox
const part = {
  id: 1,
  label: FIXTURE.part.label,
  part_role: FIXTURE.part.part_role,
  material_sku: FIXTURE.part.material_sku,
  material_name: FIXTURE.part.material_name,
  thickness: String(FIXTURE.part.thickness),
  width: String(bbox.width),
  height: String(bbox.height),
  grain_direction: FIXTURE.part.grain_direction,
  outline,
  edge_banding: {},
  excluded_from_bom: false,
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  mirror: {},
}
const room = { room_type: 'furniture', room_number: 1, custom_designs: [{ id: 10, name: FIXTURE.design_name, parts: [part] }] }
const workOrder = { order_number: 'WO1' }
const [piece] = customDesignPieces(workOrder, room, { trimAllowance: TRIM })

describe('headboard acceptance: one fixture for the outline, 3D, cut list and DXF', () => {
  it('builds the same outline in the browser as the backend stored', () => {
    expect(round2(outline)).toEqual(round2(FIXTURE.outline))
    const m = measure(outline)
    const want = EXPECTED.geometry
    expect(m.area_mm2).toBeCloseTo(want.area_mm2, 1)
    expect(m.holes_area_mm2).toBeCloseTo(want.holes_area_mm2, 1)
    expect(m.perimeter_mm).toBeCloseTo(want.perimeter_mm, 1)
    expect(m.holes_perimeter_mm).toBeCloseTo(want.holes_perimeter_mm, 1)
    expect(m.hole_count).toBe(want.hole_count)
    expect(m.edges.map((e) => e.type)).toEqual(want.edge_types)
    expect([bbox.width, bbox.height]).toEqual([EXPECTED.size.width, EXPECTED.size.height])
  })

  it('extrudes a 3D part of the true size with both slots cut through', () => {
    const shape = outlineToShape(outline)
    expect(shape.holes).toHaveLength(EXPECTED.mesh.holes)
    const geometry = buildPartGeometry(outline, part.thickness, { grain: part.grain_direction })
    const size = new THREE.Vector3()
    geometry.boundingBox.getSize(size)
    const [w, h, t] = EXPECTED.mesh.size_mm
    ;[[size.x, w], [size.y, h], [size.z, t]].forEach(([got, want]) => expect(Math.abs(got - want)).toBeLessThanOrEqual(TESSELLATION_MM))
    const face = Math.abs(THREE.ShapeUtils.area(shape.getPoints())) - shape.holes.reduce((s, hole) => s + Math.abs(THREE.ShapeUtils.area(hole.getPoints())), 0)
    expect(Math.abs(face - EXPECTED.geometry.area_mm2) / EXPECTED.geometry.area_mm2).toBeLessThan(0.001)

    const mesh = new THREE.Mesh(geometry)
    const tf = partTransform(part)
    mesh.position.set(...tf.position)
    mesh.rotation.set(...tf.rotation)
    mesh.scale.set(...tf.scale)
    mesh.updateMatrixWorld(true)
    const world = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3())
    ;[[world.x, w], [world.y, h], [world.z, t]].forEach(([got, want]) => expect(Math.abs(got * 1000 - want)).toBeLessThanOrEqual(TESSELLATION_MM))
  })

  it('gives one cut list row at the bounding box plus the trim allowance', () => {
    const row = EXPECTED.cut_row
    expect({
      code: piece.code,
      length: piece.length,
      width: piece.width,
      thickness: piece.thickness,
      finished_width: piece.finishedWidth,
      finished_height: piece.finishedHeight,
      irregular: piece.irregular,
      grain_locked: piece.grainLocked,
    }).toEqual(row)
    expect(piece.id).toBe('WO1-R1-F1-PN1')
    const html = renderToString(<LanguageProvider><FurnitureCutList pieces={[piece]} trimAllowance={TRIM} /></LanguageProvider>).replace(/<!-- -->/g, '')
    expect(html).toContain(`${row.finished_width} × ${row.finished_height}`)
    expect(html).toContain(`${row.length} × ${row.width} × ${row.thickness}`)
    expect(html).toContain('Shaped, never rotated')
  })

  it('sends the optimizer a grain-locked irregular part of the cut size', () => {
    const [group] = piecesToGroups([piece], 'all')
    expect(group.sku).toBe(FIXTURE.part.material_sku)
    expect(group.parts).toHaveLength(1)
    expect(group.parts[0]).toMatchObject({
      width: String(EXPECTED.cut_row.length), height: String(EXPECTED.cut_row.width),
      grain_locked: EXPECTED.cut_row.grain_locked, irregular: EXPECTED.cut_row.irregular, piece_id: piece.id,
    })
  })

  it('exports a DXF with true arcs that matches the outline and the cut row', () => {
    const want = EXPECTED.dxf
    const out = cncExport(workOrder, room, { trimAllowance: TRIM, dxfMode: 'lines' })
    expect(out.errors).toEqual([])
    const file = out.files.find((f) => f.name === `${piece.id}.dxf`)
    const dxf = parseDxf(file.data)
    expect(dxf.layers).toEqual(want.layers)
    expect(dxf.header.$EXTMIN).toEqual(want.ext_min)
    expect(dxf.header.$EXTMAX).toEqual(want.ext_max)
    const counts = {}
    dxf.ents.forEach((e) => { counts[e.layer] = { ...counts[e.layer], [e.type]: (counts[e.layer]?.[e.type] || 0) + 1 } })
    expect(counts).toEqual(want.entities)
    const radii = (layer) => dxf.ents.filter((e) => e.layer === layer && e.type === 'ARC').map((e) => Math.round(e.val(40) * 1000) / 1000).sort((a, b) => a - b)
    expect(radii('OUTLINE')).toEqual(want.arc_radii.OUTLINE)
    expect(radii('HOLES')).toEqual(want.arc_radii.HOLES)
    expect(want.ext_max[0] - want.ext_min[0] + 2 * TRIM).toBeCloseTo(EXPECTED.cut_row.length, 6)
    expect(want.ext_max[1] - want.ext_min[1] + 2 * TRIM).toBeCloseTo(EXPECTED.cut_row.width, 6)
    expect(want.ext_max[2]).toBe(EXPECTED.mesh.size_mm[2])
  })

  it('exports the polyline option with the same area as the outline', () => {
    const out = cncExport(workOrder, room, { trimAllowance: TRIM, dxfMode: 'polyline' })
    const loops = polylines(parseDxf(out.files.find((f) => f.name === `${piece.id}.dxf`).data).ents)
    expect(loops.map((l) => ({ layer: l.layer, vertices: l.v.length, bulges: l.v.filter((v) => v.bulge).length }))).toEqual(EXPECTED.dxf.polyline_loops)
    const area = Math.abs(polylineArea(loops[0])) - loops.slice(1).reduce((s, l) => s + Math.abs(polylineArea(l)), 0)
    expect(area).toBeCloseTo(EXPECTED.geometry.area_mm2, 0)
  })
})
