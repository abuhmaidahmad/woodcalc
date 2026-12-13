import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { workOrderPieces } from '../kitchen_planner/machining/pieces'
import { cncExport } from '../kitchen_planner/machining/cncExport'
import { calculateCabinet, cabinetConfig, ledStripMetersFor } from '../kitchen_planner/formulaEngine'
import { computeProposalTotals, DEFAULT_PRICES } from '../kitchen_planner/ProposalTab'
import { aggregateBOM, computeMasterCutList } from '../kitchen_planner/KitchenPlannerModule'
import { cabinetHeights } from '../kitchen_planner/elevations'
import { isFloating } from '../kitchen_planner/floating'
import { parseDxf } from '../furniture/dxfRead.testutil'
import { kitchenUnitPanels } from './kitchenPanels'
import { refitUnitOverrides } from './refit'
import { cleanOverride } from './panelOverrides'

const FIXTURE = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/module_e2_acceptance.json', import.meta.url), 'utf8'))
const WO = { order_number: 'WO7', sent_cabinet_ids: [] }
const E = FIXTURE.expect
const cabs = FIXTURE.room.planner_data.cabinets
const plainCabs = FIXTURE.plain.planner_data.cabinets
const byId = (list, id) => list.find((c) => c.id === id)
const t = (k) => k
const onlyRoom = (cab) => ({ ...FIXTURE.room, planner_data: { cabinets: [cab] } })
const skirtingMeters = (list) => Object.values(computeMasterCutList(list, calculateCabinet).skirtingByMaterial).reduce((s, v) => s + v.meters, 0)
const dxfOf = (files, id) => parseDxf(files.find((f) => f.name === `${id}.dxf`).data)

describe('Module E part 2 acceptance (a): a base unit floating 150 mm from the floor', () => {
  const cab = byId(cabs, E.floating.id)
  const plain = byId(plainCabs, E.floating.id)

  it('has no legs, toe kick or plinth', () => {
    expect(isFloating(cab)).toBe(true)
    expect(cab.elevation).toBe(E.floating.elevation)
    expect(calculateCabinet(cabinetConfig(cab)).hardware.legs).toBe(0)
    expect(skirtingMeters([cab])).toBe(0)
    expect(skirtingMeters([plain])).toBeGreaterThan(0)
    expect(cabinetHeights(cab)).toEqual({ bottom: 150, top: 870, leg: 0 })
  })

  it('adds the rail and brackets to the BOM and the price follows', () => {
    const bom = aggregateBOM([cab])
    expect(bom.legs).toBe(0)
    expect(bom.hangingRailM).toBe(E.floating.hanging_rail_m)
    expect(bom.hangingBrackets).toBe(E.floating.hanging_brackets)
    expect(aggregateBOM([plain])).toMatchObject({ legs: 4, hangingRailM: 0, hangingBrackets: 0 })
    const priced = (c, prices) => computeProposalTotals({ cabinets: [c], prices, t }).pricedCabinets[0].pricing.hardwareCost
    const delta = E.floating.hanging_rail_m * DEFAULT_PRICES.hanging_rail_m + E.floating.hanging_brackets * DEFAULT_PRICES.hanging_bracket_pc - 4 * DEFAULT_PRICES.leg_pc
    expect(priced(cab)).toBeCloseTo(priced(plain) + delta, 2)
    expect(priced(cab, { hanging_rail_m: 10, hanging_bracket_pc: 4 })).toBeCloseTo(priced(cab) + 0.6 * 4 + 2 * 1.5, 2)
  })

  it('cuts exactly the same panels as the standing unit', () => {
    expect(workOrderPieces(WO, onlyRoom(cab))).toEqual(workOrderPieces(WO, onlyRoom(plain)))
    const now = cncExport(WO, onlyRoom(cab), { dxfMode: 'lines' }).files.filter((f) => f.name.endsWith('.dxf'))
    const then = cncExport(WO, onlyRoom(plain), { dxfMode: 'lines' }).files.filter((f) => f.name.endsWith('.dxf'))
    expect(now).toEqual(then)
  })
})

