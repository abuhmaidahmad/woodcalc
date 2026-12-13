import React, { useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, ContactShadows } from '@react-three/drei'
import { PhotoTexturedBox, LAMINATE_PROPS } from '../kitchen_planner/photoTextures'
import { grainRepeat } from './wardrobeMaterials'
import ShapedPanel3D from '../unitPanels/ShapedPanel3D'
import { closetShapes } from '../unitPanels/shaped3d'
import { closetPanelsFromRaw } from '../unitPanels/closetPanels'

export const S = 0.001

const FIXED_COLORS = {
  back: '#e4dccf',
  drawerBox: '#d9c8a9',
  rail: '#b9bdc1',
}

const tag = { position: 'absolute', top: 10, insetInlineStart: 10, background: 'rgba(255,255,255,0.85)', borderRadius: 6, padding: '4px 8px', fontSize: 11, color: '#5c5348', pointerEvents: 'none' }

export function Box({ w, h, d, position, finish, color, roughness = 0.75 }) {
  if (finish?.imageUrl) {
    const r = grainRepeat(w, h, d, finish.physW, finish.physH)
    return (
      <PhotoTexturedBox args={[w * S, h * S, d * S]} position={position} castShadow receiveShadow
        imageUrl={finish.imageUrl} color={finish.hex} matProps={LAMINATE_PROPS[finish.finish] || LAMINATE_PROPS.matt}
        envMapIntensity={0.8} repeatU={r.repeatU} repeatV={r.repeatV} rotate90={r.rotate90} />
    )
  }
  return (
    <mesh position={position} castShadow receiveShadow>
      <boxGeometry args={[w * S, h * S, d * S]} />
      <meshStandardMaterial color={finish?.hex || color} roughness={roughness} />
    </mesh>
  )
}

function finishTexture(finish) {
  return finish?.imageUrl ? { texture_image: finish.imageUrl, texture_physical_width_mm: finish.physW, texture_physical_height_mm: finish.physH } : null
}

function ShapedBox({ shape, g, position, finish, color, roughness = 0.75 }) {
  return (
    <ShapedPanel3D override={shape.override} orient={shape.orient} args={[g.w * S, g.h * S, g.d * S]} position={position}
      color={finish?.hex || color} matProps={{ roughness }} texEntry={finishTexture(finish)} />
  )
}

export function useUnitShapes(unit, rawParts, geometry) {
  return useMemo(() => (unit?.panelOverrides ? closetShapes(unit, closetPanelsFromRaw(rawParts || []), geometry) : null), [unit, rawParts, geometry])
}

const centre = (g) => [(g.x + g.w / 2) * S, (g.y + g.h / 2) * S, (g.z + g.d / 2) * S]

export function Panel({ g, color, finish, roughness = 0.75 }) {
  return <Box w={g.w} h={g.h} d={g.d} position={[(g.x + g.w / 2) * S, (g.y + g.h / 2) * S, (g.z + g.d / 2) * S]} finish={finish} color={color} roughness={roughness} />
}

function Rail({ g }) {
  const r = (g.h / 2) * S
  return (
    <mesh position={[(g.x + g.w / 2) * S, g.y * S, (g.z + g.d / 2) * S]} rotation={[0, 0, Math.PI / 2]} castShadow>
      <cylinderGeometry args={[r, r, g.w * S, 20]} />
      <meshStandardMaterial color={FIXED_COLORS.rail} metalness={0.8} roughness={0.25} />
    </mesh>
  )
}

function Handle({ x, y, z, len = 160 }) {
  return (
    <mesh position={[x * S, y * S, z * S]}>
      <boxGeometry args={[12 * S, len * S, 14 * S]} />
      <meshStandardMaterial color="#8d8f92" metalness={0.85} roughness={0.3} />
    </mesh>
  )
}

function HingedDoor({ g, finish, open, shape = null }) {
  const ref = useRef()
  const sign = g.hinge === 'left' ? -1 : 1
  useFrame(() => {
    if (!ref.current) return
    const want = open ? sign * Math.PI * 0.55 : 0
    ref.current.rotation.y += (want - ref.current.rotation.y) * 0.12
  })
  const pivotX = g.hinge === 'left' ? g.x : g.x + g.w
  const cx = g.hinge === 'left' ? g.w / 2 : -g.w / 2
  const handleX = g.hinge === 'left' ? g.w - 40 : -g.w + 40
  const handleY = g.loft ? g.y + 70 : g.y + Math.min(g.h * 0.5, 1050)
  return (
    <group ref={ref} position={[pivotX * S, 0, g.z * S]}>
      {shape ? <ShapedBox shape={shape} g={g} position={[cx * S, (g.y + g.h / 2) * S, (g.d / 2) * S]} finish={finish} roughness={0.45} />
        : <Box w={g.w} h={g.h} d={g.d} position={[cx * S, (g.y + g.h / 2) * S, (g.d / 2) * S]} finish={finish} roughness={0.45} />}
      <Handle x={handleX} y={handleY} z={g.d + 12} len={g.loft ? 96 : 192} />
    </group>
  )
}

const ALU = '#b9bdc1'

