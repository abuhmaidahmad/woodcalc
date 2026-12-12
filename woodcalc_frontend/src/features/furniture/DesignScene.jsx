import React from 'react'
import { Canvas } from '@react-three/fiber'
import { Bounds, ContactShadows, OrbitControls } from '@react-three/drei'
import DesignPart3D from './DesignPart3D'
import { partFinish } from './partLook'

export default function DesignScene({ parts = [], textureMap = {}, selectedId = null, onSelect, style }) {
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', minHeight: 320, ...style }}>
      <Canvas shadows camera={{ position: [1.6, 1.2, 2.4], fov: 40, near: 0.01, far: 100 }}
        onPointerMissed={onSelect ? () => onSelect(null) : undefined}>
        <color attach="background" args={['#f4f1ec']} />
        <ambientLight intensity={0.55} />
        <directionalLight position={[3, 5, 4]} intensity={1.1} castShadow shadow-mapSize={[2048, 2048]} />
        <directionalLight position={[-4, 3, -2]} intensity={0.35} />
        <Bounds fit clip observe margin={1.3}>
          {parts.map((part) => (
            <DesignPart3D key={part.id} part={part} finish={partFinish(part, textureMap)}
              selected={part.id === selectedId} onSelect={onSelect} />
          ))}
        </Bounds>
        <ContactShadows position={[0, -0.001, 0]} opacity={0.35} scale={10} blur={2.4} far={4} />
        <OrbitControls makeDefault enableDamping />
      </Canvas>
    </div>
  )
}
