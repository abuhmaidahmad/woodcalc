import { describe, it, expect } from 'vitest'
import { buildLibrary } from '../kitchen_planner/CabinetCatalog'
import { BUILTIN_HEIGHT_STANDARDS } from '../kitchen_planner/heights'
import { searchableTemplates, searchTemplates } from './cabinetSearch'
import { templateTag } from './CabinetPicker'

const all = searchableTemplates(buildLibrary(BUILTIN_HEIGHT_STANDARDS[0]))
const ids = (list) => list.map(t => t.id)

describe('Quick Order cabinet search', () => {
  it('searches every group at once by the first letters of the name', () => {
    const blind = searchTemplates(all, 'bli', null, 50)
    // Corner blinds 1000/1100/1200 (listed with base and corner, shown once) and tall blinds.
    expect(ids(blind)).toEqual(['base_blind_1000', 'base_blind_1100', 'base_blind_1200', 'tall_blind_1100', 'tall_blind_1200'])
    expect(new Set(blind.map(t => t.category))).toEqual(new Set(['corner', 'tall']))
    expect(blind.every(t => /blind/i.test(t.label) || /blind/i.test(t.subtype))).toBe(true)
    expect(ids(searchTemplates(all, 'fill', null, 50))).toContain('acc_filler_50')
    expect(ids(searchTemplates(all, 'side pan', null, 50))).toContain('acc_sidepanel_base')
  })

  it('matches each typed word to the start of a word', () => {
    expect(ids(searchTemplates(all, 'blind 12', null, 50))).toContain('base_blind_1200')
    expect(ids(searchTemplates(all, 'lind', null, 50))).toEqual([])
  })

  it('lists each catalog cabinet once, with its group', () => {
    expect(new Set(ids(all)).size).toBe(all.length)
    expect(all.every(t => t.group)).toBe(true)
  })

  it('tags each result with its category', () => {
    const t = (k) => k
    const tags = Object.fromEntries(searchTemplates(all, 'blind', null, 50).map(tpl => [tpl.id, templateTag(tpl, t)]))
    expect(tags.base_blind_1200).toBe('quickOrder.group_corner')
    expect(tags.tall_blind_1200).toBe('quickOrder.group_tall')
    expect(templateTag(all.find(x => x.id === 'acc_filler_50'), t)).toBe('Filler')
  })

  it('puts the company\'s most used first (Quick Order lines and planner rooms)', () => {
    const plain = ids(searchTemplates(all, 'blind', null, 50))
    const usage = { templates: { base_blind_1200: 7 }, labels: { 'corner|Blind 1100': 3 } }
    const ranked = searchTemplates(all, 'blind', usage, 50).map(t => t.id)
    expect(ranked[0]).toBe('base_blind_1200')
    expect(ranked.slice(0, 2).map(id => all.find(t => t.id === id).label)).toContain('Blind 1100')
    expect(new Set(ranked)).toEqual(new Set(plain))
    // An empty box lists the most used.
    expect(searchTemplates(all, '', usage, 5)[0].id).toBe('base_blind_1200')
  })
})