function FramedDoor({ g, finish }) {
  const f = g.frame
  const bars = [
    { x: g.x, y: g.y, w: f, h: g.h },
    { x: g.x + g.w - f, y: g.y, w: f, h: g.h },
    { x: g.x + f, y: g.y, w: g.w - 2 * f, h: f },
    { x: g.x + f, y: g.y + g.h - f, w: g.w - 2 * f, h: f },
    ...(g.transoms || []).map((ty) => ({ x: g.x + f, y: g.y + ty, w: g.w - 2 * f, h: g.rail })),
  ]
  const inset = Math.max(4, g.d / 3)
  return (
    <>
      {bars.map((b, i) => (
        <mesh key={`b${i}`} position={[(b.x + b.w / 2) * S, (b.y + b.h / 2) * S, (g.z + g.d / 2) * S]} castShadow>
          <boxGeometry args={[b.w * S, b.h * S, g.d * S]} />
          <meshStandardMaterial color={ALU} metalness={0.6} roughness={0.35} />
        </mesh>
      ))}
      {(g.panels || []).map((p, i) => {
        const pg = { x: g.x + f, y: g.y + p.y, z: g.z + (g.d - inset) / 2, w: g.w - 2 * f, h: p.h, d: inset }
        return p.kind === 'mirror' ? <Mirror key={`p${i}`} g={pg} /> : <Panel key={`p${i}`} g={pg} finish={finish} roughness={0.45} />
      })}
    </>
  )
}

function SlidingDoor({ g, finish, open }) {
  const ref = useRef()
  useFrame(() => {
    if (!ref.current) return
    const want = open ? g.openDx * S : 0
    ref.current.position.x += (want - ref.current.position.x) * 0.12
  })
  return (
    <group ref={ref}>
      {g.style ? <FramedDoor g={g} finish={finish} /> : <Panel g={g} finish={finish} roughness={0.4} />}
    </group>
  )
}

const FRONT_KINDS = new Set(['plinth', 'filler', 'deskTop', 'deskEnd'])

export function Mirror({ g }) {
  return (
    <mesh position={[(g.x + g.w / 2) * S, (g.y + g.h / 2) * S, (g.z + g.d / 2) * S]}>
      <boxGeometry args={[g.w * S, g.h * S, g.d * S]} />
      <meshStandardMaterial color="#d6e0e6" metalness={0.25} roughness={0.12} />
    </mesh>
  )
}

export function RunGeometry({ geometry, look, doorMode, shapes = null }) {
  const open = doorMode === 'open'
  const showDoors = doorMode !== 'hidden'
  const items = useMemo(() => geometry.map((g, i) => ({ ...g, key: `${g.kind}-${i}`, index: i })), [geometry])
  return (
    <>
      {items.map((g) => {
        const shape = shapes?.get(g.index) || null
        if (g.kind === 'rail') return <Rail key={g.key} g={g} />
        if (g.kind === 'door') return showDoors ? <HingedDoor key={g.key} g={g} finish={look.front} open={open} shape={shape} /> : null
        if (shape && g.kind === 'drawerFront') {
          return (
            <group key={g.key}>
              <ShapedBox shape={shape} g={g} position={centre(g)} finish={look.front} roughness={0.45} />
              <Handle x={g.x + g.w / 2} y={g.y + g.h - 40} z={g.z + g.d + 8} len={12} />
            </group>
          )
        }
        if (shape) return <ShapedBox key={g.key} shape={shape} g={g} position={centre(g)} finish={look.carcass} />
        if (g.kind === 'slidingDoor') return showDoors ? <SlidingDoor key={g.key} g={g} finish={look.front} open={open} /> : null
        if (g.kind === 'fixedFront') return showDoors ? <Panel key={g.key} g={g} finish={look.front} roughness={0.45} /> : null
        if (g.kind === 'drawerFront') {
          return (
            <group key={g.key}>
              <Panel g={g} finish={look.front} roughness={0.45} />
              <Handle x={g.x + g.w / 2} y={g.y + g.h - 40} z={g.z + g.d + 8} len={12} />
            </group>
          )
        }
        if (g.kind === 'mirror') return <Mirror key={g.key} g={g} />
        if (FIXED_COLORS[g.kind]) return <Panel key={g.key} g={g} color={FIXED_COLORS[g.kind]} />
        return <Panel key={g.key} g={g} finish={FRONT_KINDS.has(g.kind) ? look.front : look.carcass} />
      })}
    </>
  )
}

function Scene({ result, design, look, doorMode }) {
  const cw = result.summary.carcassW || 0
  const D = Number(design.depth) || 600
  const shapes = useUnitShapes(design, result.rawParts, result.geometry)
  return (
    <group position={[(-cw / 2) * S, 0, (-D / 2) * S]}>
      <RunGeometry geometry={result.geometry} look={look} doorMode={doorMode} shapes={shapes} />
    </group>
  )
}

export default function Wardrobe3D({ result, design, look, doorMode, height = 520, label, distance = 1 }) {
  const W = Math.max(600, Number(design.width) || 2400)
  const H = Math.max(600, Number(design.height) || 2600)
  const span = Math.max(W, H) * S
  return (
    <div style={{ position: 'relative', height, borderRadius: 12, overflow: 'hidden', background: 'linear-gradient(#f4f1ec, #e7e1d8)' }}>
      {label && <div style={tag}>{label}</div>}
      <Canvas shadows dpr={[1, 2]} camera={{ position: [span * 0.45 * distance, H * S * 0.62, span * 1.55 * distance], fov: 40 }}>
        <hemisphereLight args={['#ffffff', '#b9a98f', 0.85]} />
        <directionalLight position={[2.5, 4, 3.5]} intensity={1.15} castShadow shadow-mapSize={[2048, 2048]} />
        <directionalLight position={[-3, 2, 2]} intensity={0.35} />
        <Scene result={result} design={design} look={look} doorMode={doorMode} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[span * 4, span * 4]} />
          <meshStandardMaterial color="#e9e4dc" roughness={1} />
        </mesh>
        <ContactShadows position={[0, 0.001, 0]} opacity={0.35} scale={span * 3} blur={2.2} far={2} />
        <OrbitControls target={[0, H * S * 0.45, 0]} enableDamping maxPolarAngle={Math.PI * 0.49} minDistance={0.8} maxDistance={span * 4 * distance} />
      </Canvas>
    </div>
  )
}
