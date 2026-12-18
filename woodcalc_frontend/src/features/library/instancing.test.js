import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { groupByFile, instanceMatrix, sceneBounds, sceneMeshes } from './instancing'
import { MOUNT_PLACERS } from './placement'

const point = (m, v) => new THREE.Vector3(...v).applyMatrix4(m).toArray().map((n) => Math.round(n * 1000) / 1000)

describe('3D placement matrices', () => {
  const scene = new THREE.Group()
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.85, 0.6))
  mesh.position.set(0, 0.425, 0)
  scene.add(mesh)

  it('scales each axis to the real size and stands on the placed height', () => {
    const bbox = sceneBounds(scene)
    const [{ local }] = sceneMeshes(scene)
    const item = { x: 2000, y: 1000, z: 930, rotation: 0, snapshot: { width_mm: 600, height_mm: 1700, depth_mm: 300 } }
    const m = instanceMatrix(item, bbox, local)
    expect(point(m, [-0.3, -0.425, -0.3])).toEqual([1.7, 0.93, 0.85])
    expect(point(m, [0.3, 0.425, 0.3])).toEqual([2.3, 2.63, 1.15])
  })

  it('turns with the plan rotation so the front follows the plan front', () => {
    const bbox = sceneBounds(scene)
    const [{ local }] = sceneMeshes(scene)
    const m = instanceMatrix({ x: 0, y: 0, z: 0, rotation: 90, snapshot: { width_mm: 600, height_mm: 850, depth_mm: 600 } }, bbox, local)
    expect(point(m, [0, 0, 0.3])).toEqual([-0.3, 0.425, 0])
  })

  it('groups repeated models by file so they share one instanced draw', () => {
    const g = groupByFile([{ id: 1, snapshot: { file: 'a' } }, { id: 2, snapshot: { file: 'a' } }, { id: 3, snapshot: { file: 'b' } }])
    expect([...g.entries()].map(([k, v]) => [k, v.length])).toEqual([['a', 2], ['b', 1]])
  })

  it('has a placer per mount type so new mounts plug in', () => {
    expect(Object.keys(MOUNT_PLACERS)).toEqual(['floor', 'wall', 'surface', 'ceiling'])
  })
})
