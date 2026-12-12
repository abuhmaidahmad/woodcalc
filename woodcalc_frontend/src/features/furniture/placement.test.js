import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  ORIENTATIONS, cleanRotation, compensateShift, nextPartPosition, normalizeAngle, partBox, placementFromObject,
  snapPlacement, snapRotation,
} from './placement'
import { partTransform } from './outlineShape'

const part = (id, extra = {}) => ({
  id, width: 600, height: 400, thickness: 18,
  position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, mirror: { x: false, y: false, z: false }, ...extra,
})

const close = (box, expected) => {
  ;['x', 'y', 'z'].forEach((k) => {
    expect(box.min[k]).toBeCloseTo(expected.min[k], 6)
    expect(box.max[k]).toBeCloseTo(expected.max[k], 6)
  })
}

describe('partBox', () => {
  it('is width by height by thickness for an upright part', () => {
    close(partBox(part(1, { position: { x: 10, y: 20, z: 30 } })), { min: { x: 10, y: 20, z: 30 }, max: { x: 610, y: 420, z: 48 } })
  })

  it('turns the width into depth for a side part', () => {
    close(partBox(part(1, { rotation: ORIENTATIONS.side })), { min: { x: -18, y: 0, z: 0 }, max: { x: 0, y: 400, z: 600 } })
  })

  it('lays a flat part on the floor with its thickness up', () => {
    close(partBox(part(1, { rotation: ORIENTATIONS.flat })), { min: { x: 0, y: 0, z: -400 }, max: { x: 600, y: 18, z: 0 } })
  })

  it('matches the three.js transform of the mesh', () => {
    const p = part(1, { position: { x: 100, y: 50, z: -20 }, rotation: { x: 10, y: 35, z: -20 }, mirror: { x: true, y: false, z: false } })
    const t = partTransform(p)
    const obj = new THREE.Object3D()
    obj.position.set(...t.position)
    obj.rotation.set(...t.rotation)
    obj.scale.set(...t.scale)
    obj.updateMatrixWorld()
    const geo = new THREE.BoxGeometry(600, 400, 18).translate(300, 200, 9)
    const box = new THREE.Box3().setFromBufferAttribute(geo.attributes.position.clone().applyMatrix4(obj.matrixWorld))
    const mine = partBox(p)
    ;['x', 'y', 'z'].forEach((k) => {
      expect(mine.min[k]).toBeCloseTo(box.min[k] * 1000, 3)
      expect(mine.max[k]).toBeCloseTo(box.max[k] * 1000, 3)
    })
  })
})

describe('snapPlacement', () => {
  const side = part(1, { rotation: ORIENTATIONS.side, width: 500, height: 700 })

  it('snaps a face onto the face of a nearby part', () => {
    const shelf = part(2, { rotation: ORIENTATIONS.flat, width: 800, height: 500, position: { x: 12, y: 300, z: 500 } })
    const { position, snaps } = snapPlacement(shelf, [side, shelf])
    expect(position.x).toBe(0)
    expect(snaps.find((s) => s.axis === 'x')).toMatchObject({ kind: 'face', target: 1 })
    expect(position.z).toBe(500)
  })

  it('lines up edges flush', () => {
    const shelf = part(2, { rotation: ORIENTATIONS.flat, width: 800, height: 500, position: { x: 0, y: 300, z: 507 } })
    const { position } = snapPlacement(shelf, [side, shelf])
    expect(position.z).toBe(500)
    expect(position.y).toBe(300)
  })

  it('drops a part onto the floor', () => {
    const { position, snaps } = snapPlacement(part(2, { position: { x: 2000, y: 14, z: 0 } }), [side])
    expect(position.y).toBe(0)
    expect(snaps[0].kind).toBe('floor')
  })

  it('leaves far parts alone', () => {
    const far = part(2, { position: { x: 3000, y: 500, z: 3000 } })
    expect(snapPlacement(far, [side, far])).toEqual({ position: { x: 3000, y: 500, z: 3000 }, snaps: [] })
  })

  it('does not snap to parts that are apart on another axis', () => {
    const above = part(2, { position: { x: 610, y: 2000, z: 0 } })
    const base = part(3)
    expect(snapPlacement(above, [base, above]).position.x).toBe(610)
  })
})

describe('angles and shifts', () => {
  it('normalises angles to -180..180', () => {
    expect(normalizeAngle(270)).toBe(-90)
    expect(normalizeAngle(-190)).toBe(170)
    expect(cleanRotation({ x: 360, y: 45.004, z: '12' })).toEqual({ x: 0, y: 45, z: 12 })
  })

  it('snaps rotations to 15 degrees', () => {
    expect(snapRotation({ x: 7.4, y: 89, z: -97 })).toEqual({ x: 0, y: 90, z: -90 })
    expect(snapRotation({ x: 7.4, y: 0, z: 0 }, 0)).toEqual({ x: 7.4, y: 0, z: 0 })
  })

  it('moves the part so a shifted outline stays in place', () => {
    expect(compensateShift(part(1, { position: { x: 100, y: 0, z: 0 } }), [20, -5])).toEqual({ x: 80, y: 5, z: 0 })
    const side = compensateShift(part(1, { rotation: ORIENTATIONS.side }), [20, 0])
    expect(side.x).toBe(0)
    expect(side.z).toBe(-20)
    expect(compensateShift(part(1, { mirror: { x: true } }), [20, 0]).x).toBe(20)
  })

  it('places a new part beside the others', () => {
    expect(nextPartPosition([])).toEqual({ x: 0, y: 0, z: 0 })
    expect(nextPartPosition([part(1)])).toEqual({ x: 650, y: 0, z: 0 })
  })

  it('reads a placement back from a moved object', () => {
    const obj = new THREE.Object3D()
    obj.position.set(0.1234, 0.5, -0.25)
    obj.rotation.set(Math.PI / 2, 0, -Math.PI / 4)
    expect(placementFromObject(obj)).toEqual({ position: { x: 123.4, y: 500, z: -250 }, rotation: { x: 90, y: 0, z: -45 } })
  })
})
