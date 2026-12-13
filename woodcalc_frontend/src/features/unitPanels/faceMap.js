import { r2 } from './panelOverrides'

export const FACE_MAPS = {
  sideLeft: { swap: true, flipX: true, flipY: true },
  sideRight: { swap: true, flipX: false, flipY: false },
  up: { swap: false, flipX: false, flipY: false },
  down: { swap: false, flipX: true, flipY: false },
  front: { swap: true, flipX: false, flipY: false },
}

export function faceSize(map, length, width) {
  return map.swap ? { width: r2(width), height: r2(length) } : { width: r2(length), height: r2(width) }
}

export function isMirrored(map) {
  return [map.swap, map.flipX, map.flipY].filter(Boolean).length % 2 === 1
}

export function faceToPart(map, length, width) {
  return ([u, v]) => {
    const a = map.swap ? v : u
    const b = map.swap ? u : v
    return [map.flipX ? length - a : a, map.flipY ? width - b : b]
  }
}

export function partToFace(map, length, width) {
  return ([x, y]) => {
    const a = map.flipX ? length - x : x
    const b = map.flipY ? width - y : y
    return map.swap ? [b, a] : [a, b]
  }
}