describe('Module E part 2 acceptance (b): floating vanity preset', () => {
  const cab = byId(cabs, E.vanity.id)

  it('is floating at 300 mm with the LED strip on', () => {
    expect(isFloating(cab)).toBe(true)
    expect(cab.elevation).toBe(E.vanity.elevation)
    expect(cab.ledStripUnder).toBe(true)
    expect(ledStripMetersFor(cab)).toBeCloseTo(cab.width / 1000, 6)
    expect(aggregateBOM([cab])).toMatchObject({ hangingRailM: 0.8, hangingBrackets: 3 })
  })

  it('writes ordinary overrides', () => {
    Object.entries(cab.panelOverrides).forEach(([role, ov]) => expect(cleanOverride(ov, role)).toEqual(ov))
  })

  it('exports the rounded end and the fronts that follow it as shaped parts in the DXF', () => {
    const pieces = workOrderPieces(WO, FIXTURE.room).filter((p) => p.id.includes(`-0${String(E.vanity.id).slice(-1)}-`))
    expect(pieces.filter((p) => p.customized).map((p) => p.code)).toEqual(E.vanity.shapedCodes)
    const { files, errors } = cncExport(WO, FIXTURE.room, { dxfMode: 'lines' })
    expect(errors).toEqual([])
    pieces.filter((p) => p.customized).forEach((p) => {
      expect(p.irregular).toBe(true)
      const cut = dxfOf(files, p.id).ents.filter((e) => e.layer === E.cutLayer)
      expect(cut.filter((e) => e.type === 'ARC')).toHaveLength(E.vanity.arcs[p.code])
    })
  })
})

describe('Module E part 2 acceptance (c): fluted island side preset', () => {
  it('exports the groove layer at the chosen pitch', () => {
    const pieces = workOrderPieces(WO, FIXTURE.room)
    const side = pieces.find((p) => p.customized && p.code === E.island.code)
    expect(side.grooveCount).toBe(E.island.grooves)
    const { files } = cncExport(WO, FIXTURE.room, { dxfMode: 'lines' })
    const lines = dxfOf(files, side.id).ents.filter((e) => e.layer === E.island.layer)
    expect(lines).toHaveLength(E.island.grooves)
    const at = lines.map((e) => (Math.abs(e.val(10) - e.val(11)) < 1e-6 ? e.val(10) : e.val(20))).sort((a, b) => a - b)
    at.slice(1).forEach((v, i) => expect(v - at[i]).toBeCloseTo(E.island.pitch, 6))
    expect(files.find((f) => f.name === 'tools.csv').data).toContain(E.island.layer)
  })
})

describe('Module E part 2 acceptance (d): resizing a preset unit', () => {
  E.resize.forEach(({ id, change, kept, warned }) => {
    it(`unit ${id} keeps or warns about every edit after ${JSON.stringify(change)}`, () => {
      const cab = { ...byId(cabs, id), ...change }
      const r = refitUnitOverrides(cab.panelOverrides, kitchenUnitPanels(cab))
      expect(Object.keys(r.overrides).sort()).toEqual(Object.keys(cab.panelOverrides).sort())
      expect(Object.keys(r.applied).sort()).toEqual(kept)
      expect(r.issues.map((i) => i.role).sort()).toEqual(warned)
      expect([...Object.keys(r.applied), ...r.issues.map((i) => i.role)].sort()).toEqual(Object.keys(cab.panelOverrides).sort())
    })
  })
})

describe('units left alone', () => {
  it('draft every unedited piece exactly as the plain room', () => {
    const shaped = new Set(workOrderPieces(WO, FIXTURE.room).filter((p) => p.customized).map((p) => `${p.id}.dxf`))
    const now = cncExport(WO, FIXTURE.room, { dxfMode: 'lines' }).files
    const then = cncExport(WO, FIXTURE.plain, { dxfMode: 'lines' }).files
    const plainDxf = then.filter((f) => f.name.endsWith('.dxf') && !shaped.has(f.name))
    expect(plainDxf.length).toBeGreaterThan(20)
    plainDxf.forEach((f) => expect(now.find((g) => g.name === f.name).data).toBe(f.data))
  })
})
