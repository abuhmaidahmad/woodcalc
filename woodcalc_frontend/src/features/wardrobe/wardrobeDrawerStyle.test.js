import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { DEFAULT_WARDROBE_STANDARD as STD } from './wardrobeStandard'
import { computeWardrobe, defaultDesign, withSectionCount } from './wardrobeEngine'
import { defaultCloset, computeDesign, withUnits } from './closetEngine'
import { withClosetRoom } from './closetRoom'

const DRAWER_FRONTS = [
  { h: null, items: [{ type: 'door', hinge: 'left' }] },
  { h: 620, items: [{ type: 'door' }, { type: 'door' }] },
]

function wardrobeCases() {
  const base = defaultDesign(STD)
  const custom = withSectionCount({ ...base, width: 2000, height: 2400, loft: false }, 2, STD)
  custom.sections[0] = { ...custom.sections[0], preset: null, zones: [{ type: 'shelves', auto: true, n: null }, { type: 'drawers', n: 3, h: 600 }], fronts: DRAWER_FRONTS }
  return {
    default: base,
    shared: { ...base, construction: 'shared', backType: 'full' },
    sharedNoBack: { ...base, construction: 'shared', backType: 'none' },
    sliding: { ...base, doorType: 'sliding' },
    none: { ...base, doorType: 'none' },
    custom,
  }
}

function closetCases() {
  const c = defaultCloset(STD)
  const hinged = { ...c, runs: { ...c.runs, A: { ...c.runs.A, doorType: 'hinged', loft: true }, B: { ...c.runs.B, doorType: 'sliding' } } }
  const of = (closet) => withUnits(withClosetRoom({ ...defaultDesign(STD), mode: 'closet', closet }), STD)
  return { closetDefault: of(c), closetDoors: of(hinged) }
}

const pick = (r) => ({ parts: r.parts, rawParts: r.rawParts, hardware: r.hardware, geometry: r.geometry, warnings: r.warnings, summary: r.summary })
const closetPick = (r) => ({ ...pick(r), units: r.units.map((u) => (u.result ? pick(u.result) : null)) })
const lean = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'ops' && k !== 'part'))
const readable = (r) => ({ parts: r.parts.map(lean), hardware: r.hardware, warnings: r.warnings, summary: r.summary })
const digest = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex')
const withStyle = (d, style) => ({ ...d, drawerStyle: style })
const unitsWithStyle = (d, style) => ({
  ...d,
  closet: { ...d.closet, units: d.closet.units.map((u) => (u.kind === 'wardrobe' ? { ...u, design: withStyle(u.design, style) } : u)) },
})

describe('saved designs without drawerStyle', () => {
  Object.entries(wardrobeCases()).forEach(([name, d]) => {
    it(`keeps the ${name} wardrobe output unchanged`, () => {
      expect(d.drawerStyle).toBeUndefined()
      const r = computeWardrobe(d, STD)
      expect({ readable: readable(r), full: digest(pick(r)) }).toMatchSnapshot()
      expect(JSON.stringify(pick(computeWardrobe(withStyle(d, 'internal'), STD)))).toBe(JSON.stringify(pick(r)))
    })
  })

  Object.entries(closetCases()).forEach(([name, d]) => {
    it(`keeps the ${name} wall-unit output unchanged`, () => {
      d.closet.units.filter((u) => u.kind === 'wardrobe').forEach((u) => expect(u.design.drawerStyle).toBeUndefined())
      const r = computeDesign(d, STD)
      expect({ readable: readable(r), full: digest(closetPick(r)) }).toMatchSnapshot()
      expect(JSON.stringify(closetPick(computeDesign(unitsWithStyle(d, 'internal'), STD)))).toBe(JSON.stringify(closetPick(r)))
    })
  })
})
