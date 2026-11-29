import { describe, it, expect } from 'vitest'
import { DEFAULT_WARDROBE_STANDARD as STD, slidingStd, normalizeStandard } from './wardrobeStandard'
import { computeWardrobe, defaultDesign, slidingDoorWidth, slidingDoorCount } from './wardrobeEngine'
import { defaultCloset, computeCloset, withUnits } from './closetEngine'
import { priceWardrobe } from './wardrobePricing'
import { piecesFromParts } from './wardrobePieces'
import { doorLayout, slidingStyle, slidingSpec, boughtDoorPrice } from './slidingDoors'

const sliding = { ...defaultDesign(STD), doorType: 'sliding', loft: false, width: 2400 }
const bought = (extra = {}, sd = {}) => ({ ...defaultDesign(STD), doorType: 'sliding', ...extra, slidingDoors: { supply: 'bought', ...sd } })
const parts = (r, name) => r.parts.filter((p) => p.name === name)
const qty = (r, name) => parts(r, name).reduce((a, p) => a + p.qty, 0)
const door = (r) => r.geometry.filter((g) => g.kind === 'slidingDoor')

describe('sliding door styles', () => {
  const plain = computeWardrobe(sliding, STD)
  const n = door(plain).length
  const { w: doorW, h: doorH } = door(plain)[0]
  const f = STD.slidingFrameDeduct

  it('keeps today\'s melamine doors when no style is set', () => {
    expect(JSON.stringify(computeWardrobe({ ...sliding, slidingDoors: { style: 'panel' } }, STD))).toBe(JSON.stringify(plain))
    expect(qty(plain, 'Sliding door')).toBe(n)
  })

  it('makes an aluminium frame with a full melamine insert', () => {
    const r = computeWardrobe({ ...sliding, slidingDoors: { style: 'framed' } }, STD)
    expect(qty(r, 'Sliding door')).toBe(0)
    expect(parts(r, 'Sliding door panel')).toEqual([expect.objectContaining({ L: Math.round((doorH - 2 * f) * 10) / 10, W: Math.round((doorW - 2 * f) * 10) / 10, T: STD.slidingInsertT, qty: n, material: 'Front', edges: '' })])
    const r1 = (x) => Math.round(x * 10) / 10
    expect(r.hardware.slidingFrameM).toBe(Array.from({ length: n }).reduce((a) => r1(a + (2 * doorH + 2 * doorW) / 1000), 0))
    expect(r.hardware.mirrorM2).toBeUndefined()
    expect(door(r)[0]).toMatchObject({ style: 'framed', frame: f, panels: [{ kind: 'wood' }] })
  })

  it('makes all-mirror doors priced per m²', () => {
    const r = computeWardrobe({ ...sliding, slidingDoors: { style: 'mirror' } }, STD)
    const mw = doorW - 2 * f
    const mh = doorH - 2 * f
    expect(qty(r, 'Mirror')).toBe(n)
    expect(r.hardware.mirrorM2).toBe(Math.round(((n * mw * mh) / 1e6) * 100) / 100)
    const line = priceWardrobe(r, STD).hardware.find((h) => h.key === 'mirrorM2')
    expect(line.unit).toBe(STD.priceMirrorM2)
    expect(piecesFromParts(r.rawParts).filter((p) => p.kind === 'mirror')).toHaveLength(n)
  })

  it('splits wood top and bottom with a mirror between two rails', () => {
    const sd = { style: 'split', topH: 500, bottomH: 300 }
    const l = doorLayout('split', 1000, 2200, sd, STD)
    const t = STD.slidingTransomH
    expect(l.panels).toEqual([
      { kind: 'wood', y: f, h: 300 },
      { kind: 'mirror', y: f + 300 + t, h: 2200 - 2 * f - 800 - 2 * t },
      { kind: 'wood', y: f + 300 + t + (2200 - 2 * f - 800 - 2 * t) + t, h: 500 },
    ])
    expect(l.transoms).toEqual([f + 300, f + 300 + t + (2200 - 2 * f - 800 - 2 * t)])
    expect(l.frameM).toBeCloseTo((2 * 2200 + 2 * 1000 + 2 * (1000 - 2 * f)) / 1000)
    const r = computeWardrobe({ ...sliding, slidingDoors: sd }, STD)
    expect(qty(r, 'Sliding door panel')).toBe(2 * n)
    expect(qty(r, 'Mirror')).toBe(n)
  })

  it('mixes styles door by door', () => {
    const sd = { style: 'framed', doors: ['mirror', null] }
    expect(slidingStyle({ slidingDoors: sd }, 0)).toBe('mirror')
    expect(slidingStyle({ slidingDoors: sd }, 1)).toBe('framed')
    const r = computeWardrobe({ ...sliding, slidingDoors: { doors: ['split'] } }, STD)
    expect(qty(r, 'Sliding door')).toBe(n - 1)
    expect(qty(r, 'Mirror')).toBe(1)
    expect(door(r).map((g) => g.style || 'panel')).toEqual(['split', ...Array(n - 1).fill('panel')])
  })

  it('warns when the wood panels leave no room for the mirror', () => {
    const r = computeWardrobe({ ...sliding, slidingDoors: { style: 'split', topH: 1200, bottomH: 1200 } }, STD)
    expect(r.warnings.map((w) => w.code)).toContain('slidingMirrorTooSmall')
  })
})

