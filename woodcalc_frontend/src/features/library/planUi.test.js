import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { PickerList } from './LibraryPicker'
import PlacedModelPanel from './PlacedModelPanel'
import PlacedModels2D from './PlacedModels2D'
import { newPlacedModel } from './placement'

const html = (el) => renderToString(React.createElement(LanguageProvider, null, el)).replace(/<!-- -->/g, '')
const cab = { id: 'b1', category: 'base', subtype: 'Door', x: 1000, y: 0, width: 600, depth: 560, height: 720 }
const vaseModel = { id: 7, name: 'Vase', category: 'decor', kind: 'vase', mount_type: 'surface', width_mm: 150, height_mm: 300, depth_mm: 150, file: '/m/vase.glb', unit_price: '45.00', in_proposal: false }
const ctx = { cabinets: [cab], walls: [], countertopThickness: 30 }

describe('planner model UI', () => {
  it('lists library models with a 44 px add button', () => {
    const out = html(React.createElement(PickerList, { items: [vaseModel], onAdd: () => {} }))
    expect(out).toContain('data-add-placed="7"')
    expect(out).toContain('min-width:44px')
    expect(out).toContain('150x300x150')
  })

  it('shows where a placed vase sits, with typed fields and the share switch', () => {
    const vase = newPlacedModel(vaseModel, { x: 1300, y: 280 }, ctx)
    const out = html(React.createElement(PlacedModelPanel, { item: vase, raw: vase, ctx, badges: new Map([['b1', 3]]), onChange: () => {}, onRemove: () => {} }))
    expect(out).toContain('On the countertop of unit 3')
    expect(out).toContain('data-placed-field="x"')
    expect(out).toContain('value="1300"')
    expect(out).toContain('data-placed-hidden-share')
    expect(out).toMatch(/data-placed-field="z"[^>]*disabled|disabled[^>]*data-placed-field="z"/)
  })

  it('draws each placed model at its footprint in the plan', () => {
    const vase = newPlacedModel(vaseModel, { x: 1300, y: 280 }, ctx)
    const out = renderToString(React.createElement('svg', null, React.createElement(PlacedModels2D, { items: [vase], scale: 0.16, selectedId: vase.id, onMouseDown: () => {} })))
    expect(out).toContain(`data-placed-model="${vase.id}"`)
    expect(out).toContain('translate(208,44.8')
    expect(out).toContain('width="24"')
  })
})
