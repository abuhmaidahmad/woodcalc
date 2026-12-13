import * as THREE from 'three'
import { parseModel } from './modelLoader'

export const THUMB_SIZE = 256

export async function renderThumbnail(buffer, size = THUMB_SIZE) {
  let renderer = null
  try {
    const gltf = await parseModel(buffer)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
    renderer.setSize(size, size, false)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb8a58a, 1.6))
    const key = new THREE.DirectionalLight(0xffffff, 1.8)
    key.position.set(2, 3, 4)
    scene.add(key)
    scene.add(gltf.scene)
    const box = new THREE.Box3().setFromObject(gltf.scene)
    const center = box.getCenter(new THREE.Vector3())
    const radius = box.getSize(new THREE.Vector3()).length() / 2 || 1
    const camera = new THREE.PerspectiveCamera(30, 1, radius / 100, radius * 100)
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(15)) * 1.05
    camera.position.copy(center).add(new THREE.Vector3(0.9, 0.6, 1.4).normalize().multiplyScalar(dist))
    camera.lookAt(center)
    renderer.render(scene, camera)
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  } catch {
    return null
  } finally {
    renderer?.dispose()
  }
}
