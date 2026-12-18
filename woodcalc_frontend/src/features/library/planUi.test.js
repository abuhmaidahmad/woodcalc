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
    expect(out).not.toContain('data-placed-field="z"')
    expect(out).toContain('data-placed-lock')
    expect(out).toContain('data-placed-hidden-view="plan"')
    expect(out).not.toContain('data-placed-fit')
  })

  it('locks the fields of a locked item and keeps the remove button off', () => {
    const vase = { ...newPlacedModel(vaseModel, { x: 1300, y: 280 }, ctx), locked: true }
    const out = html(React.createElement(PlacedModelPanel, { item: vase, raw: vase, ctx, badges: new Map(), onChange: () => {}, onRemove: () => {} }))
    expect(out).toMatch(/data-placed-field="x"[^>]*disabled|disabled[^>]*data-placed-field="x"/)
    expect(out).toMatch(/data-remove-placed[^>]*disabled|disabled[^>]*data-remove-placed/)
  })

  it('offers the openings an appliance fits and warns about a size mismatch', () => {
    const tower = { id: 't1', category: 'tall', subtype: 'Oven Tower', x: 0, y: 0, width: 600, depth: 560, height: 2200, baseHeight: 800 }
    const ovenModel = { id: 9, name: 'Oven', category: 'appliance', kind: 'oven', mount_type: 'floor', width_mm: 800, height_mm: 595, depth_mm: 560, file: '/o.glb', unit_price: 500 }
    const c2 = { ...ctx, cabinets: [tower] }
    const oven = newPlacedModel(ovenModel, { x: 300, y: 280 }, c2)
    const out = html(React.createElement(PlacedModelPanel, { item: oven, raw: oven, ctx: c2, badges: new Map([['t1', 4]]), onChange: () => {}, onRemove: () => {} }))
    expect(out).toContain('Fitted in the oven opening of unit 4')
    expect(out).toContain('Unit 4: oven opening')
    expect(out).toContain('data-fit-warning="w"')
    expect(out).not.toContain('data-placed-field="x"')
  })

  it('gives a pendant its drop, height above the island and row tools', () => {
    const island = { id: 'i1', category: 'base', subtype: 'Drawers', x: 0, y: 0, width: 1800, depth: 900, height: 720 }
    const lamp = { id: 11, name: 'Lamp', category: 'light_pendant', kind: 'pendant', mount_type: 'ceiling', width_mm: 300, height_mm: 400, depth_mm: 300, drop_mm: 600, file: '/l.glb' }
    const c3 = { ...ctx, cabinets: [island], roomHeight: 2700 }
    const item = newPlacedModel(lamp, { x: 900, y: 450 }, c3)
    const out = html(React.createElement(PlacedModelPanel, { item, raw: item, ctx: c3, all: [item], badges: new Map(), onChange: () => {}, onRemove: () => {} }))
    expect(out).toContain('Hanging from the ceiling')
    expect(out).toContain('data-placed-field="drop"')
    expect(out).toContain('data-placed-field="clearance"')
    expect(out).toContain('data-make-row')
  })

  it('draws each placed model at its footprint in the plan', () => {
    const vase = newPlacedModel(vaseModel, { x: 1300, y: 280 }, ctx)
    const out = renderToString(React.createElement('svg', null, React.createElement(PlacedModels2D, { items: [vase], scale: 0.16, selectedId: vase.id, onMouseDown: () => {} })))
    expect(out).toContain(`data-placed-model="${vase.id}"`)
    expect(out).toContain('translate(208,44.8')
    expect(out).toContain('width="24"')
  })
})
