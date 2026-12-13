import '../../test/domEnv'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { LanguageProvider } from '../../i18n/LanguageContext'
import KitchenPlannerModule from './KitchenPlannerModule'
import { buildLibrary } from './CabinetCatalog'
import en from '../../i18n/en.json'

vi.mock('../unitPanels/kitchenPanels', async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    kitchenUnitPanels: (cab) => {
      if (cab.label === 'Broken 600') throw new TypeError("Cannot read properties of undefined (reading 'split')")
      return real.kitchenUnitPanels(cab)
    },
  }
})

const SCALE = 0.16
const SPACING = 2500
const CATEGORIES = ['base', 'wall', 'tall', 'vanity', 'corner', 'specialty', 'accessories']
const defaults = {
  material: 'Particleboard', doorStyle: 'Handle', carcassColor: '#F5F0E8', carcassMaterial: 'matt',
  frontColor: '#FFFFFF', frontMaterial: 'matt', frontMaterialThickness: 18, drawerSystem: 'Local Bearing',
  drawerBoxConstruction: 'wood_box', zonePreset: null, skirtingSides: ['front'], skirtingMaterial: 'match_countertop', baseHeight: 720,
}

const importedD1 = {
  label: 'D1 Drawers 750', category: 'base', subtype: 'Drawers', icon: 'base_drawers', material: 'Particleboard',
  doorStyle: 'Push', golaColor: 'black', handlePos: 'bottom', carcassColor: '#F5F0E8', frontColor: '#FFFFFF', frontMaterial: 'matt',
  frontMaterialCode: null, frontMaterialName: null, frontTextureUrl: null, frontMaterialThickness: 18, drawerSystem: 'Local Bearing',
  drawerBoxConstruction: 'wood_box', zonePreset: '2_small_1_big_drawer', skirtingSides: ['front'], skirtingMaterial: 'match_countertop',
  baseHeight: 720, skirtingHeight: 150, tallHeight: 2220, heightStandardId: 'h720', drawerSmall: 180, drawerBig: 360,
  elevation: 0, width: 750, depth: 580, height: 720, rotation: 0, importCode: 'D1',
}

const catalogTypes = () => {
  const seen = new Set()
  const lib = buildLibrary(720)
  return CATEGORIES.flatMap((c) => lib[c]).filter((t) => {
    const key = `${t.category}|${t.subtype}|${t.hob ? 'hob' : ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const units = [
  ...catalogTypes().map((t) => ({ ...t, ...defaults })),
  importedD1,
  { ...defaults, label: 'Broken 600', category: 'base', subtype: 'Standard', width: 600, height: 720, depth: 560, icon: 'base_standard' },
].map((u, i) => ({ ...u, id: i + 1, x: (i % 8) * SPACING, y: Math.floor(i / 8) * SPACING, rotation: 0 }))

let root
let host
const errors = []
const onError = (e) => { errors.push(e.message); e.preventDefault() }
const sidebar = () => host.querySelector('#onboarding-configurator-cabinets-properties')
const shapeOf = (cab) => [...host.querySelectorAll('svg g[style*="cursor: move"]')]
  .find((g) => g.getAttribute('transform')?.startsWith(`translate(${cab.x * SCALE},${cab.y * SCALE})`))

const select = async (cab) => {
  const g = shapeOf(cab)
  expect(g, `plan shape for ${cab.label}`).toBeTruthy()
  const at = { clientX: (cab.x + cab.width / 2) * SCALE, clientY: (cab.y + cab.depth / 2) * SCALE }
  await act(async () => { g.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ...at })) })
  await act(async () => { g.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) })
}

beforeAll(async () => {
  window.addEventListener('error', onError)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => {
    root.render(<MemoryRouter><LanguageProvider><KitchenPlannerModule roomId={1} initialData={{ cabinets: units }} /></LanguageProvider></MemoryRouter>)
  })
  const tab = [...host.querySelectorAll('button')].find((b) => b.textContent.includes('Cabinets'))
  await act(async () => { tab.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
})

afterAll(async () => {
  await act(async () => root.unmount())
  window.removeEventListener('error', onError)
  vi.restoreAllMocks()
})

describe('Cabinets tab sidebar renders for every unit type', () => {
  it('covers base, drawers, sink, hob, wall, tall, corner and island units', () => {
    const has = (pred) => units.some(pred)
    expect(has((u) => u.category === 'base' && u.subtype === 'Standard')).toBe(true)
    expect(has((u) => u.subtype === 'Drawers' && !u.hob)).toBe(true)
    expect(has((u) => u.subtype === 'Sink')).toBe(true)
    expect(has((u) => u.hob || u.subtype === 'Hob + Oven')).toBe(true)
    expect(has((u) => u.category === 'wall')).toBe(true)
    expect(has((u) => u.category === 'tall')).toBe(true)
    expect(has((u) => u.category === 'corner')).toBe(true)
    expect(has((u) => u.subtype === 'Island')).toBe(true)
  })

  it.each(units.filter((u) => u.label !== 'Broken 600').map((u) => [`${u.label} (${u.category} / ${u.subtype})`, u]))('%s', async (_name, cab) => {
    errors.length = 0
    await select(cab)
    expect(host.innerHTML.length).toBeGreaterThan(0)
    expect(sidebar()).not.toBeNull()
    expect(sidebar().textContent).toContain(cab.label)
    expect(sidebar().querySelector('[data-sidebar-error]')).toBeNull()
    expect(errors).toEqual([])
  })

  it('shows the imported D1 Drawers 750 with the layout it is built with', async () => {
    await select(units.find((u) => u.importCode === 'D1'))
    const text = sidebar().textContent
    expect(text).toContain(en.kitchenPlannerModule.interiorLayout)
    expect(text).toContain(`${en.zonePresetPicker.selected} ${en.zonePresetPicker.preset4Drawers}`)
  })

  it('keeps the plan usable when one unit sidebar throws', async () => {
    const broken = units.find((u) => u.label === 'Broken 600')
    await select(broken)
    expect(sidebar().querySelector('[data-sidebar-error]').textContent).toContain(en.kitchenPlannerModule.sidebarErrorTitle)
    expect(host.querySelectorAll('svg g[style*="cursor: move"]').length).toBe(units.length)
    const sink = units.find((u) => u.subtype === 'Sink')
    await select(sink)
    expect(sidebar().querySelector('[data-sidebar-error]')).toBeNull()
    expect(sidebar().textContent).toContain(sink.label)
  })
})
