import { describe, it, expect } from 'vitest'
import { floorPlanModel } from './floorPlan'
import { PLANNER_SCALE } from './wallGeometry'

const px = (mm) => mm * PLANNER_SCALE
const walls = [
  { x1: px(0), y1: px(0), x2: px(3600), y2: px(0), thickness: 120 },
  { x1: px(3600), y1: px(0), x2: px(3600), y2: px(3000), thickness: 120 },
  { x1: px(3600), y1: px(3000), x2: px(0), y2: px(3000), thickness: 120 },
  { x1: px(0), y1: px(3000), x2: px(0), y2: px(0), thickness: 120 },
]
const base = (id, x, w, extra = {}) => ({ id, category: 'base', subtype: 'Standard', x, y: 0, width: w, depth: 560, height: 720, baseHeight: 720, ...extra })

describe('floorPlanModel', () => {
  const elements = [{ id: 'win', type: 'window', embeddedInWall: true, wallIndex: 0, x: 2100, y: 0, w: 900 }]
  const model = floorPlanModel({ cabinets: [base('a', 0, 1100), base('b', 1100, 600)], walls, elements })
  const labels = (kind) => model.dims.filter(d => d.kind === kind).map(d => d.label)

  it('dimensions every wall inside length', () => {
    expect(labels('wall')).toEqual([3600, 3000, 3600, 3000])
  })

  it('chains openings from the wall corners', () => {
    expect(labels('opening')).toEqual([1650, 900, 1050])
  })

  it('chains the cabinet run from the corners, in front of the units', () => {
    expect(labels('run')).toEqual([1100, 600, 1900])
    const run = model.dims.find(d => d.kind === 'run')
    expect(Math.abs(run.n.x)).toBe(0)
    expect(run.n.y).toBe(1)
    expect(run.offset).toBe(560 + 250)
  })

  it('gives overall outer sizes and puts wall thickness outside the room', () => {
    expect(labels('overall')).toEqual([3840, 3240])
    const top = model.walls[0].pts
    expect(Math.min(...top.map(p => p.y))).toBe(-120)
  })

  it('draws a door swinging into the room', () => {
    const doorModel = floorPlanModel({ walls, elements: [{ id: 'd', type: 'door', embeddedInWall: true, wallIndex: 2, x: 2600, y: 3000, w: 900 }] })
    const [door] = doorModel.openings
    expect(door.openEnd.y).toBeLessThan(3000)
  })
})
