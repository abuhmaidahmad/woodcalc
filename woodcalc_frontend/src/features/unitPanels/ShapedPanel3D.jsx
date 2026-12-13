import React, { Suspense, useMemo } from 'react'
import * as THREE from 'three'
import { PhotoPanelMaterial } from '../kitchen_planner/photoTextures'
import { usePartGeometry } from '../furniture/partLook'
import { shapedMatrix } from './shaped3d'

const GROOVE_COLOR = '#4a3520'

class MaterialBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false } }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

export default function ShapedPanel3D({ override, orient, args, position, color = '#d8cbb8', matProps = {}, texEntry = null, envMapIntensity = 0.8 }) {
  const physW = texEntry?.texture_physical_width_mm || 600
  const physH = texEntry?.texture_physical_height_mm || 600
  const part = useMemo(() => ({ outline: override.outline, thickness: override.thickness, features: override.features, grain_direction: 'height' }), [override])
  const { geometry, overlay } = usePartGeometry(part, { physW, physH })
  const matrix = useMemo(() => new THREE.Matrix4().fromArray(shapedMatrix(orient, override.size, override.thickness, args, position)), [orient, override, args, position])
  if (!geometry) return null
  const plain = <meshPhysicalMaterial color={color} roughness={matProps.roughness ?? 0.6} metalness={matProps.metalness ?? 0} envMapIntensity={envMapIntensity} />
  return (
    <group matrix={matrix} matrixAutoUpdate={false} data-shaped-panel="1">
      <mesh geometry={geometry} castShadow receiveShadow>
        {texEntry?.texture_image ? (
          <MaterialBoundary fallback={plain}>
            <Suspense fallback={plain}>
              <PhotoPanelMaterial imageUrl={texEntry.texture_image} color={color} matProps={matProps} envMapIntensity={envMapIntensity} />
            </Suspense>
          </MaterialBoundary>
        ) : plain}
      </mesh>
      {overlay && (
        <mesh geometry={overlay} raycast={() => null}>
          <meshBasicMaterial color={GROOVE_COLOR} transparent opacity={0.6} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
        </mesh>
      )}
    </group>
  )
}
