import { describe, expect, it } from 'vitest'
import { fitView, outlinePath, pointsPath, toModel, toScreen, zoomAt } from './svgOutline'
import { rectangleSource } from './editorOps'
import { resolveSource } from './outline'

describe('svg outline', () => {
  it('draws one closed path per loop', () => {
    const src = { ...rectangleSource(100, 50), holes: [{ type: 'circle', cx: 50, cy: 25, diameter: 10 }] }
    const d = outlinePath(resolveSource(src).outline)
    expect(d.match(/Z/g)).toHaveLength(2)
    expect(d.startsWith('M0 0L100 0L100 50L0 50Z')).toBe(true)
    expect(pointsPath([])).toBe('')
  })

  it('fits, converts and zooms around a point', () => {
    const v = fitView([0, 0, 1000, 500], 1120, 620, 60)
    expect(v.scale).toBe(1)
    expect(toScreen(v, [0, 0])).toEqual([60, 560])
    expect(toModel(v, [60, 560])).toEqual([0, 0])
    const z = zoomAt(v, [60, 560], 2)
    expect(z.scale).toBe(2)
    expect(toScreen(z, [0, 0])).toEqual([60, 560])
  })
})
