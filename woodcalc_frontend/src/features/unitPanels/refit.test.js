import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { cleanOverride } from './panelOverrides'
import { anchor, refitOverride, refitUnitOverrides } from './refit'
import { grooveTotals, partGrooves } from '../furniture/features'
import { measure } from '../furniture/outline'

const CASES = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/panel_override_cases.json', import.meta.url), 'utf8'))
const ov = (name, role) => CASES.find((c) => c.name === name).expected[role]
const rect = (w, h, corners = []) => ({ version: 1, contour: [{ type: 'line', to: [w, 0] }, { type: 'line', to: [w, h] }, { type: 'line', to: [0, h] }, { type: 'line', to: [0, 0] }], holes: [], corner_treatments: corners })
const grooves = (o) => grooveTotals(partGrooves(o).resolved)

describe('anchor', () => {
  it('keeps points by their nearest edge and centred points centred', () => {
    expect(anchor(100, 600, 400)).toBe(100)
    expect(anchor(500, 600, 400)).toBe(300)
    expect(anchor(300, 600, 400)).toBe(200)
  })
})

describe('refitOverride', () => {
  it('keeps the same edit when the size did not change', () => {
    const o = ov('rounded_corner_side', 'side-left')
    const r = refitOverride(o, { width: 581, height: 720 }, 'side-left')
    expect(r.override).toBe(o)
    expect(r.issue).toBeNull()
  })

  it('keeps corner rounds at their size when the panel gets shallower', () => {
    const r = refitOverride(ov('rounded_corner_side', 'side-left'), { width: 400, height: 720 }, 'side-left')
    expect(r.issue).toBeNull()
    expect(r.applied.size).toEqual({ width: 400, height: 720 })
    expect(r.applied.source.corner_treatments).toEqual([{ vertex: 1, type: 'round', size: 150 }])
    expect(measure(r.applied.outline).bbox.width).toBeCloseTo(400)
  })

  it('moves a corner arc with its corner when the panel gets taller', () => {
    const r = refitOverride(ov('rounded_end_arc', 'side-right'), { width: 581, height: 870 }, 'side-right')
    expect(r.issue).toBeNull()
    const arc = r.applied.source.contour.find((s) => s.type === 'arc')
    expect(arc.center).toEqual([281, 570])
    expect(arc.to).toEqual([281, 870])
  })

  it('moves a corner arc with its corner when the panel gets shallower', () => {
    const r = refitOverride(ov('rounded_end_arc', 'side-right'), { width: 450, height: 720 }, 'side-right')
    expect(r.issue).toBeNull()
    const arc = r.applied.source.contour.find((s) => s.type === 'arc')
    expect(arc.center).toEqual([150, 420])
    expect(measure(r.applied.outline).bbox.width).toBeCloseTo(450)
  })

  it('keeps the rise of a crowned top when the panel gets wider', () => {
    const source = { version: 1, holes: [], corner_treatments: [], contour: [
      { type: 'line', to: [600, 0] }, { type: 'line', to: [600, 650] },
      { type: 'arc', to: [0, 650], radius: 925, large: false, clockwise: false }, { type: 'line', to: [0, 0] }] }
    const o = cleanOverride({ size: { width: 600, height: 700 }, thickness: 18, source, features: [] }, 'door-1')
    const r = refitOverride(o, { width: 900, height: 700 }, 'door-1')
    expect(r.issue).toBeNull()
    expect(measure(r.applied.outline).bbox).toEqual(expect.objectContaining({ width: 900, height: 700 }))
  })

  it('refills a groove array at the same pitch', () => {
    const before = ov('grooved_drawer_front', 'drawer-front-1')
    const r = refitOverride(before, { width: 397, height: 177 }, 'drawer-front-1')
    expect(r.issue).toBeNull()
    expect(r.applied.features[0].spacing).toBe(30)
    expect(grooves(r.applied).count).toBeLessThan(grooves(before).count)
    expect(grooves(r.applied).count).toBe(13)
  })

  it('re-anchors holes and keeps a centred slot centred', () => {
    const r = refitOverride(ov('slot_hole', 'panel'), { width: 481, height: 870 }, 'panel')
    expect(r.issue).toBeNull()
    expect(r.applied.source.holes[0].cx).toBe(240.5)
  })

  it('keeps an edit that no longer fits, marks it and explains why', () => {
    const o = cleanOverride({ size: { width: 597, height: 717 }, thickness: 18, source: rect(597, 717, [{ vertex: 2, type: 'round', size: 150 }, { vertex: 3, type: 'round', size: 150 }]), features: [] }, 'door-1')
    const r = refitOverride(o, { width: 250, height: 717 }, 'door-1')
    expect(r.applied).toBeNull()
    expect(r.override.stale).toEqual({ width: 250, height: 717 })
    expect(r.override.size).toEqual(o.size)
    expect(r.override.source).toEqual(o.source)
    expect(r.issue.code).toBe('no_fit')
    expect(r.issue.message).toMatch(/Panel door-1/)
    const back = refitOverride(r.override, { width: 597, height: 717 }, 'door-1')
    expect(back.applied).toBeTruthy()
    expect(back.override.stale).toBeUndefined()
  })
})

describe('refitUnitOverrides', () => {
  it('never drops an edit for a panel the unit lost', () => {
    const o = ov('door_follows_side', 'door-1')
    const r = refitUnitOverrides({ 'door-1': o }, [{ role: 'door-2', size: { width: 297, height: 717 } }])
    expect(r.overrides['door-1']).toBe(o)
    expect(r.applied).toEqual({})
    expect(r.issues).toEqual([expect.objectContaining({ role: 'door-1', code: 'missing' })])
  })

  it('applies the edits that fit and reports the rest', () => {
    const r = refitUnitOverrides(CASES.find((c) => c.name === 'grooved_drawer_front').expected, [
      { role: 'drawer-front-1', size: { width: 397, height: 177 } },
      { role: 'drawer-front-2', size: { width: 397, height: 357 } },
    ])
    expect(Object.keys(r.applied)).toEqual(['drawer-front-1', 'drawer-front-2'])
    expect(r.issues).toEqual([])
    expect(r.changed).toBe(true)
  })
})

describe('stale edits', () => {
  it('returns the same object while the size stays the one it no longer fits', () => {
    const o = cleanOverride({ size: { width: 597, height: 717 }, thickness: 18, source: rect(597, 717, [{ vertex: 2, type: 'round', size: 150 }, { vertex: 3, type: 'round', size: 150 }]), features: [] }, 'door-1')
    const first = refitOverride(o, { width: 250, height: 717 }, 'door-1')
    const again = refitOverride(first.override, { width: 250, height: 717 }, 'door-1')
    expect(again.override).toBe(first.override)
    expect(again.issue.code).toBe('no_fit')
  })
})
