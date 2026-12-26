import { describe, it, expect } from 'vitest'
import { chooseViewDirection } from './viewDirection'

const cab = (x, y) => ({ x, y, width: 600, depth: 600 })
const cabinets = [cab(0, 0), cab(1000, 0), cab(2000, 0), cab(3400, 1000), cab(3400, 2000)]
const top = [[0, 0], [4000, 0]], right = [[4000, 0], [4000, 4000]], bottom = [[4000, 4000], [0, 4000]], left = [[0, 4000], [0, 0]]

describe('3D starting view', () => {
  it('keeps the front view when it is open', () => {
    expect(chooseViewDirection([top, right], cabinets, [2000, 2000], 8000)).toEqual([0.38, 1])
  })
  it('looks in from the open side when a wall stands in front', () => {
    expect(chooseViewDirection([top, right, bottom], cabinets, [2000, 2000], 8000)[0]).toBe(-1)
  })
  it('keeps the front view in a closed room or without walls', () => {
    expect(chooseViewDirection([top, right, bottom, left], cabinets, [2000, 2000], 8000)).toEqual([0.38, 1])
    expect(chooseViewDirection([], cabinets, [0, 0], 8000)).toEqual([0.38, 1])
  })
})
