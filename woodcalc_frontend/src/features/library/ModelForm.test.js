import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { formProblems, formToFields } from './modelFields'
import ModelForm from './ModelForm'
import { ModelCard } from '../../pages/ModelLibrary'

const form = { name: ' Fridge ', brand: '', category: 'appliance', kind: 'fridge', width_mm: '600', height_mm: '850', depth_mm: '600', mount_type: 'floor', mount_height_mm: '1200', unit_price: '420', in_proposal: true, licence: '', source: '' }
const html = (el) => renderToString(React.createElement(LanguageProvider, null, el)).replace(/<!-- -->/g, '')

describe('model form', () => {
  it('turns the form into API fields', () => {
    expect(formToFields(form)).toMatchObject({ name: 'Fridge', width_mm: 600, height_mm: 850, depth_mm: 600, mount_height_mm: null, unit_price: '420', in_proposal: true })
    expect(formToFields({ ...form, mount_type: 'wall' }).mount_height_mm).toBe(1200)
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
})
