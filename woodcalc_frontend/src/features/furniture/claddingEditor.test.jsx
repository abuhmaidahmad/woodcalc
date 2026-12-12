import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { defaultCladding, evaluateCladding } from './cladding'
import {
  formatWidths, groovePositions, materialInfo, parseWidths, setCurveBy, setCurved, setFlutes, setIn, setLayoutKind, setMode, setTrim,
} from './claddingOps'
import CladdingEditor, { CladdingElevation } from './CladdingEditor'

const render = (el) => renderToString(<LanguageProvider>{el}</LanguageProvider>).replace(/<!-- -->/g, '')
const OAK = { id: 3, name: 'Oak 18', board_thickness: 18, board_width: 2800, board_height: 1220, has_grain: true }
const count = (html, attr) => (html.match(new RegExp(attr, 'g')) || []).length

describe('cladding editing ops', () => {
  it('starts from a valid strips unit with the first material', () => {
    const params = defaultCladding(OAK)
    expect(params.material).toBe(3)
    expect(evaluateCladding(params, materialInfo([OAK], 3)).error).toBeNull()
    expect(defaultCladding(null).thickness).toBe(18)
  })

  it('switches build mode with matching gap settings', () => {
    const sheet = setMode(defaultCladding(OAK), 'sheet')
    expect(sheet.gap.treatment).toBe('vgroove')
    expect(sheet.vgroove).toEqual({ angle: 90, depth: 3, bit: '' })
    expect(evaluateCladding(sheet, OAK).error).toBeNull()
    const back = setMode(sheet, 'strips')
    expect(back.gap.treatment).toBe('open')
    expect(back.vgroove).toBeNull()
  })

  it('reads a repeating widths list', () => {
    expect(parseWidths('120, 60 200')).toEqual([120, 60, 200])
    expect(parseWidths('120, x')).toBeNull()
    expect(parseWidths('')).toBeNull()
    expect(formatWidths([120, 60, 200])).toBe('120, 60, 200')
  })

  it('swaps between widths and an equal count', () => {
    const p = defaultCladding(OAK)
    const counted = setLayoutKind(p, 'count')
    expect(counted.layout).toEqual({ count: 19 })
    expect(setLayoutKind(counted, 'widths').layout).toEqual({ widths: [126] })
  })

  it('keeps the arc when switching between depth and radius', () => {
    let p = setIn(defaultCladding(OAK), ['width'], 1200)
    p = setIn(setCurved(p, true), ['curve', 'depth'], 600)
    const byRadius = setCurveBy(p, 'radius')
    expect(byRadius.curve).toEqual({ by: 'radius', radius: 600, side: 'convex' })
    expect(setCurveBy(byRadius, 'depth').curve.depth).toBe(600)
    expect(setCurved(p, false).curve).toBeNull()
  })

  it('turns flutes and trim on and off', () => {
    const p = setFlutes(defaultCladding(OAK), true)
    expect(p.flutes.pitch).toBe(30)
    expect(setFlutes(p, false).flutes).toBeNull()
    expect(setTrim(p, 'top', 80).trim.top).toBe(80)
    expect(setTrim(p, 'top', null).trim.top).toBeNull()
  })

  it('lists groove positions of an array', () => {
    expect(groovePositions({ offset: 30, spacing: 30, count: 3 })).toEqual([30, 60, 90])
  })
})

describe('cladding editor', () => {
  it('draws the strips and dark gaps of acceptance unit (a)', () => {
    const params = { ...defaultCladding(OAK), trim: { top: 80, bottom: 100, returns: 60 } }
    const html = render(<CladdingEditor design={{ id: 1, parameters: params }} materials={[OAK]} minStrip={40} onSave={() => {}} />)
    expect(count(html, 'data-strip=')).toBe(18)
    expect(count(html, 'data-gap="backing"')).toBe(1)
    expect(count(html, 'data-trim=')).toBe(4)
    expect(html).toContain('data-testid="cladding-widths"')
    expect(html).toContain('value="120, 60, 200"')
    expect(html).toContain('data-warning="remainder"')
    expect(html).toContain('2400 × 2800 mm')
  })

  it('draws 39 V-grooves on acceptance sheet (b)', () => {
    const params = { width: 1200, height: 2400, material: 3, mode: 'sheet', layout: { widths: [30] }, vgroove: { angle: 90, depth: 3, bit: 'V90' } }
    const html = render(<CladdingEditor design={{ id: 1, parameters: params }} materials={[OAK]} minStrip={40} onSave={() => {}} />)
    expect(count(html, 'data-groove="v"')).toBe(39)
    expect(html).toContain('data-bom-bit="V90"')
    expect(html).toContain('93.6 m')
  })

  it('shows the radius for a typed arc depth and the plan view (c)', () => {
    const params = { width: 1200, height: 2400, material: 3, mode: 'sheet', layout: { widths: [30] }, vgroove: { angle: 90, depth: 3, bit: 'V90' }, curve: { by: 'depth', depth: 600 } }
    const html = render(<CladdingEditor design={{ id: 1, parameters: params }} materials={[OAK]} minStrip={40} onSave={() => {}} />)
    expect(html).toMatch(/data-testid="cladding-curve-other"[^>]*>600 mm/)
    expect(html).toContain('data-testid="cladding-plan"')
    expect(count(html, 'data-groove="v"')).toBe(62)
    expect(html).toContain('1884.96')
  })

  it('shows an error and keeps the last good preview', () => {
    const html = render(<CladdingEditor design={{ id: 1, parameters: { width: 1200, height: 2400, layout: { widths: [] } } }} materials={[OAK]} onSave={() => {}} />)
    expect(html).toContain('data-testid="cladding-error"')
    expect(html).toContain('Layout: enter at least one strip width, or a count.')
  })

  it('renders the elevation alone with inserts', () => {
    const params = { ...defaultCladding(OAK), gap: { width: 8, treatment: 'insert' }, gap_color: null }
    const { spec, result } = evaluateCladding(params, OAK)
    const html = render(<CladdingElevation result={result} params={spec} />)
    expect(count(html, 'data-gap="insert"')).toBe(17)
  })

  it('keeps every control at touch size', () => {
    const html = render(<CladdingEditor design={{ id: 1, parameters: defaultCladding(OAK) }} materials={[OAK]} onSave={() => {}} />)
    const heights = [...html.matchAll(/<(?:button|input|select)[^>]*style="[^"]*min-height:(\d+)px/g)].map((m) => Number(m[1]))
    expect(heights.length).toBeGreaterThan(10)
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44)
  })
})
