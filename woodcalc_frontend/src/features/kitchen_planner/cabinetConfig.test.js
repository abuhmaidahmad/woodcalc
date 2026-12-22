import { describe, it, expect } from 'vitest'
import { calculateCabinet, cabinetConfig } from './formulaEngine'

// cabinetConfig() is the only bridge from a saved cabinet to calculateCabinet(),
// so every field the engine reads must pass through it.
describe('cabinetConfig carries legDepth and blindSide', () => {
  const lShape = { category: 'corner', subtype: 'L-Shape', width: 900, height: 740, depth: 900, doorStyle: 'Handle' }

  it('passes both fields through', () => {
    const cfg = cabinetConfig({ ...lShape, legDepth: 590, blindSide: 'right' })
    expect(cfg.legDepth).toBe(590)
    expect(cfg.blindSide).toBe('right')
  })

  // Corner door = corner width - arm depth - 18 (side panel) - 3 (gap).
  it('sizes L-shape doors from the cabinet legDepth', () => {
    const withLeg = calculateCabinet(cabinetConfig({ ...lShape, legDepth: 590 }))
    expect(withLeg.doors.map(d => d.width)).toEqual([289, 289])
    const def = calculateCabinet(cabinetConfig(lShape))
    expect(def.doors.map(d => d.width)).not.toEqual([289, 289])
  })
})