describe('sliding door supply', () => {
  it('defaults to doors made in the shop', () => {
    expect(slidingSpec({}).supply).toBe('made')
    expect(slidingSpec({ slidingDoors: { supply: 'x' } }).supply).toBe('made')
    expect(computeWardrobe(sliding, STD).bought).toEqual([])
  })

  it('takes bought-in doors off the cut list and buys them per door', () => {
    const r = computeWardrobe(bought(), STD)
    expect(qty(r, 'Sliding door')).toBe(0)
    expect(qty(r, 'Sliding door panel')).toBe(0)
    expect(r.hardware.slidingKit).toBeUndefined()
    expect(r.hardware.slidingFrameM).toBeUndefined()
    expect(r.bought).toEqual([expect.objectContaining({ key: 'slidingDoor', style: 'panel', qty: 3, unit: 60 })])
    expect(door(r)).toHaveLength(3)
  })

  it('keeps the door styles on bought-in doors and prices their mirror per m2', () => {
    const r = computeWardrobe(bought({}, { style: 'framed', doors: ['mirror'] }), STD)
    expect(qty(r, 'Mirror')).toBe(0)
    expect(r.hardware.mirrorM2).toBeUndefined()
    expect(r.bought.filter((b) => b.key === 'slidingDoor').map((b) => [b.style, b.qty])).toEqual([['mirror', 1], ['framed', 2]])
    const mirror = r.bought.find((b) => b.key === 'slidingMirror')
    const { w, h } = door(r)[0]
    const f = STD.slidingFrameDeduct
    expect(mirror).toEqual(expect.objectContaining({ qty: 1, unit: STD.slidingMirrorPriceM2, areaM2: Math.round(((w - 2 * f) * (h - 2 * f)) / 1e4) / 100 }))
    expect(door(r)[0]).toMatchObject({ style: 'mirror', panels: [{ kind: 'mirror' }] })
  })
})

describe('sliding door settings', () => {
  it('has the spec defaults', () => {
    expect(STD).toEqual(expect.objectContaining({
      slidingMaxDoorW: 1000, slidingMaxDoorH: 2750, slidingDoorPrice: 60, slidingWideDoorPrice: 70,
      slidingMirrorPriceM2: 15, slidingChannelW: 80, slidingCoverT: 18, slidingTolerance: 1, slidingOverlap: 45,
    }))
  })

  it('maps the company settings onto the standard', () => {
    const s = slidingStd({ max_door_width_mm: '900.0', standard_door_price: '62.50', door_overlap_mm: '40.0', mirror_price_m2: 'x' })
    expect(s).toEqual({ slidingMaxDoorW: 900, slidingDoorPrice: 62.5, slidingOverlap: 40 })
    expect(normalizeStandard({ ...STD, ...s }).slidingOverlap).toBe(40)
  })
})

describe('sliding door formula', () => {
  it('uses (opening + (n - 1) x overlap) / n', () => {
    expect(slidingDoorWidth(2364, 3, 45)).toBe(818)
    expect(slidingDoorWidth(1964, 2, 45)).toBe(1004.5)
  })

  it('picks the fewest doors that stay within the max width, never under two', () => {
    expect(slidingDoorCount(2364, STD)).toBe(3)
    expect(slidingDoorCount(1955, STD)).toBe(2)
    expect(slidingDoorCount(1956, STD)).toBe(3)
    expect(slidingDoorCount(800, STD)).toBe(2)
  })

  it('prices a bought-in door wider than the max width at the wide price', () => {
    const r = computeWardrobe(bought({ slidingDoorCount: 2 }), STD)
    expect(r.bought[0]).toEqual(expect.objectContaining({ qty: 2, W: 1204.5, wide: true, unit: 70 }))
    expect(r.warnings.map((w) => w.code)).toContain('slidingDoorWide')
    expect(priceWardrobe(r, STD).bought[0].cost).toBe(140)
  })

  it('warns when a made door is wider than the max width', () => {
    const r = computeWardrobe({ ...sliding, slidingDoorCount: 2 }, STD)
    expect(r.warnings.map((w) => w.code)).toContain('slidingDoorTooWide')
  })

  it('flags doors taller than the max height', () => {
    const r = computeWardrobe(bought({ height: 3200, loft: false }), STD)
    expect(r.bought[0].H).toBe(3050)
    expect(r.warnings.find((w) => w.code === 'slidingDoorTooTall').params).toEqual({ h: 3050, max: 2750 })
    expect(computeWardrobe(bought(), STD).warnings.map((w) => w.code)).not.toContain('slidingDoorTooTall')
  })

  it('follows the company settings', () => {
    const std = { ...STD, slidingMaxDoorW: 1300, slidingDoorPrice: 80, slidingOverlap: 50 }
    const r = computeWardrobe(bought(), std)
    expect(r.bought[0]).toEqual(expect.objectContaining({ qty: 2, W: (2364 + 50) / 2, unit: 80 }))
  })
})

