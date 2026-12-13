import { describe, expect, it } from 'vitest'
import { calculateCabinet, cabinetConfig, ledStripMetersFor } from './formulaEngine'
import { canFloat, clampFloatHeight, defaultFloatHeight, hangingHardware, isFloating, setFloating, VANITY_FLOAT_HEIGHT } from './floating'

const base = { id: 1, category: 'base', subtype: 'Drawers', width: 600, height: 720, depth: 560, baseHeight: 720 }
const tall = { id: 2, category: 'tall', subtype: 'Pantry', width: 600, height: 2220, depth: 560, baseHeight: 720 }

describe('floating units', () => {
  it('offers floating on base, vanity, corner and tall carcass units only', () => {
    expect(canFloat(base)).toBe(true)
    expect(canFloat(tall)).toBe(true)
    expect(canFloat({ ...base, category: 'vanity' })).toBe(true)
    expect(canFloat({ ...base, category: 'wall' })).toBe(false)
    expect(canFloat({ ...base, subtype: 'Side Panel', category: 'accessories' })).toBe(false)
    expect(canFloat({ ...tall, subtype: 'Fridge' })).toBe(false)
  })

  it('starts at the unit leg height so the worktop line stays where it was', () => {
    expect(defaultFloatHeight(base)).toBe(150)
    expect(defaultFloatHeight({ ...base, baseHeight: 800 })).toBe(80)
    const on = setFloating(base, true)
    expect(on).toMatchObject({ floating: true, elevation: 150 })
    expect(isFloating(on)).toBe(true)
    expect(setFloating(base, true, VANITY_FLOAT_HEIGHT).elevation).toBe(300)
    expect(setFloating(on, true).elevation).toBe(150)
  })

  it('switching off gives back the unit as it was, without the floating fields', () => {
    const on = setFloating(base, true, 300)
    expect(setFloating({ ...on, ledStripUnder: true }, false)).toEqual(base)
  })

  it('keeps the height in range', () => {
    expect(clampFloatHeight(0)).toBe(1)
    expect(clampFloatHeight(9999)).toBe(2000)
    expect(clampFloatHeight('abc')).toBe(1)
    expect(clampFloatHeight(149.6)).toBe(150)
  })

  it('counts the rail by width and brackets every 600 mm', () => {
    expect(hangingHardware(600, 'base')).toEqual({ rail_m: 0.6, brackets: 2 })
    expect(hangingHardware(601, 'base')).toEqual({ rail_m: 0.601, brackets: 3 })
    expect(hangingHardware(1200, 'base')).toEqual({ rail_m: 1.2, brackets: 3 })
    expect(hangingHardware(1800, 'vanity')).toEqual({ rail_m: 1.8, brackets: 4 })
    expect(hangingHardware(600, 'tall')).toEqual({ rail_m: 1.2, brackets: 4 })
  })
})

describe('the cabinet formula with floating', () => {
  it('drops legs and toe kick and adds the hanging hardware', () => {
    const r = calculateCabinet(cabinetConfig(setFloating(base, true, 150)))
    expect(r.hardware.legs).toBe(0)
    expect(r.hardware.hanging_rail_m).toBe(0.6)
    expect(r.hardware.hanging_brackets).toBe(2)
    expect(r.summary.toeKickH).toBe(0)
    expect(r.summary.legH).toBe(0)
  })

  it('leaves a standing unit exactly as before', () => {
    const plain = calculateCabinet(cabinetConfig(base))
    expect(plain.hardware.legs).toBe(4)
    expect('hanging_rail_m' in plain.hardware).toBe(false)
    expect('floating' in cabinetConfig(base)).toBe(false)
    expect(plain.summary.legH).toBe(150)
  })

  it('cuts the same panels floating or standing', () => {
    const a = calculateCabinet(cabinetConfig(base))
    const b = calculateCabinet(cabinetConfig(setFloating(base, true, 300)))
    expect(b.panels).toEqual(a.panels)
    expect(b.doors).toEqual(a.doors)
    expect(b.drawerFronts).toEqual(a.drawerFronts)
  })

  it('ignores a floating flag on a wall unit', () => {
    const wall = { ...base, category: 'wall', subtype: 'Single Door', floating: true }
    expect('floating' in cabinetConfig(wall)).toBe(false)
  })

  it('prices the LED strip under a floating unit by its width', () => {
    expect(ledStripMetersFor({ ...setFloating(base, true), ledStripUnder: true })).toBe(0.6)
  })
})

describe('drawings of a floating unit', async () => {
  const { cabinetHeights, heightLevels } = await import('./elevations')

  it('puts the box at its height with no legs, leaving the gap open', () => {
    expect(cabinetHeights(setFloating(base, true, 300))).toEqual({ bottom: 300, top: 1020, leg: 0 })
    expect(cabinetHeights(base)).toEqual({ bottom: 150, top: 870, leg: 150 })
  })

  it('dimensions the gap and the raised worktop in the height chain', () => {
    const group = { ceiling: 2700, items: [{ category: 'base', bottom: 300, top: 1020, leg: 0, countertop: { left: 0, right: 0 }, floating: true }] }
    expect(heightLevels(group, 30)).toEqual([0, 300, 1050, 2700])
    const standing = { ceiling: 2700, items: [{ category: 'base', bottom: 150, top: 870, leg: 150, countertop: { left: 0, right: 0 } }] }
    expect(heightLevels(standing, 30)).toEqual([0, 150, 900, 2700])
  })
})

describe('the floating switch', async () => {
  const React = (await import('react')).default
  const { renderToString } = await import('react-dom/server')
  const { LanguageProvider } = await import('../../i18n/LanguageContext')
  const FloatingCard = (await import('./FloatingCard')).default
  const html = (cab) => renderToString(React.createElement(LanguageProvider, null, React.createElement(FloatingCard, { cab, onChange: () => {} })))

  it('shows only the switch on a standing unit', () => {
    const out = html(base)
    expect(out).toContain('data-floating-toggle')
    expect(out).not.toContain('data-floating-height')
  })

  it('shows the typed height and the LED option when floating', () => {
    const out = html(setFloating(base, true, 220))
    expect(out).toContain('data-floating-height')
    expect(out).toContain('value="220"')
    expect(out).toContain('data-floating-led')
  })

  it('is not offered on a wall unit', () => {
    expect(html({ ...base, category: 'wall' })).toBe('')
  })
})
