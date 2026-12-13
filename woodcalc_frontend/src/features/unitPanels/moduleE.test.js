import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { workOrderPieces } from '../kitchen_planner/machining/pieces'
import { cncExport } from '../kitchen_planner/machining/cncExport'
import { parseDxf } from '../furniture/dxfRead.testutil'
import { kitchenUnitPanels } from './kitchenPanels'
import { refitUnitOverrides } from './refit'

const FIXTURE = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/module_e_acceptance.json', import.meta.url), 'utf8'))
const WO = { order_number: 'WO7', sent_cabinet_ids: [] }
const strip = (p) => {
  const { outline: _o, features: _f, faceMap: _m, irregular: _i, customized: _c, trim: _t, grainDirection: _g, finishedWidth: _w, finishedHeight: _h, role: _r, grooveCount: _n, grooveLength: _l, shapedAreaM2: _a, cutLength: _x, ...rest } = p
  return rest
}

describe('Module E acceptance (a): rounded end panel', () => {
  const pieces = workOrderPieces(WO, FIXTURE.room)
  const plain = workOrderPieces(WO, FIXTURE.plain)

  it('lists the edited panels as shaped parts and leaves the rest as they were', () => {
    const shaped = pieces.filter((p) => p.customized).map((p) => p.code)
    expect(shaped).toEqual([...FIXTURE.expect.shapedCodes, FIXTURE.expect.endPanelCode])
    pieces.forEach((p, i) => {
      expect(p.id).toBe(plain[i].id)
      if (!p.customized) expect(p).toEqual(plain[i])
    })
  })

  it('keeps the cut size and drilling of the edited side', () => {
    const side = pieces.find((p) => p.code === 'SR')
    const before = plain.find((p) => p.code === 'SR')
    expect(side.irregular).toBe(true)
    expect(side.grainLocked).toBe(true)
    expect([side.length, side.width]).toEqual([before.length, before.width])
    expect(side.part.machining_ops).toEqual(before.part.machining_ops)
    expect(side.errors).toEqual([])
    expect(side.cutLength).toBeGreaterThan(0)
    expect(side.shapedAreaM2).toBeLessThan((before.length * before.width) / 1e6)
  })

  it('exports the rounded outline and the holes on tool layers', () => {
    const { files, errors } = cncExport(WO, FIXTURE.room, { dxfMode: 'lines' })
    expect(errors).toEqual([])
    const side = files.find((f) => f.name.endsWith('-SR.dxf'))
    const dxf = parseDxf(side.data)
    const cut = dxf.ents.filter((e) => e.layer === FIXTURE.expect.cutLayer)
    expect(cut.filter((e) => e.type === 'ARC')).toHaveLength(2)
    expect(cut.filter((e) => e.type === 'LINE')).toHaveLength(4)
    expect(dxf.ents.filter((e) => e.layer.startsWith('HOLE_')).length).toBe(7)
    expect(dxf.header.$EXTMAX.slice(0, 2)).toEqual([720, 560])
    const xs = cut.flatMap((e) => (e.type === 'LINE' ? [e.val(10), e.val(11)] : [e.val(10)]))
    expect(Math.max(...xs)).toBeLessThanOrEqual(720)
    const end = parseDxf(files.find((f) => f.name.endsWith('-SP.dxf')).data)
    expect(end.ents.filter((e) => e.layer === FIXTURE.expect.cutLayer && e.type === 'ARC')).toHaveLength(1)
  })

  it('drafts plain pieces exactly as before', () => {
    const now = cncExport(WO, FIXTURE.room, { dxfMode: 'lines' }).files
    const then = cncExport(WO, FIXTURE.plain, { dxfMode: 'lines' }).files
    const shaped = new Set(pieces.filter((p) => p.customized).map((p) => `${p.id}.dxf`))
    then.filter((f) => f.name.endsWith('.dxf') && !shaped.has(f.name)).forEach((f) => {
      expect(now.find((g) => g.name === f.name).data).toBe(f.data)
    })
  })
})

describe('Module E acceptance (b): grooved drawer fronts', () => {
  it('exports one V-groove line per groove at 30 mm spacing', () => {
    const pieces = workOrderPieces(WO, FIXTURE.room)
    const { files } = cncExport(WO, FIXTURE.room, { dxfMode: 'lines' })
    pieces.filter((p) => p.code.startsWith('DF')).forEach((p) => {
      expect(p.grooveCount).toBe(19)
      const dxf = parseDxf(files.find((f) => f.name === `${p.id}.dxf`).data)
      const lines = dxf.ents.filter((e) => e.layer === FIXTURE.expect.vgrooveLayer)
      expect(lines).toHaveLength(19)
      const ys = lines.map((e) => e.val(20)).sort((a, b) => a - b)
      ys.slice(1).forEach((y, i) => expect(y - ys[i]).toBeCloseTo(30, 6))
      lines.forEach((e) => {
        expect(e.val(10)).toBeCloseTo(0, 6)
        expect(e.val(11)).toBeCloseTo(p.length, 6)
      })
    })
    const tools = files.find((f) => f.name === 'tools.csv').data
    expect(tools.split('\r\n').filter((r) => r.includes('VGROOVE_90_3'))).toHaveLength(4)
  })
})

describe('Module E acceptance (c): resizing', () => {
  FIXTURE.expect.resize.forEach(({ change, kept, warned }) => {
    it(`keeps or warns about every edit after ${JSON.stringify(change)}`, () => {
      const cab = { ...FIXTURE.room.planner_data.cabinets[0], ...change }
      const r = refitUnitOverrides(cab.panelOverrides, kitchenUnitPanels(cab))
      expect(Object.keys(r.overrides).sort()).toEqual(Object.keys(cab.panelOverrides).sort())
      expect(Object.keys(r.applied).sort()).toEqual([...kept].sort())
      expect(r.issues.map((i) => i.role).sort()).toEqual([...warned].sort())
      const pieces = workOrderPieces(WO, { ...FIXTURE.room, planner_data: { cabinets: [{ ...cab, panelOverrides: r.overrides }] } })
      warned.forEach((role) => {
        const p = pieces.find((q) => q.part?.id === role)
        expect(p.customized).toBeUndefined()
        expect(p.errors.join(' ')).toMatch(/kept but not applied/)
      })
    })
  })
})

describe('plain cabinets', () => {
  it('produce identical pieces whether or not the feature exists', () => {
    expect(workOrderPieces(WO, FIXTURE.plain).map(strip)).toEqual(workOrderPieces(WO, FIXTURE.plain))
  })
})
