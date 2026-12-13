import * as THREE from 'three'
import { fitTransform, itemSize } from './placement'

export const INSTANCE_FROM = 2

export function itemMatrix(item) {
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -((Number(item.rotation) || 0) * Math.PI) / 180)
  m.compose(new THREE.Vector3((Number(item.x) || 0) / 1000, (Number(item.z) || 0) / 1000, (Number(item.y) || 0) / 1000), q, new THREE.Vector3(1, 1, 1))
  return m
}

export function fitMatrix(bbox, item) {
  const { scale, position } = fitTransform(bbox, itemSize(item))
  return new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion(), new THREE.Vector3(...scale))
}

export function sceneBounds(scene) {
  scene.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(scene)
  if (box.isEmpty()) return { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] }
  return { min: box.min.toArray(), max: box.max.toArray() }
}

export function sceneMeshes(scene) {
  scene.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(scene.matrixWorld).invert()
  const out = []
  scene.traverse((o) => {
    if (o.isMesh && !o.isSkinnedMesh) out.push({ mesh: o, local: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) })
  })
  return out
}

export function instanceMatrix(item, bbox, local) {
  return new THREE.Matrix4().multiplyMatrices(itemMatrix(item), fitMatrix(bbox, item)).multiply(local)
}

export function groupByFile(items) {
  const groups = new Map()
  for (const it of items) {
    const url = it.snapshot?.file
    if (!url) continue
    if (!groups.has(url)) groups.set(url, [])
    groups.get(url).push(it)
  }
  return groups
}
