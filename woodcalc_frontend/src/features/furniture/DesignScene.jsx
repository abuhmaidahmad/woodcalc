import React, { useEffect, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Bounds, ContactShadows, OrbitControls, TransformControls, useBounds } from '@react-three/drei'
import DesignPart3D from './DesignPart3D'
import { partFinish } from './partLook'
import { partTransform } from './outlineShape'
import { ROTATION_SNAP_DEG, placementFromObject } from './placement'

function FitOnChange({ trigger }) {
  const bounds = useBounds()
  const width = useThree((s) => s.size.width)
  const height = useThree((s) => s.size.height)
  useEffect(() => {
    bounds.refresh().clip().fit()
  }, [bounds, trigger, width, height])
  return null
}

function applyPlacement(object, part) {
  const t = partTransform(part)
  object.position.set(...t.position)
  object.rotation.set(...t.rotation)
  object.updateMatrixWorld()
}

export default function DesignScene({
  parts = [], textureMap = {}, selectedId = null, onSelect, style,
  gizmo = null, snapRotation = true, onTransformEnd, fitKey = 0, quality = 'low',
}) {
  const [target, setTarget] = useState(null)
  const guardRef = useRef(0)
  const selected = parts.find((p) => p.id === selectedId) || null
  const showGizmo = !!(gizmo && selected && target && onTransformEnd)

  const handleMouseUp = () => {
    guardRef.current = Date.now()
    if (!target || !selected) return
    const placed = onTransformEnd(selected.id, placementFromObject(target), gizmo)
    applyPlacement(target, { ...selected, ...(placed || {}) })
  }

  const handleMissed = onSelect ? () => {
    if (Date.now() - guardRef.current < 300) return
    onSelect(null)
  } : undefined

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', minHeight: 320, touchAction: 'none', ...style }}>
      <Canvas shadows camera={{ position: [1.6, 1.2, 2.4], fov: 40, near: 0.01, far: 100 }} onPointerMissed={handleMissed}>
        <color attach="background" args={['#f4f1ec']} />
        <ambientLight intensity={0.55} />
        <directionalLight position={[3, 5, 4]} intensity={1.1} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02} />
        <directionalLight position={[-4, 3, -2]} intensity={0.35} />
        <Bounds fit clip margin={1.3}>
          <FitOnChange trigger={`${parts.length}:${fitKey}`} />
          {parts.map((part) => (
            <DesignPart3D key={part.id} part={part} finish={partFinish(part, textureMap)}
              selected={part.id === selectedId} onSelect={onSelect} quality={quality}
              objectRef={part.id === selectedId ? setTarget : undefined} />
          ))}
        </Bounds>
        {showGizmo && (
          <TransformControls object={target} mode={gizmo} size={1.25} space="world"
            rotationSnap={snapRotation ? (ROTATION_SNAP_DEG * Math.PI) / 180 : null}
            onMouseDown={() => { guardRef.current = Date.now() }}
            onMouseUp={handleMouseUp} />
        )}
        <ContactShadows position={[0, -0.001, 0]} opacity={0.35} scale={10} blur={2.4} far={4} />
        <OrbitControls makeDefault enableDamping />
      </Canvas>
    </div>
  )
}
