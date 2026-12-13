import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import CustomizePanel, { CustomizedBadge } from './CustomizePanel'
import UnitCustomize from './UnitCustomize'
import PresetList from './PresetList'
import { kitchenUnitPanels } from './kitchenPanels'
import { editPanel, panelLabel, plainSource } from './editing'
import { setCorner } from '../furniture/editorOps'
import { DEFAULT_WARDROBE_STANDARD as STD } from '../wardrobe/wardrobeStandard'
import { defaultDesign } from '../wardrobe/wardrobeEngine'
import en from '../../i18n/en.json'
import ar from '../../i18n/ar.json'

const html = (node) => renderToString(<LanguageProvider>{node}</LanguageProvider>).replace(/<!-- -->/g, '')
const cab = { id: 1, category: 'base', subtype: 'Drawers', label: 'Base 600', width: 600, height: 720, depth: 560 }

describe('Customize this cabinet', () => {
  const panels = kitchenUnitPanels(cab)
  const side = panels.find((p) => p.role === 'side-right')
  const edit = editPanel(side, null, { source: setCorner(plainSource(side), 0, 'round', 60) }).override

  it('shows the action and no badge on a plain unit', () => {
    const out = html(<CustomizePanel unitTitle="Base 600" panels={panels} overrides={null} onChange={() => {}} />)
    expect(out).toContain('data-customize="1"')
    expect(out).toContain(en.unitPanels.customizeTitle)
    expect(out).not.toContain('data-customized')
    expect(html(<CustomizedBadge unit={cab} />)).toBe('')
  })

  it('shows the customized badge and every refit warning', () => {
    const issues = [{ role: 'side-right', code: 'no_fit', drawn: { width: 560, height: 720 } }, { role: 'door-1', code: 'missing', drawn: { width: 397, height: 717 } }]
    const out = html(<CustomizePanel unitTitle="Base 600" panels={panels} overrides={{ 'side-right': edit }} issues={issues} onChange={() => {}} />)
    expect(out).toContain('data-customized="1"')
    expect(out).toContain('data-override-issue="no_fit"')
    expect(out).toContain('data-override-issue="missing"')
    expect(out).toContain(en.unitPanels.removeEdit)
    expect(html(<CustomizedBadge unit={{ ...cab, panelOverrides: { 'side-right': edit } }} />)).toContain(en.unitPanels.customized)
  })

  it('renders nothing for a unit with no editable panels', () => {
    expect(html(<CustomizePanel unitTitle="x" panels={[]} overrides={null} onChange={() => {}} />)).toBe('')
  })

  it('lists the panels of a wardrobe', () => {
    const out = html(<UnitCustomize unit={defaultDesign(STD)} std={STD} title="Wardrobe" onChange={() => {}} />)
    expect(out).toContain('data-customize-panel="1"')
  })

  it('names kitchen panels in both languages', () => {
    const t = (key, vars = {}) => key.split('.').reduce((o, k) => o[k], en).replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k])
    const names = panels.map((p) => panelLabel(t, p))
    expect(names).toContain('Right side')
    expect(names).toContain('Drawer front 1')
    expect(panelLabel(t, { role: 'S1/D1', name: 'Door', section: 'S1' })).toBe('Door · S1')
    expect(Object.keys(ar.unitPanels).sort()).toEqual(Object.keys(en.unitPanels).sort())
  })
})

describe('Customize panel with missing fields', () => {
  const cab = { id: 2, category: 'base', subtype: 'Drawers', label: 'Drawers 750', width: 750, height: 720, depth: 580 }
  const panels = kitchenUnitPanels(cab)

  it('names a panel without a role or section without throwing', () => {
    const t = (k) => k
    expect(panelLabel(t, undefined)).toBe('')
    expect(panelLabel(t, {})).toBe('')
    expect(panelLabel(t, { role: null })).toBe('')
    expect(panelLabel(t, { name: 'Door' })).toBe('Door')
  })

  it('renders when panels, presets or issues hold incomplete entries', () => {
    const broken = [...panels, undefined, { role: 'door-9' }, { size: { width: 1, height: 1 } }]
    const issues = [{ role: 'gone', code: 'no_fit' }, { code: 'missing' }]
    const out = html(<CustomizePanel unitTitle={undefined} panels={broken} overrides={undefined} issues={issues} presets={['roundedEnd', 'noSuchPreset', undefined]} unit={cab} onChange={() => {}} onUnitChange={() => {}} />)
    expect(out).toContain('data-customize-panel="1"')
    expect(out).toContain('data-override-issue="no_fit"')
  })

  it('lists only presets it knows', () => {
    const out = html(<PresetList presets={['roundedEnd', 'noSuchPreset', undefined]} panels={panels} onApply={() => ({})} />)
    expect(out).toContain('data-preset="roundedEnd"')
    expect(out).not.toContain('noSuchPreset')
    expect(out).not.toContain('unitPanels.')
    expect(html(<PresetList presets={['noSuchPreset']} panels={undefined} onApply={() => ({})} />)).toBe('')
  })

  it('renders nothing for a unit with no panels at all', () => {
    expect(html(<CustomizePanel unitTitle="x" panels={undefined} overrides={null} onChange={() => {}} />)).toBe('')
  })
})
