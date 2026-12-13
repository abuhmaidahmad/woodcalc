import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

let loader = null
const cache = new Map()

export function gltfLoader() {
  if (!loader) {
    loader = new GLTFLoader()
    const draco = new DRACOLoader()
    draco.setDecoderPath('/draco/')
    loader.setDRACOLoader(draco)
    loader.setMeshoptDecoder(MeshoptDecoder)
  }
  return loader
}

export function loadModel(url) {
  if (!cache.has(url)) {
    const p = gltfLoader().loadAsync(url).catch((e) => { cache.delete(url); throw e })
    cache.set(url, p)
  }
  return cache.get(url)
}

export function parseModel(buffer) {
  return gltfLoader().parseAsync(buffer, '')
}

export function cachedModelCount() {
  return cache.size
}
