import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import OutlineEditor, { HANDLE_HIT_PX } from './OutlineEditor'
import { TypedField } from './OutlinePanel'
import { rectangleSource } from './editorOps'

const headboard = {
  ...rectangleSource(1200, 650),
  contour: [
    { type: 'line', to: [1200, 0] },
    { type: 'line', to: [1200, 650] },
    { type: 'arc', to: [0, 650], center: [600, 2090], clockwise: true },
    { type: 'line', to: [0, 0] },
  ],
  corner_treatments: [0, 1, 2, 3].map((vertex) => ({ vertex, type: 'round', size: 40 })),
  holes: [
    { type: 'slot', cx: 150, cy: 500, length: 120, width: 30 },
    { type: 'slot', cx: 1050, cy: 500, length: 120, width: 30 },
  ],
}

const render = (el) => renderToString(<LanguageProvider>{el}</LanguageProvider>).replace(/<!-- -->/g, '')

describe('OutlineEditor', () => {
  const html = render(<OutlineEditor value={headboard} />)

  it('shows the live true size on the drawing and in the panel', () => {
    expect(html).toContain('True size 1200 × 631.2 mm')
    expect(html).toMatch(/data-testid="panel-true-size"[^>]*>1200 × 631.2 mm/)
  })

  it('warns that the rounded corners make it lower than the typed 650', () => {
    expect(html).toContain('data-testid="size-warning"')
    expect(html).toContain('Height is 631.2 mm, not the 650 mm you typed. The rounded or chamfered corners change it.')
    expect(html).toContain('Use the true size as the typed size')
  })

  it('has a handle for every corner, edge middle and hole, each with a 44 px touch target', () => {
    expect(html.match(/data-vertex=/g)).toHaveLength(4)
    expect(html.match(/data-mid=/g)).toHaveLength(4)
    expect(html.match(/data-hole=/g)).toHaveLength(2)
    expect(HANDLE_HIT_PX * 2).toBeGreaterThanOrEqual(44)
    expect(html.match(new RegExp(`r="${HANDLE_HIT_PX}"`, 'g')).length).toBe(10)
    expect(html).toContain('touch-action:none')
  })

  it('always shows the selection card, with a hint when nothing is selected', () => {
    expect(html).toContain('data-testid="selection-card"')
    expect(html).toContain('data-testid="select-hint"')
  })

  it('shows no warning for a plain rectangle and the typed size fields', () => {
    const plain = render(<OutlineEditor value={rectangleSource(1000, 600)} />)
    expect(plain).not.toContain('size-warning')
    expect(plain).toMatch(/data-testid="typed-width"[^>]*value="1000"|value="1000"[^>]*data-testid="typed-width"/)
  })

  it('shows the validation error for an outline that crosses itself', () => {
    const bowtie = { contour: [{ type: 'line', to: [100, 100] }, { type: 'line', to: [100, 0] }, { type: 'line', to: [0, 100] }, { type: 'line', to: [0, 0] }] }
    const bad = render(<OutlineEditor value={bowtie} />)
    expect(bad).toContain('data-testid="outline-error"')
    expect(bad).toContain('crosses itself')
  })

  it('translates to Arabic', () => {
    const prev = globalThis.localStorage
    globalThis.localStorage = { getItem: () => 'ar', setItem: () => {} }
    try {
      const ar = render(<OutlineEditor value={headboard} />)
      expect(ar).toContain('المقاس الفعلي')
    } finally {
      globalThis.localStorage = prev
    }
  })
})

describe('TypedField', () => {
  it('is large enough to type in on an iPad', () => {
    const html = render(<TypedField title="Length" value={600} onCommit={() => true} />)
    expect(html).toContain('min-height:44px')
    expect(html).toContain('font-size:16px')
    expect(html).toContain('inputMode="decimal"')
  })
})
