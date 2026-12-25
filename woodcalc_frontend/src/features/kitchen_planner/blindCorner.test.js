import { describe, it, expect } from 'vitest'
import { BLIND_PANEL_WIDTH, blindPanelWidth, blindSideOf } from './blindCorner'
import { cabinetFronts } from './elevations'
import { blindDoorOpening } from './accessories'

const blind = (extra = {}) => ({ id: 'b', category: 'base', subtype: 'Blind', width: 1200, height: 720, depth: 560, x: 0, y: 0, ...extra })

describe('blind corner width and side', () => {
  it('is 650 unless the cabinet sets its own width', () => {
    expect(blindPanelWidth(blind())).toBe(BLIND_PANEL_WIDTH)
    expect(BLIND_PANEL_WIDTH).toBe(650)
    expect(blindPanelWidth(blind({ blindWidth: 700 }))).toBe(700)
    expect(blindPanelWidth(blind({ blindWidth: '' }))).toBe(650)
    expect(blindPanelWidth(blind({ blindWidth: 0 }))).toBe(650)
  })

  it('reads the side, left when unset (the planner default)', () => {
    expect(blindSideOf(blind())).toBe('left')
    expect(blindSideOf(blind({ blindSide: 'right' }))).toBe('right')
  })

  it('the corner fitting opening follows the blind width', () => {
    expect(blindDoorOpening(blind())).toBe(1200 - 650)
    expect(blindDoorOpening(blind({ blindWidth: 700 }))).toBe(1200 - 700)
  })

  it.each([['left', 700], ['right', 700], ['left', 650], ['right', 650]])('elevation, blind side %s, width %d: door, fascia and blind on the right sides', (side, bw) => {
    const { items } = cabinetFronts(blind({ blindSide: side, blindWidth: bw }))
    // Door and fascia are slots, 3 mm gap (1.5 each side); the blind area isn't.
    const box = (i) => ({ x: i.kind === 'blind' ? i.x : i.x - 1.5, w: i.kind === 'blind' ? i.w : i.w + 3 })
    const door = box(items.find(i => i.kind === 'door'))
    const fascia = box(items.find(i => i.kind === 'fixed'))
    const hidden = box(items.find(i => i.kind === 'blind'))
    expect(door.w).toBe(1200 - bw)
    expect(fascia.w).toBe(150)
    expect(hidden.w).toBe(bw - 150)
    if (side === 'left') {
      expect([hidden.x, fascia.x, door.x]).toEqual([0, bw - 150, bw])
    } else {
      expect([door.x, fascia.x, hidden.x]).toEqual([0, 1200 - bw, 1200 - bw + 150])
    }
  })
})
