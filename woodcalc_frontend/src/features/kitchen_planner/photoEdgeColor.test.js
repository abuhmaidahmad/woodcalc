import { describe, it, expect } from 'vitest'
import { edgeColorFromPixels } from './photoEdgeColor'

describe('edgeColorFromPixels', () => {
  it('averages the photo and darkens it for the gap', () => {
    const px = new Uint8ClampedArray([200, 100, 0, 255, 100, 100, 0, 255])
    expect(edgeColorFromPixels(px, 1)).toBe('#966400')
    expect(edgeColorFromPixels(px, 0.5)).toBe('#4b3200')
  })
})
