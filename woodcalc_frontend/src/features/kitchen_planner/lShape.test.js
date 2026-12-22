import { describe, it, expect } from 'vitest'
import { lShapeDoorWidths, L_DOOR_GAP } from './lShape'
import { calculateCabinet, cabinetConfig } from './formulaEngine'

// Corner door = corner width - arm depth - 18 (side panel) - 3 (gap).
describe('lShapeDoorWidths', () => {
  const corner = { category: 'corner', subtype: 'L-Shape', width: 900, height: 740, depth: 900, doorStyle: 'Handle', legDepth: 590 }

  it('gives 289 for a 900 corner with 590 arms', () => {
    expect(L_DOOR_GAP).toBe(3)
    expect(lShapeDoorWidths(corner)).toEqual([289, 289])
  })

  it('sizes each arm on its own', () => {
    expect(lShapeDoorWidths({ ...corner, width: 1000, depth: 900 })).toEqual([389, 289])
  })

  it('is what the cut list uses', () => {
    for (const cab of [corner, { ...corner, width: 1000 }, { ...corner, legDepth: undefined }]) {
      expect(calculateCabinet(cabinetConfig(cab)).doors.map(d => d.width)).toEqual(lShapeDoorWidths(cab))
    }
  })
})
