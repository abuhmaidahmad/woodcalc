import React, { Suspense, useMemo } from 'react'
import { Edges } from '@react-three/drei'
import { LAMINATE_PROPS, PhotoPanelMaterial } from '../kitchen_planner/photoTextures'
import { partTransform } from './outlineShape'
import { DEFAULT_PART_COLOR, usePartGeometry } from './partLook'

const SELECTED_EDGE = '#c0612b'
const GROOVE_COLOR = '#4a3520'

class MaterialBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false } }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

export default function DesignPart3D({ part, finish, selected = false, onSelect, objectRef, quality = 'low', grooveColor = null }) {
  const { geometry, overlay } = usePartGeometry(part, finish, quality)
  const { position, rotation, mirror } = part
  const transform = useMemo(() => partTransform({ position, rotation, mirror }), [position, rotation, mirror])
  if (!geometry) return null
  const color = finish?.hex || DEFAULT_PART_COLOR
  const plain = <meshStandardMaterial color={color} roughness={0.7} />
  const handleClick = onSelect ? (e) => { e.stopPropagation(); onSelect(part.id) } : undefined
  return (
    <mesh ref={objectRef} geometry={geometry} position={transform.position} rotation={transform.rotation} scale={transform.scale}
      castShadow receiveShadow onClick={handleClick}>
      {finish?.imageUrl ? (
        <MaterialBoundary fallback={plain}>
          <Suspense fallback={plain}>
            <PhotoPanelMaterial imageUrl={finish.imageUrl} matProps={LAMINATE_PROPS[finish.finish] || LAMINATE_PROPS.matt} envMapIntensity={0.8} />
          </Suspense>
        </MaterialBoundary>
      ) : plain}
      {selected && <Edges color={SELECTED_EDGE} threshold={20} />}
      {overlay && (
        <mesh geometry={overlay} raycast={() => null}>
          <meshBasicMaterial color={grooveColor || GROOVE_COLOR} transparent opacity={grooveColor ? 0.9 : 0.55} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
        </mesh>
      )}
    </mesh>
  )
}
