import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { fieldsToFormData, formProblems, formToFields, slotsFromNames } from './modelFields'
import ModelForm from './ModelForm'
import { ModelCard } from '../../pages/ModelLibrary'

const form = { name: ' Fridge ', brand: '', category: 'appliance', kind: 'fridge', width_mm: '600', height_mm: '850', depth_mm: '600', mount_type: 'floor', mount_height_mm: '1200', drop_mm: '', material_slots: [], unit_price: '420', in_proposal: true, licence: '', source: '' }
const html = (el) => renderToString(React.createElement(LanguageProvider, null, el)).replace(/<!-- -->/g, '')

describe('model form', () => {
  it('turns the form into API fields', () => {
    expect(formToFields(form)).toMatchObject({ name: 'Fridge', width_mm: 600, height_mm: 850, depth_mm: 600, mount_height_mm: null, unit_price: '420', in_proposal: true })
    expect(formToFields({ ...form, mount_type: 'wall' }).mount_height_mm).toBe(1200)
  })

  it('sends the ceiling drop and only the ticked material slots', () => {
    const slots = [{ name: 'Fabric', label: ' Seat ', preset: 'fabric', color: '#aa0000', enabled: true }, { name: 'Legs', label: 'Legs', preset: '', color: '', enabled: false }]
    const f = formToFields({ ...form, category: 'chair', mount_type: 'ceiling', drop_mm: '650', material_slots: slots })
    expect(f.drop_mm).toBe(650)
    expect(f.material_slots).toEqual([{ name: 'Fabric', label: 'Seat', preset: 'fabric', color: '#aa0000' }])
    expect(formToFields({ ...form, drop_mm: '650' }).drop_mm).toBeNull()
    const data = fieldsToFormData(f)
    expect(JSON.parse(data.get('material_slots'))).toEqual(f.material_slots)
    expect(data.get('in_proposal')).toBe('true')
    expect(data.has('mount_height_mm')).toBe(false)
  })

  it('keeps saved slot settings when the material names are read again', () => {
    const saved = [{ name: 'Fabric', label: 'Seat', preset: 'fabric', color: '#aa0000' }]
    expect(slotsFromNames(['Fabric', 'Legs'], saved)).toEqual([saved[0], { name: 'Legs', label: 'Legs', preset: '', color: '' }])
  })

  it('lists what is missing before saving', () => {
    expect(formProblems(form)).toEqual([])
    expect(formProblems({ ...form, name: ' ', depth_mm: '0', unit_price: '-1' })).toEqual(['name', 'depth_mm', 'unit_price'])
  })

  it('renders the upload form with large controls and no save before a file', () => {
    const out = html(React.createElement(ModelForm, { onSaved: () => {} }))
    expect(out).toContain('data-file-input="1"')
    expect(out).toMatch(/data-save-model="1"[^>]*disabled=""|disabled=""[^>]*data-save-model="1"/)
    expect(out).toContain('min-height:44px')
  })

  it('renders a library card with its size, price and favorite star', () => {
    const item = { id: 3, name: 'Fridge 60', brand: 'Acme', kind: 'fridge', category: 'appliance', width_mm: 600, height_mm: 850, depth_mm: 600, mount_type: 'floor', unit_price: '420.00', in_proposal: true, is_favorite: true, checks: { warnings: [] } }
    const out = html(React.createElement(ModelCard, { item, onFavorite: () => {}, onEdit: () => {}, onDelete: () => {} }))
    expect(out).toContain('600 x 850 x 600 mm')
    expect(out).toContain('420.00 JD')
    expect(out).toContain('aria-pressed="true"')
  })

  it('offers a copy, not edit, on a shared item, and editing on the staff page', () => {
    const item = { id: 9, name: 'Pendant', kind: 'pendant', category: 'light_pendant', width_mm: 300, height_mm: 400, depth_mm: 300, mount_type: 'ceiling', unit_price: '0', in_proposal: true, is_global: true, checks: {} }
    const props = { item, onFavorite: () => {}, onEdit: () => {}, onDelete: () => {}, onCopy: () => {} }
    const shared = html(React.createElement(ModelCard, props))
    expect(shared).toContain('data-copy-model="9"')
    expect(shared).not.toContain('data-edit-model')
    const staff = html(React.createElement(ModelCard, { ...props, manageGlobal: true, onFavorite: null }))
    expect(staff).toContain('data-edit-model="9"')
    expect(staff).not.toContain('data-copy-model')
    expect(staff).not.toContain('data-favorite')
  })
})
