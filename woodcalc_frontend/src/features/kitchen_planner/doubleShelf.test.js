import { describe, it, expect } from 'vitest'
import { calculateCabinet, cabinetConfig, panelEdgeBanding, shelfLedMeters, maxShelvesFor, SHELF_LAYER } from './formulaEngine'
import { buildMachining } from './machining'

const openBox = (extra = {}) => ({
  id: 'ob', category: 'wall', subtype: 'Open Shelf', width: 1450, height: 1500, depth: 260,
  shelfCount: 3, material: 'particleboard', doorStyle: 'Handle', shelfMaterial: 'wood', ...extra,
})
const panels = (c) => calculateCabinet(cabinetConfig(c)).panels
const ledOps = (c) => buildMachining({ ...cabinetConfig(c), ledStripShelves: !!c.ledStripShelves }).parts
  .map(p => ({ p, ops: p.machining_ops.filter(o => o.rule === 'led_groove') }))
  .filter(r => r.ops.length)

describe('double thickness open box shelves', () => {
  it('cuts a glued bottom layer per shelf', () => {
    const ps = panels(openBox({ shelfDouble: true }))
    const top = ps.find(p => p.name === 'Shelf (18mm)')
    const layer = ps.find(p => p.name === SHELF_LAYER)
    expect(top).toMatchObject({ qty: 3, thickness: 18, doubleShelf: true })
    expect(layer).toMatchObject({ qty: 3, thickness: 18, width: top.width, depth: top.depth, shelfLayer: true })
  })

  it('bands the shelf all round with the wide band and leaves the layer unbanded', () => {
    const ps = panels(openBox({ shelfDouble: true }))
    expect(panelEdgeBanding(ps.find(p => p.name === 'Shelf (18mm)'), 'White', 'Oak', 'White', 'Oak', 'Handle'))
      .toEqual({ T: 'White · 42mm', B: 'White · 42mm', L: 'White · 42mm', R: 'White · 42mm' })
    expect(panelEdgeBanding(ps.find(p => p.name === SHELF_LAYER), 'White', 'Oak', 'White', 'Oak', 'Handle'))
      .toEqual({ T: 'None', B: 'None', L: 'None', R: 'None' })
  })

  it('is ignored for glass shelves', () => {
    expect(panels(openBox({ shelfMaterial: 'glass', shelfDouble: true })).find(p => p.name === SHELF_LAYER)).toBeUndefined()
  })

  it('keeps single shelves unchanged without the option', () => {
    const ps = panels(openBox())
    expect(ps.find(p => p.name === SHELF_LAYER)).toBeUndefined()
    expect(ps.find(p => p.name === 'Shelf (18mm)').doubleShelf).toBe(false)
  })

  it('still allows max shelves with 250mm clearance', () => {
    expect(maxShelvesFor(openBox({ shelfDouble: true }))).toBe(4)
  })

  it('places each layer under its shelf in machining', () => {
    const parts = buildMachining(cabinetConfig(openBox({ shelfDouble: true }))).parts
    const shelf = parts.find(p => p.id === 'shelf-1')
    const layer = parts.find(p => p.id === 'shelf-layer-1')
    expect(layer.box.z1).toBe(shelf.box.z0)
    expect(shelf.plannedHeight).toBe(layer.box.z0)
  })
})

describe('top panel LED like the shelves', () => {
  it('bills one strip per shelf plus the top panel', () => {
    expect(shelfLedMeters(openBox({ ledStripShelves: true }))).toBeCloseTo(4 * 1.41)
  })

  it('grooves the top panel underside 30mm from the front', () => {
    const top = ledOps(openBox({ ledStripShelves: true })).find(r => r.p.id === 'top')
    expect(top.ops).toHaveLength(1)
    expect(top.ops[0]).toMatchObject({ face: 'TOP', x: 0, x2: top.p.length, width: 19, depth: 12.5 })
    expect(Math.min(top.ops[0].y, top.p.width - top.ops[0].y)).toBe(30)
  })

  it('grooves the bottom layer of double shelves, not the top layer', () => {
    const rows = ledOps(openBox({ ledStripShelves: true, shelfDouble: true }))
    expect(rows.filter(r => r.p.source === SHELF_LAYER)).toHaveLength(3)
    expect(rows.filter(r => r.p.source === 'Shelf (18mm)')).toHaveLength(0)
  })

  it('grooves the top panel on glass shelf boxes too', () => {
    const rows = ledOps(openBox({ ledStripShelves: true, shelfMaterial: 'glass' }))
    expect(rows.map(r => r.p.id)).toEqual(['top'])
  })
})
