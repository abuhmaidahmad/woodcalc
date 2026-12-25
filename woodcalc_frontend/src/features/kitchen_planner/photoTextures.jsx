import React, { Suspense, createContext, useContext, useEffect, useMemo } from 'react'
import { useLoader, useThree } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
export { useMaterialTextureMap } from './materialTextureMap'

export const LAMINATE_PROPS = {
  gloss:  { roughness: 0.02, metalness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.02 },
  matt:   { roughness: 0.85, metalness: 0.0,  clearcoat: 0.0, clearcoatRoughness: 0.0  },
  wood:   { roughness: 0.70, metalness: 0.0,  clearcoat: 0.15, clearcoatRoughness: 0.25 },
  metal:  { roughness: 0.20, metalness: 0.8,  clearcoat: 0.3,  clearcoatRoughness: 0.1  },
}

export function configureTextureQuality(texture, gl) {
  texture.anisotropy = gl.capabilities.getMaxAnisotropy()
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

const MAX_TEXTURE_PX = 1024
export const TextureLimitContext = createContext(MAX_TEXTURE_PX)

const sharedPool = new Map()

function poolGet(key, create) {
  let entry = sharedPool.get(key)
  if (!entry) {
    entry = { value: create(), refs: 0 }
    sharedPool.set(key, entry)
  }
  return entry.value
}

function poolRetain(key) {
  const entry = sharedPool.get(key)
  if (entry) entry.refs++
}

function poolRelease(key) {
  const entry = sharedPool.get(key)
  if (!entry) return
  entry.refs--
  if (entry.refs > 0) return
  setTimeout(() => {
    if (entry.refs > 0 || sharedPool.get(key) !== entry) return
    sharedPool.delete(key)
    const v = entry.value
    if (v.isMaterial) {
      v.dispose()
    } else if (v.isTexture) {
      v.dispose()
    }
  }, 0)
}

export function definedProps(obj) {
  const out = {}
  for (const k in obj) if (obj[k] !== undefined) out[k] = obj[k]
  return out
}

export function useShared(key, create, deps = []) {
  const value = useMemo(() => poolGet(key, create), [key, ...deps])
  useEffect(() => {
    poolRetain(key)
    return () => poolRelease(key)
  }, [key])
  return value
}

export function sharedTexture(base, gl, key, { repeatU = 1, repeatV = 1, offsetV = 0, rotate90 = false, maxPx = MAX_TEXTURE_PX } = {}) {
  return poolGet(key, () => {
    const c = capTextureSize(base, maxPx).clone()
    c.wrapS = THREE.RepeatWrapping
    c.wrapT = THREE.RepeatWrapping
    c.repeat.set(repeatU, repeatV)
    c.offset.set(0, offsetV)
    if (rotate90) {
      c.center.set(0.5, 0.5)
      c.rotation = Math.PI / 2
    }
    configureTextureQuality(c, gl)
    return c
  })
}

export function useSharedTexture(base, gl, key, opts) {
  const tex = useMemo(() => sharedTexture(base, gl, key, opts), [base, gl, key])
  useEffect(() => {
    poolRetain(key)
    return () => poolRelease(key)
  }, [key])
  return tex
}

const cappedTextures = new WeakMap()

export function capTextureSize(texture, maxPx = MAX_TEXTURE_PX) {
  const img = texture.image
  if (!img) return texture
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  if (!w || !h || Math.max(w, h) <= maxPx) return texture
  let sizes = cappedTextures.get(texture)
  if (!sizes) cappedTextures.set(texture, (sizes = new Map()))
  let capped = sizes.get(maxPx)
  if (!capped) {
    const scale = maxPx / Math.max(w, h)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    capped = new THREE.CanvasTexture(canvas)
    sizes.set(maxPx, capped)
  }
  return capped
}

export function PhotoPanelMaterial({ imageUrl, matProps, envMapIntensity = 1.0, repeatU = 1, repeatV = 1, offsetV = 0, rotate90 = false }) {
  const { gl } = useThree()
  const texture = useLoader(THREE.TextureLoader, imageUrl)
  const maxPx = useContext(TextureLimitContext)
  const texKey = `tex|${maxPx}|${imageUrl}|${repeatU}|${repeatV}|${offsetV}|${rotate90}`
  const map = useSharedTexture(texture, gl, texKey, { repeatU, repeatV, offsetV, rotate90, maxPx })
  const { roughness, metalness, clearcoat, clearcoatRoughness } = matProps
  const material = useShared(`mat|${texKey}|${roughness}|${metalness}|${clearcoat}|${clearcoatRoughness}|${envMapIntensity}`,
    () => new THREE.MeshPhysicalMaterial(definedProps({ map, roughness, metalness, clearcoat, clearcoatRoughness, envMapIntensity })), [map])
  return <primitive object={material} attach="material" dispose={null} />
}

export class TextureErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: false } }
  static getDerivedStateFromError() { return { error: true } }
  render() {
    if (this.state.error) {
      const { args, position, castShadow, receiveShadow, color, matProps } = this.props
      return (
        <mesh position={position} castShadow={castShadow} receiveShadow={receiveShadow}>
          <boxGeometry args={args} />
          <meshPhysicalMaterial color={color} roughness={matProps.roughness} metalness={matProps.metalness} />
        </mesh>
      )
    }
    return this.props.children
  }
}

export function PhotoTexturedBox({ args, position, castShadow, receiveShadow, imageUrl, color, matProps, envMapIntensity, repeatU, repeatV, offsetV = 0, radius = 0, rotate90 = false }) {
  const flatMesh = (
    <mesh position={position} castShadow={castShadow} receiveShadow={receiveShadow}>
      <boxGeometry args={args} />
      <meshStandardMaterial color={color} roughness={0.7} />
    </mesh>
  )
  const photoMat = (
    <PhotoPanelMaterial imageUrl={imageUrl} color={color} matProps={matProps} envMapIntensity={envMapIntensity} repeatU={repeatU} repeatV={repeatV} offsetV={offsetV} rotate90={rotate90} />
  )
  const inner = radius > 0 ? (
    <RoundedBox args={args} radius={radius} smoothness={1} position={position} castShadow={castShadow} receiveShadow={receiveShadow}>
      {photoMat}
    </RoundedBox>
  ) : (
    <mesh position={position} castShadow={castShadow} receiveShadow={receiveShadow}>
      <boxGeometry args={args} />
      {photoMat}
    </mesh>
  )
  return (
    <TextureErrorBoundary args={args} position={position} castShadow={castShadow} receiveShadow={receiveShadow} color={color} matProps={matProps}>
      <Suspense fallback={flatMesh}>
        {inner}
      </Suspense>
    </TextureErrorBoundary>
  )
}
