import { describe, expect, it } from 'vitest'
import { applyMatrix, kitchenOrient, kitchenShapes, normalOf, shapedMatrix } from './shaped3d'
import { kitchenUnitPanels } from './kitchenPanels'
import { editPanel, plainSource } from './editing'
import { setCorner } from '../furniture/editorOps'

const close = (a, b) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9))

describe('placing a shaped panel in the cabinet', () => {
  it('points every show face outward', () => {
    expect(normalOf('sideLeft')).toEqual([-1, 0, 0])
    expect(normalOf('sideRight')).toEqual([1, 0, 0])
    expect(normalOf('front')).toEqual([0, 0, 1])
    expect(normalOf('up')).toEqual([0, 1, 0])
    expect(normalOf('down')).toEqual([0, -1, 0])
  })

  it('fills the box the plain panel used, with the front edge of a side at the front', () => {
    const box = [0.018, 0.72, 0.56]
    const pos = [-0.291, 0.36, 0]
    const size = { width: 560, height: 720 }
    const left = shapedMatrix('sideLeft', size, 18, box, pos)
    close(applyMatrix(left, [0, 0, 0]), [-0.291 + 0.009, 0, -0.28])
    close(applyMatrix(left, [560, 720, 18]), [-0.3, 0.72, 0.28])
    const right = shapedMatrix('sideRight', size, 18, box, [0.291, 0.36, 0])
    close(applyMatrix(right, [0, 0, 18]), [0.3, 0, 0.28])
  })

  it('keeps the matrix right handed so faces are not turned inside out', () => {
    ;['sideLeft', 'sideRight', 'front', 'up', 'down'].forEach((o) => {
      const m = shapedMatrix(o, { width: 100, height: 200 }, 18, [1, 1, 1], [0, 0, 0])
      const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5])
      expect(det).toBeGreaterThan(0)
    })
  })

  it('names the orientation of each kitchen panel', () => {
    expect(['side-left', 'side-right', 'bottom', 'top', 'door-2', 'drawer-front-3', 'panel', 'shelf-1'].map(kitchenOrient))
      .toEqual(['sideLeft', 'sideRight', 'up', 'down', 'front', 'front', 'sideRight', null])
  })

  it('gives the applied edits of a customized cabinet and nothing for a plain one', () => {
    const cab = { id: 1, category: 'base', subtype: 'Drawers', width: 600, height: 720, depth: 560 }
    expect(kitchenShapes(cab)).toBeNull()
    const side = kitchenUnitPanels(cab).find((p) => p.role === 'side-right')
    const ov = editPanel(side, null, { source: setCorner(plainSource(side), 0, 'round', 60) }).override
    expect(Object.keys(kitchenShapes({ ...cab, panelOverrides: { 'side-right': ov } }))).toEqual(['side-right'])
  })
})

describe('placing shaped panels in a wardrobe', async () => {
  const { closetShapes } = await import('./shaped3d')
  const { closetPanelsFromRaw } = await import('./closetPanels')
  const { DEFAULT_WARDROBE_STANDARD: STD } = await import('../wardrobe/wardrobeStandard')
  const { defaultDesign, computeWardrobe } = await import('../wardrobe/wardrobeEngine')
  const design = defaultDesign(STD)
  const result = computeWardrobe(design, STD)
  const panels = closetPanelsFromRaw(result.rawParts)
  const edit = (role, v = 0) => {
    const p = panels.find((x) => x.role === role)
    return editPanel(p, null, { source: setCorner(plainSource(p), v, 'round', 30) }).override
  }

  it('finds nothing for a plain wardrobe', () => {
    expect(closetShapes(design, panels, result.geometry)).toBeNull()
  })

  it('matches each edited door, side and lid to its box in the 3D geometry', () => {
    const unit = { ...design, panelOverrides: { 'S2/D2': edit('S2/D2'), 'S1/SD1': edit('S1/SD1'), 'S3/TOP1': edit('S3/TOP1'), 'S3/BOT1': edit('S3/BOT1') } }
    const shapes = closetShapes(unit, panels, result.geometry)
    const byRole = Object.fromEntries([...shapes].map(([i, s]) => [s.role, result.geometry[i]]))
    expect(byRole['S2/D2']).toMatchObject({ kind: 'door', section: 1, x: 1201.5, loft: false })
    expect(byRole['S1/SD1']).toMatchObject({ kind: 'carcass', x: 0, w: 18, h: 2000 })
    expect(byRole['S3/TOP1'].y).toBeGreaterThan(byRole['S3/BOT1'].y)
    expect(byRole['S3/BOT1']).toMatchObject({ kind: 'carcass', x: 1618, h: 18 })
  })
})