describe('sliding door pricing', () => {
  it('adds bought-in doors and their mirror to the selling price', () => {
    const plain = priceWardrobe(computeWardrobe(bought(), STD), STD, { labourPct: 0, marginPct: 0 })
    expect(plain.bought).toEqual([expect.objectContaining({ key: 'slidingDoor', qty: 3, cost: 180 })])
    const mirrored = priceWardrobe(computeWardrobe(bought({}, { style: 'mirror' }), STD), STD, { labourPct: 0, marginPct: 0 })
    const mirror = mirrored.bought.find((b) => b.key === 'slidingMirror')
    expect(mirror.cost).toBeCloseTo(mirror.qty * 15, 6)
    expect(mirrored.grandTotal - plain.grandTotal).toBeCloseTo(mirror.cost * 1.16, 6)
  })

  it('prices the cover panel as front board', () => {
    const a = priceWardrobe(computeWardrobe(bought(), STD), STD)
    const b = priceWardrobe(computeWardrobe(bought({ slidingCover: true }), STD), STD)
    const front = (p) => p.boards.find((x) => x.material === 'Front' && x.T === 18)?.areaM2 || 0
    expect(front(b) - front(a)).toBeCloseTo((2364 * 100) / 1e6, 2)
  })
})

describe('sliding doors in closets and work orders', () => {
  it('lets a closet unit take bought-in sliding doors and a cover', () => {
    const closet = withUnits({ mode: 'closet', closet: defaultCloset(STD) }, STD).closet
    const units = closet.units.map((u, i) => (i === 0 ? { ...u, design: { ...u.design, doorType: 'sliding', slidingCover: true, slidingDoors: { supply: 'bought', style: 'mirror' } } } : u))
    const r = computeCloset({ ...closet, units }, STD)
    expect(r.bought.map((b) => b.key)).toEqual(['slidingDoor', 'slidingMirror'])
    expect(r.parts.some((p) => p.name === 'Cover panel')).toBe(true)
  })

  it('puts the cover panel in the cut list pieces', () => {
    const ps = piecesFromParts(computeWardrobe(bought({ slidingCover: true }), STD).rawParts, { woNumber: 'WO1' })
    expect(ps.find((p) => p.name === 'Cover panel')).toEqual(expect.objectContaining({ id: 'WO1-R0-00-CV1', length: 2364, width: 100, kind: 'front' }))
  })
})

describe('bought-in price per door style', () => {
  it('falls back to the melamine price when a style has none', () => {
    expect(boughtDoorPrice('mirror', false, STD)).toBe(60)
    expect(boughtDoorPrice('split', true, STD)).toBe(70)
    expect(boughtDoorPrice('panel', false, { ...STD, slidingDoorPriceMirror: 90 })).toBe(60)
  })

  it('uses each style\'s own standard and wide price', () => {
    const std = { ...STD, slidingDoorPriceMirror: 90, slidingWideDoorPriceMirror: 110, slidingDoorPriceFramed: 0 }
    expect(boughtDoorPrice('mirror', false, std)).toBe(90)
    expect(boughtDoorPrice('mirror', true, std)).toBe(110)
    expect(boughtDoorPrice('framed', false, std)).toBe(0)
    const r = computeWardrobe(bought({}, { style: 'framed', doors: ['mirror'] }), std)
    const doors = r.bought.filter((b) => b.key === 'slidingDoor').map((b) => [b.style, b.qty, b.unit])
    expect(doors).toEqual([['mirror', 1, 90], ['framed', 2, 0]])
    const wide = computeWardrobe(bought({ slidingDoorCount: 2 }, { style: 'mirror' }), std)
    expect(wide.bought[0]).toEqual(expect.objectContaining({ wide: true, unit: 110 }))
  })

  it('maps the company style prices and keeps blanks empty', () => {
    expect(slidingStd({ mirror_door_price: '85.00', framed_wide_door_price: null, split_door_price: '' })).toEqual({ slidingDoorPriceMirror: 85 })
    expect(normalizeStandard({}).slidingDoorPriceMirror).toBeNull()
  })
})
