import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { BLIND_PANEL_WIDTH, BLIND_FILLER_WIDTH, detectCornerJoins, isShelfEligible, getDefaultDoorCount, resolveZonePreset, golaNeedsChannelAbove, golaFrontReductionMm, DOUBLE_OVEN_BOTTOM, shelfCountFor, shelfThicknessFor, OPEN_BOX_BACK_GAP, hasBoxBoardBack, hasGlassShelves, isGolaBaseFiller, APPLIANCE_NICHE, nicheDoorHeights, nicheShelfSplit, isHoodCabinet, hoodCabinetSpec, hasHob, isOvenMicroTower, ovenMicroTowerSpec, ovenTowerShelves } from './formulaEngine'
import { OrbitControls, ContactShadows, Environment, RoundedBox, AdaptiveDpr, AdaptiveEvents } from '@react-three/drei'
import { EffectComposer, N8AO, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'

RectAreaLightUniformsLib.init()
import React, { useMemo, Suspense, useState, useEffect, useCallback, useContext, useRef, createContext } from 'react'
import { COUNTERTOP_MATERIALS } from './CabinetCatalog'
import { CT_OVERHANG_DEFAULTS, countertopOverhang, hasCountertop } from './countertopOverhang'
import { blindPanelWidth } from './blindCorner'
import { isLShape, lShapeLeg, lShapeSide, lShapeDoorWidths, L_DOOR_GAP } from './lShape'
import { sinkRenderProps } from './sinkOptions'
import { MATERIAL_DB, lamToCt } from './materialData'
import { useTranslation } from '../../i18n/LanguageContext'
import { Wall3D, WindowElement, DoorElement, OtherElement } from './roomShell3D'
import { LAMINATE_PROPS, useMaterialTextureMap, configureTextureQuality, PhotoPanelMaterial, PhotoTexturedBox, TextureLimitContext, useShared, useSharedTexture, definedProps } from './photoTextures'

export { useMaterialTextureMap }

// Phones and tablets (touch-first, or few CPU cores) can't afford the full
// pipeline below: 4 point-light cube shadow maps (~24 extra shadow passes),
// SSAO with a normal pass and 4x MSAA at 2x DPR is enough to exhaust GPU
// memory on iOS Safari, which then kills the WebGL context and leaves the
// customer share link blank. They get a lighter render instead -- same
// geometry, materials and key-light shadow, minus the most expensive extras.
const LOW_POWER = typeof window !== 'undefined' && (
  !!window.matchMedia?.('(pointer: coarse)').matches ||
  (navigator.hardwareConcurrency || 8) <= 4
)

const QUALITY_KEY = 'kp3d.quality'
const QUALITIES = ['low', 'standard', 'realistic']
const WEAK_GPU = /swiftshader|llvmpipe|softpipe|mali-[234]\d{2}|mali-t[4-7]|adreno \(tm\) [2-5]\d{2}|powervr sgx|intel\(r\) hd graphics( [2-5]\d{3})?$|gma \d/i

function storedQuality() {
  try {
    const v = localStorage.getItem(QUALITY_KEY)
    return QUALITIES.includes(v) ? v : null
  } catch {
    return null
  }
}

function defaultQuality() {
  if (LOW_POWER || (typeof navigator !== 'undefined' && navigator.deviceMemory && navigator.deviceMemory <= 4)) return 'low'
  return 'standard'
}

function weakGpu(gl) {
  try {
    const ctx = gl.getContext()
    const ext = ctx.getExtension('WEBGL_debug_renderer_info')
    const name = ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER)
    return WEAK_GPU.test(String(name || ''))
  } catch {
    return false
  }
}

const QUALITY_SETTINGS = {
  low:       { ao: false, msaa: 0, dpr: [1, 1],    shadows: false, halfRes: true,  aoSamples: 16, denoiseSamples: 4, texturePx: 1024 },
  standard:  { ao: true,  msaa: LOW_POWER ? 0 : 4, dpr: LOW_POWER ? [1, 1.25] : [1, 1.5], shadows: true, halfRes: true, aoSamples: 16, denoiseSamples: 4, texturePx: LOW_POWER ? 1024 : 2048 },
  realistic: { ao: true,  msaa: 4, dpr: [1, 2],    shadows: true,  halfRes: false, aoSamples: 32, denoiseSamples: 8, texturePx: LOW_POWER ? 1024 : 3072 },
}
import { chooseViewDirection } from './viewDirection'
import { computeWallBodies } from './wallGeometry'
import { computeStairSteps } from './stairGeometry'
import { liftEntry, liftSubtype, liftIsBiFold, liftSplit, STAY_LIFT_OPEN_DEG, BI_FOLD_OPEN_DEG, BI_FOLD_LOWER_BACK_DEG, cornerFittingEntry, cornerFittingKind, accessoryHand, pullOutEntry, pullOutTiers, pullOutMount, isBottlePullOut, wasteBinEntry, sinkMatEntry, cutleryTrayEntry } from './accessories'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { legHeightFor, cabinetBaseHeight } from './heights'
import { buildStaticBatch, staticBatchValid, clearStaticBatch } from './staticBatch'
import ShapedPanel3D from '../unitPanels/ShapedPanel3D'
import { isFloating } from './floating'
import { useShownKeys, FRONT_CLOSE_MS } from './useShownKeys'
import { usePhotoEdgeColor } from './photoEdgeColor'
import PlacedModels3D from '../library/PlacedModels3D'
import { ShapedPanelsContext, kitchenOrient, kitchenShapes } from '../unitPanels/shaped3d'

const ALL_CT_MATS = [
  ...COUNTERTOP_MATERIALS,
  ...Object.entries(MATERIAL_DB).flatMap(([, b]) => b.materials.map(m => lamToCt(m, b.label))),
]

const SCALE = 0.16
const DEFAULT_ROOM_H = 2.8
const px2m = px => px / SCALE / 1000

const FLOOR_TILES = {
  white_large:  { color: '#F0EEE9', roughness: 0.15, metalness: 0.02 },
  marble:       { color: '#E8E0D8', roughness: 0.08, metalness: 0.04 },
  dark_slate:   { color: '#3A3A3A', roughness: 0.3,  metalness: 0.05 },
  wood_parquet: { color: '#C8A96E', roughness: 0.75, metalness: 0.0  },
  terracotta:   { color: '#C4703A', roughness: 0.85, metalness: 0.0  },
  concrete:     { color: '#9E9E9E', roughness: 0.9,  metalness: 0.0  },
}


function getMaterialProps(materialName) {
  if (!materialName) return LAMINATE_PROPS.matt
  const n = materialName.toLowerCase()
  if (n === 'gloss') return LAMINATE_PROPS.gloss
  if (n === 'wood') return LAMINATE_PROPS.wood
  if (n === 'metal') return LAMINATE_PROPS.metal
  return LAMINATE_PROPS.matt
}

function isWoodMaterial(materialName) {
  if (!materialName) return false
  return materialName.toLowerCase() === 'wood'
}

const METAL_BOX_COLORS = {
  black:     '#222426',
  white:     '#f1f1ef',
  lightgrey: '#b8bbbf',
  darkgrey:  '#55595e',
}

const GOLA_COLORS = {
  black:     '#1a1a1a',
  silver:    '#c0c0c0',
  champagne: '#c8a96e',
}

const WOOD_B64 = 'data:image/svg+xml;base64,' + btoa(`
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="512">
  <rect width="256" height="512" fill="#f0e8d8"/>
  <line x1="8"  y1="0" x2="14"  y2="512" stroke="#1a0a00" stroke-width="4"   opacity="0.72"/>
  <line x1="24" y1="0" x2="19"  y2="512" stroke="#0d0500" stroke-width="1.5" opacity="0.55"/>
  <line x1="42" y1="0" x2="50"  y2="512" stroke="#1a0a00" stroke-width="2.5" opacity="0.65"/>
  <line x1="58" y1="0" x2="54"  y2="512" stroke="#0d0500" stroke-width="1"   opacity="0.45"/>
  <line x1="72" y1="0" x2="80"  y2="512" stroke="#1a0a00" stroke-width="3.5" opacity="0.70"/>
  <line x1="90" y1="0" x2="84"  y2="512" stroke="#0d0500" stroke-width="1"   opacity="0.40"/>
  <line x1="108" y1="0" x2="116" y2="512" stroke="#1a0a00" stroke-width="2"  opacity="0.60"/>
  <line x1="124" y1="0" x2="118" y2="512" stroke="#0d0500" stroke-width="1.5" opacity="0.50"/>
  <line x1="140" y1="0" x2="148" y2="512" stroke="#1a0a00" stroke-width="4.5" opacity="0.75"/>
  <line x1="160" y1="0" x2="154" y2="512" stroke="#0d0500" stroke-width="1"  opacity="0.42"/>
  <line x1="176" y1="0" x2="184" y2="512" stroke="#1a0a00" stroke-width="2"  opacity="0.62"/>
  <line x1="194" y1="0" x2="188" y2="512" stroke="#0d0500" stroke-width="1.5" opacity="0.48"/>
  <line x1="210" y1="0" x2="218" y2="512" stroke="#1a0a00" stroke-width="3"  opacity="0.68"/>
  <line x1="228" y1="0" x2="222" y2="512" stroke="#0d0500" stroke-width="1"  opacity="0.40"/>
  <line x1="244" y1="0" x2="250" y2="512" stroke="#1a0a00" stroke-width="2.5" opacity="0.60"/>
  <path d="M30 180 Q60 160 90 185 Q130 215 160 188 Q195 165 230 190" stroke="#0d0500" stroke-width="2" fill="none" opacity="0.35"/>
  <path d="M10 340 Q50 318 80 345 Q120 372 155 342 Q185 318 245 350" stroke="#0d0500" stroke-width="1.5" fill="none" opacity="0.28"/>
</svg>`)


function WoodPanelMaterial({ color, matProps, envMapIntensity = 1.0 }) {
  const { gl } = useThree()
  const texture = useLoader(THREE.TextureLoader, WOOD_B64)
  const t = useMemo(() => {
    if (!texture.userData.woodReady) {
      texture.wrapS = THREE.RepeatWrapping
      texture.wrapT = THREE.RepeatWrapping
      texture.repeat.set(1.5, 2)
      configureTextureQuality(texture, gl)
      texture.userData.woodReady = true
    }
    return texture
  }, [texture, gl])
  const { roughness, metalness, clearcoat, clearcoatRoughness } = matProps
  const material = useShared(`wood|${color}|${roughness}|${metalness}|${clearcoat}|${clearcoatRoughness}|${envMapIntensity}`,
    () => new THREE.MeshPhysicalMaterial(definedProps({ map: t, color, roughness, metalness, clearcoat, clearcoatRoughness, envMapIntensity })), [t])
  return <primitive object={material} attach="material" dispose={null} />
}

function WoodBox({ args, position, castShadow, receiveShadow, color, matProps, envMapIntensity }) {
  return (
    <Suspense fallback={
      <mesh position={position} castShadow={castShadow} receiveShadow={receiveShadow}>
        <boxGeometry args={args} />
        <meshStandardMaterial color={color} roughness={0.7} />
      </mesh>
    }>
      <mesh position={position} castShadow={castShadow} receiveShadow={receiveShadow}>
        <boxGeometry args={args} />
        <WoodPanelMaterial color={color} matProps={matProps} envMapIntensity={envMapIntensity} />
      </mesh>
    </Suspense>
  )
}

function StandardBox({ args, position, castShadow, receiveShadow, color, matProps, envMapIntensity = 1.0, radius = 0 }) {
  const mat = (
    <meshPhysicalMaterial
      color={color}
      roughness={matProps.roughness}
      metalness={matProps.metalness}
      clearcoat={matProps.clearcoat}
      clearcoatRoughness={matProps.clearcoatRoughness}
      envMapIntensity={matProps.clearcoat > 0.5 ? 2.5 : envMapIntensity}
      reflectivity={matProps.clearcoat > 0.5 ? 1.0 : 0.3}
    />
  )
  if (radius > 0) {
    return (
      <RoundedBox args={args} radius={radius} smoothness={2} position={position} castShadow={castShadow} receiveShadow={receiveShadow}>
        {mat}
      </RoundedBox>
    )
  }
  return (
    <mesh position={position} castShadow={castShadow} receiveShadow={receiveShadow}>
      <boxGeometry args={args} />
      {mat}
    </mesh>
  )
}

function SidePanelSlab({ W, H, D, cab, frontColor, frontMaterial, textureMap, lift }) {
  const matProps = getMaterialProps(frontMaterial)
  const texEntry = cab.frontMaterialCode ? textureMap[cab.frontMaterialCode] : null
  const shapes = useContext(ShapedPanelsContext)
  // A Filler's visible broad face is its front (W x H, same orientation as a door front,
  // which renders with no rotation and a width-based repeat) -- unlike Side Panel/Panel,
  // whose W is just an 18mm thickness and whose visible broad face is actually the D x H
  // side face (hence that case's rotate90 + depth-based repeat, below).
  const isFiller = cab.subtype === 'Filler'
  // A Top Panel lies flat, so like a Filler its grain runs along W (no rotate90)
  // rather than along an 18mm-thick Side Panel's depth.
  const grainAlongW = isFiller || cab.subtype === 'Top Panel'
  // A base-height filler sits directly under the countertop just like a door front, so
  // on Gola kitchens its top stops at the same line as the neighbouring doors'
  // (GOLA_FRONT_DROP plus DoorPanel's 2mm gap), leaving the same gap under the
  // countertop for the milled L-channel (GolaProfile) -- otherwise the handleless
  // groove running along the rest of the run would visibly stop dead at the filler.
  // Cut list: isGolaBaseFiller in formulaEngine.js.
  const isGolaFiller = isGolaBaseFiller(cab)
  const slabH = isGolaFiller ? H - GOLA_FRONT_DROP - 0.002 : H
  const golaColor = cab.golaColor || 'black'
  const golaHex = GOLA_COLORS[golaColor] || GOLA_COLORS.black
  const golaCap = isGolaFiller && (
    <group position={[0, H + lift, 0]}>
      <GolaProfile W={W} D={D} golaHex={golaHex} golaColor={golaColor} />
    </group>
  )
  if (shapes?.panel) {
    return (
      <>
        <ShapedPanel3D override={shapes.panel} orient="sideRight" args={[W, slabH, D]} position={[0, slabH / 2 + lift, 0]}
          color={frontColor} matProps={matProps} texEntry={texEntry} envMapIntensity={1.0} />
        {golaCap}
      </>
    )
  }
  if (texEntry) {
    const physW = (texEntry.texture_physical_width_mm || 600) / 1000
    const physH = (texEntry.texture_physical_height_mm || 600) / 1000
    return (
      <>
        <PhotoTexturedBox args={[W, slabH, D]} position={[0, slabH / 2 + lift, 0]} castShadow receiveShadow
          imageUrl={texEntry.texture_image} color={frontColor} matProps={matProps}
          envMapIntensity={1.2}
          // A real 50-150mm filler is just a narrow crop of the sheet, but mapping the
          // repeat strictly to its own true width over-magnifies the source photo at
          // that width (little of the image's actual pixel detail left to stretch across
          // it), reading as blurry/thick grain up close. Flooring the width used for the
          // scale calc at 300mm keeps the crop modest -- still narrower than a full door,
          // just not zoomed enough to fall apart.
          repeatU={(grainAlongW ? Math.max(W, 0.3) : D) / physW} repeatV={slabH / physH} radius={0.001} rotate90={!grainAlongW} />
        {golaCap}
      </>
    )
  }
  return (
    <>
      <SmartBox args={[W, slabH, D]} position={[0, slabH / 2 + lift, 0]} castShadow receiveShadow
        color={frontColor} materialName={frontMaterial} matProps={matProps} envMapIntensity={1.0} radius={0.001} />
      {golaCap}
    </>
  )
}

// backInset: the back's distance in from the rear edge (open boxes set it 18mm in).
// topRails: base cabinets have a front and back rail under the countertop instead
// of a full top panel (used when an opened cabinet shows its inside).
function HollowGlassCarcass({ W, H, D, color, materialName, matProps, shelfCount = 1, glassShelf = false, openFront = false, isGola = false, texEntry = null, backInset = 0, topRails = false, edge = null, shelfThick = 0.018 }) {
  const T = 0.018
  const shelfD = D - backInset - T - 0.01
  const shelfZ = backInset / 2 - 0.005
  const common = { color, materialName, matProps, envMapIntensity: 0.5, castShadow: true, receiveShadow: true }
  const shapes = useContext(ShapedPanelsContext)
  // Gola base cabinets drop the separate top cap and instead notch both side
  // panels' top band back from the front edge (the same milled recess
  // GolaCarcass's own sides use), so the aluminum L-profile channel the glass
  // door renders (see GlassDoor) seats in a real shadow gap, matching how a
  // solid Gola door's carcass meets its own channel, instead of a flush glass-
  // cabinet top cutting across it.
  // A catalog material's real look is its photo texture -- its `color` is only
  // the fallback hex -- so when one is given, panels render textured like door
  // fronts do instead of a flat (fallback) color.
  const panel = (args, position, role = null) => {
    if (role && shapes?.[role]) return <ShapedPanel3D override={shapes[role]} orient={kitchenOrient(role)} args={args} position={position} color={color} matProps={matProps} texEntry={texEntry} envMapIntensity={0.5} />
    if (!texEntry) return <SmartBox args={args} position={position} {...common} />
    const physW = (texEntry.texture_physical_width_mm || 600) / 1000
    const physH = (texEntry.texture_physical_height_mm || 600) / 1000
    const [a, b] = [...args].sort((m, n) => n - m)
    return (
      <PhotoTexturedBox args={args} position={position} castShadow receiveShadow
        imageUrl={texEntry.texture_image} color={color} matProps={matProps}
        envMapIntensity={0.8} repeatU={a / physW} repeatV={b / physH} />
    )
  }
  const shelfT = glassShelf ? 0.008 : shelfThick
  const usableH = H - T * 2
  const shelves = []
  for (let i = 1; i <= shelfCount; i++) {
    const y = T + (usableH * i) / (shelfCount + 1)
    shelves.push(
      glassShelf ? (
        <group key={i}>
          <mesh position={[0, y, shelfZ]} castShadow receiveShadow>
            <boxGeometry args={[W - T * 2 - 0.004, shelfT, shelfD]} />
            <meshPhysicalMaterial color="#eaf6fb" transparent opacity={0.22} roughness={0.02} metalness={0} transmission={0.9} thickness={0.15} envMapIntensity={1.4} reflectivity={0.85} />
          </mesh>
          {/* Slightly darker, more opaque edge band — real glass reads darker at the edge
              (more glass thickness for light to pass through), and it makes the shelf's
              outline easy to see even where the dynamic shadow alone is too subtle. */}
          <mesh position={[0, y - shelfT / 2 + 0.001, shelfZ]}>
            <boxGeometry args={[W - T * 2 - 0.004, 0.002, shelfD]} />
            <meshPhysicalMaterial color="#cfe4ec" transparent opacity={0.45} roughness={0.05} metalness={0} transmission={0.4} envMapIntensity={1.2} reflectivity={0.7} />
          </mesh>
        </group>
      ) : (
        <React.Fragment key={i}>{panel([W - T * 2 - 0.004, shelfT, shelfD], [0, y, shelfZ])}</React.Fragment>
      )
    )
  }
  const EB = 0.001
  const band = (w, h, x, y) => {
    if (!edge) return null
    const args = [w, h, EB]
    const position = [x, y, D / 2 + EB / 2]
    if (!edge.texEntry) return <SmartBox args={args} position={position} color={edge.color} materialName={edge.materialName} matProps={edge.matProps} envMapIntensity={0.5} />
    const physW = (edge.texEntry.texture_physical_width_mm || 600) / 1000
    const physH = (edge.texEntry.texture_physical_height_mm || 600) / 1000
    const [a, b] = [w, h].sort((m, n) => n - m)
    return (
      <PhotoTexturedBox args={args} position={position}
        imageUrl={edge.texEntry.texture_image} color={edge.color} matProps={edge.matProps}
        envMapIntensity={0.8} repeatU={a / physW} repeatV={b / physH} />
    )
  }
  if (isGola) {
    const sideH = H - T
    const notches = [{ yBottom: sideH - GOLA_L_NOTCH_H, yTop: sideH }]
    const sideEdgeH = sideH - GOLA_L_NOTCH_H
    return (
      <>
        {panel([W, T, D], [0, T / 2, 0], 'bottom')}
        {band(W, T, 0, T / 2)}
        {band(T, sideEdgeH, -W / 2 + T / 2, T + sideEdgeH / 2)}
        {band(T, sideEdgeH, W / 2 - T / 2, T + sideEdgeH / 2)}
        <group position={[0, T, 0]}>
          {shapes?.['side-left'] ? panel([T, sideH, D], [-W / 2 + T / 2, sideH / 2, 0], 'side-left')
            : <NotchedSidePanel H={sideH} D={D} T={T} x={-W / 2 + T} notches={notches} color={color} matProps={matProps} texEntry={texEntry} />}
          {shapes?.['side-right'] ? panel([T, sideH, D], [W / 2 - T / 2, sideH / 2, 0], 'side-right')
            : <NotchedSidePanel H={sideH} D={D} T={T} x={W / 2} notches={notches} color={color} matProps={matProps} texEntry={texEntry} />}
        </group>
        {!openFront && panel([W - T * 2, sideH, T], [0, T + sideH / 2, -D / 2 + backInset + T / 2])}
        {shelves}
      </>
    )
  }
  return (
    <>
      {panel([W, T, D], [0, T / 2, 0], 'bottom')}
      {band(W, T, 0, T / 2)}
      {topRails ? (<>
        {panel([W - T * 2, T, 0.1], [0, H - T / 2, D / 2 - 0.05])}
        {panel([W - T * 2, T, 0.1], [0, H - T / 2, -D / 2 + 0.05])}
        {band(W - T * 2, T, 0, H - T / 2)}
      </>) : (<>
        {panel([W, T, D], [0, H - T / 2, 0], 'top')}
        {band(W, T, 0, H - T / 2)}
      </>)}
      {band(T, H - T * (topRails ? 1 : 2), -W / 2 + T / 2, (H + (topRails ? T : 0)) / 2)}
      {band(T, H - T * (topRails ? 1 : 2), W / 2 - T / 2, (H + (topRails ? T : 0)) / 2)}
      {/* With rails the sides run up to the top, the rails sitting between them. */}
      {panel([T, H - T * (topRails ? 1 : 2), D], [-W / 2 + T / 2, (H + (topRails ? T : 0)) / 2, 0], 'side-left')}
      {panel([T, H - T * (topRails ? 1 : 2), D], [W / 2 - T / 2, (H + (topRails ? T : 0)) / 2, 0], 'side-right')}
      {!openFront && panel([W - T * 2, H - T * 2, T], [0, H / 2, -D / 2 + backInset + T / 2])}
      {shelves}
    </>
  )
}

function SmartBox({ args, position, castShadow, receiveShadow, color, materialName, matProps, envMapIntensity = 1.0, radius = 0 }) {
  if (isWoodMaterial(materialName)) {
    return <WoodBox args={args} position={position} castShadow={castShadow} receiveShadow={receiveShadow} color={color} matProps={matProps} envMapIntensity={envMapIntensity} radius={radius} />
  }
  return <StandardBox args={args} position={position} castShadow={castShadow} receiveShadow={receiveShadow} color={color} matProps={matProps} envMapIntensity={envMapIntensity} radius={radius} />
}

function Floor({ cx, cz, width, depth, floorTile }) {
  const W = width / 1000, D = depth / 1000
  const tile = FLOOR_TILES[floorTile] || FLOOR_TILES.white_large
  return (
    <group>
      <mesh rotation={[-Math.PI/2, 0, 0]} position={[cx, 0, cz]} receiveShadow>
        <planeGeometry args={[W + 6, D + 6]} />
        <meshPhysicalMaterial color={tile.color} roughness={tile.roughness} metalness={tile.metalness} reflectivity={0.6} envMapIntensity={1.0} />
      </mesh>
    </group>
  )
}

function CeilingLight({ x, z, roomH = DEFAULT_ROOM_H }) {
  return (
    <group position={[x, roomH - 0.01, z]}>
      <mesh rotation={[Math.PI/2, 0, 0]}>
        <circleGeometry args={[0.08, 16]} />
        <meshStandardMaterial color="#fffde7" emissive="#fffde7" emissiveIntensity={3} />
      </mesh>
      <pointLight intensity={1.2} color="#fff5e0" distance={4} decay={2} />
    </group>
  )
}

// ---- Open fronts mode ----
// With the 3D toolbar's "Open fronts" toggle on, clicking a door swings it open on
// its hinge and clicking a drawer slides it out. Only MAX_OPEN_CABINETS cabinets
// can be open at once (opening another closes the one opened first), and only an
// open cabinet swaps its solid carcass block for real panels, so the extra
// geometry stays bounded however big the design is.
const MAX_OPEN_CABINETS = 3
// 90 degrees: two doors hinged on the same joint stand side by side instead of
// crossing into each other.
const DOOR_OPEN_ANGLE = Math.PI / 2
const L_DOOR_OPEN_ANGLE = 155 * Math.PI / 180
const NO_OPEN_KEYS = []
const NO_ITEMS = []
const CabinetFrontsContext = createContext({ enabled: false, openKeys: NO_OPEN_KEYS, shownKeys: NO_OPEN_KEYS, toggle: () => {}, carcassColor: '#F0EDE8', edgeColor: '#F0EDE8', drawerBoxColor: null })

// Moves its children as one front: hinge 'left'/'right' swings around that
// vertical edge, 'drawer' slides straight out. Animates only while moving and
// asks for frames on demand, so a closed scene costs nothing extra.
function OpeningFront({ frontKey, hinge, doorW, frontZ, slide, renderInside, openAngle = DOOR_OPEN_ANGLE, children }) {
  const { enabled, openKeys, toggle } = useContext(CabinetFrontsContext)
  const isOpen = enabled && openKeys.includes(frontKey)
  const group = useRef()
  const progress = useRef(isOpen ? 1 : 0)
  const [showInside, setShowInside] = useState(isOpen)
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => {
    if (isOpen) setShowInside(true)
    invalidate()
  }, [isOpen, invalidate])
  const pivotX = hinge === 'left' ? -doorW / 2 : hinge === 'right' ? doorW / 2 : 0
  const sign = hinge === 'left' ? -1 : hinge === 'right' ? 1 : 0
  useFrame((state, dt) => {
    const target = isOpen ? 1 : 0
    const p = progress.current
    if (p === target || !group.current) return
    const next = Math.abs(target - p) < 0.002 ? target : p + (target - p) * Math.min(1, dt * 8)
    progress.current = next
    group.current.rotation.y = sign * openAngle * next
    group.current.position.z = frontZ + (hinge === 'drawer' ? slide * next : 0)
    if (next === target) {
      state.gl.shadowMap.needsUpdate = true
      state.invalidate()
      if (target === 0) setShowInside(false)
    } else state.invalidate()
  })
  const p0 = progress.current
  const handlers = enabled && hinge ? {
    onClick: (e) => { e.stopPropagation(); if (e.delta > 5) return; toggle(frontKey) },
    onPointerOver: (e) => { e.stopPropagation(); document.body.style.cursor = 'pointer' },
    onPointerOut: () => { document.body.style.cursor = '' },
  } : {}
  return (
    <group ref={group} position={[pivotX, 0, frontZ + (hinge === 'drawer' ? slide * p0 : 0)]}
      rotation={[0, sign * openAngle * p0, 0]} {...handlers}>
      <group position={[-pivotX, 0, -frontZ]}>
        {children}
        {showInside && renderInside && renderInside()}
      </group>
    </group>
  )
}

function DoorPanel({ x, y, D, doorW, doorH, frontColor, frontMaterial, frontMaterialCode, textureMap = {}, matProps, doorStyle, golaHex, golaColor, handlePosition, isWallCabinet, drawerIndex = 0, hideHandle = false, frontKey = null, hinge = null, noBacking = false, renderInside = null, cutlery = false, wasteBin = false, cabW = null, openAngle = DOOR_OPEN_ANGLE, shapeRole = null }) {
  const GAP = 0.002
  const PROUD = 0.020
  const DOOR_T = 0.019
  const frontZ = D / 2 + PROUD
  const panelW = doorW - GAP * 2
  const panelH = doorH - GAP * 2
  const handleY = handlePosition === 'top' ? panelH / 2 - 0.065 : -panelH / 2 + 0.065
  const PULL_H = 0.012
  const PULL_DEPTH = 0.008
  const pullY = handlePosition === 'top' ? panelH / 2 - PULL_H / 2 - 0.01 : -panelH / 2 + PULL_H / 2 + 0.01

  const texEntry = frontMaterialCode ? textureMap[frontMaterialCode] : null
  const physW = texEntry ? (texEntry.texture_physical_width_mm  || 600) / 1000 : 0.6
  const physH = texEntry ? (texEntry.texture_physical_height_mm || 600) / 1000 : 0.6
  const rU    = panelW / physW
  const rV    = panelH / physH
  // Each drawer slice shifts into a different part of the texture so grain reads as continuous.
  const offV  = drawerIndex * rV

  const { shownKeys, carcassColor, edgeColor, drawerBoxColor } = useContext(CabinetFrontsContext)
  const shapes = useContext(ShapedPanelsContext)
  const shape = shapeRole ? shapes?.[shapeRole] || null : null
  const isOpen = frontKey != null && shownKeys.includes(frontKey)
  const canOpen = frontKey != null && hinge != null
  // A drawer front pulls a plain box out with it (12mm sides, back and bottom).
  const renderDrawerBox = hinge === 'drawer' ? () => {
    const BT = 0.012
    const boxW = Math.max(0.05, panelW - 0.06)
    const topClear = (doorStyle === 'Gola' && !isWallCabinet) ? 0.042 : 0
    const boxH = Math.max(0.05, Math.min(panelH * 0.7, 0.25, panelH - 0.03 - topClear))
    const boxD = Math.max(0.1, D - 0.06)
    const zc = frontZ - DOOR_T - boxD / 2
    const yc = -panelH / 2 + 0.03 + boxH / 2
    const mat = drawerBoxColor
      ? <meshStandardMaterial color={drawerBoxColor} roughness={0.35} metalness={0.45} />
      : <meshStandardMaterial color="#d9d4cc" roughness={0.7} />
    const bodyMat = drawerBoxColor
      ? <meshStandardMaterial color={carcassColor} roughness={0.7} />
      : mat
    return (
      <group>
        <mesh position={[-boxW / 2 + BT / 2, yc, zc]}><boxGeometry args={[BT, boxH, boxD]} />{mat}</mesh>
        <mesh position={[boxW / 2 - BT / 2, yc, zc]}><boxGeometry args={[BT, boxH, boxD]} />{mat}</mesh>
        <mesh position={[0, yc, zc - boxD / 2 + BT / 2]}><boxGeometry args={[boxW - 2 * BT, boxH, BT]} />{bodyMat}</mesh>
        <mesh position={[0, yc - boxH / 2 + BT / 2, zc]}><boxGeometry args={[boxW - 2 * BT, BT, boxD]} />{bodyMat}</mesh>
        {(cutlery || wasteBin) && (() => {
          // Inserts stand on the box floor, inside its sides and back.
          const iw = boxW - 2 * BT - 0.004
          const id = boxD - BT - 0.004
          const floorY = yc - boxH / 2 + BT
          const izc = zc + BT / 2
          if (cutlery) {
            return (
              <group position={[0, floorY, izc]}>
                <CutleryTray w={iw} d={id} boxW={boxW} />
              </group>
            )
          }
          const n = boxW > 0.5 ? 2 : 1
          const gap = 0.01
          const bw = (iw - gap * (n + 1)) / n
          const bd = Math.min(id - 0.02, 0.45)
          const bh = boxH - 0.01
          return Array.from({ length: n }, (_, i) => (
            <group key={i} position={[-iw / 2 + gap + bw / 2 + i * (bw + gap), floorY, izc + id / 2 - 0.01 - bd / 2]}>
              <WasteBin w={bw} h={bh} d={bd} />
            </group>
          ))
        })()}
      </group>
    )
  } : null
  const renderDoorBin = wasteBin && hinge && hinge !== 'drawer' ? () => (
    <DoorWasteBin cabW={cabW ?? doorW} D={D} panelW={panelW} panelH={panelH} doorBackZ={frontZ - DOOR_T} />
  ) : null

  const front = (<>
      {shape ? (
        <ShapedPanel3D override={shape} orient="front" args={[panelW, panelH, DOOR_T]} position={[0, 0, frontZ - DOOR_T / 2]}
          color={frontColor} matProps={matProps} texEntry={texEntry} envMapIntensity={1.2} />
      ) : texEntry ? (
        <PhotoTexturedBox
          args={[panelW, panelH, DOOR_T]}
          position={[0, 0, frontZ - DOOR_T / 2]}
          castShadow receiveShadow
          imageUrl={texEntry.texture_image}
          color={frontColor}
          matProps={matProps}
          envMapIntensity={1.2}
          repeatU={rU}
          repeatV={rV}
          offsetV={offV}
          radius={0.001}
        />
      ) : (
        <SmartBox
          args={[panelW, panelH, DOOR_T]}
          position={[0, 0, frontZ - DOOR_T / 2]}
          castShadow receiveShadow
          color={frontColor}
          materialName={frontMaterial}
          matProps={matProps}
          envMapIntensity={1.2}
          radius={0.001}
        />
      )}
      {doorStyle === 'Handle' && !isWallCabinet && !hideHandle && (
        <group position={[0, handleY, frontZ + 0.006]}>
          <mesh castShadow>
            <boxGeometry args={[panelW * 0.55, 0.013, 0.013]} />
            <meshPhysicalMaterial color="#c0c0c0" metalness={0.95} roughness={0.05} clearcoat={1} clearcoatRoughness={0.02} envMapIntensity={3} reflectivity={1} />
          </mesh>
          {[-panelW * 0.21, panelW * 0.21].map((bx, bi) => (
            <mesh key={bi} position={[bx, 0, -0.018]}>
              <boxGeometry args={[0.011, 0.011, 0.036]} />
              <meshPhysicalMaterial color="#c0c0c0" metalness={0.95} roughness={0.05} clearcoat={1} envMapIntensity={3} />
            </mesh>
          ))}
        </group>
      )}
      {isWallCabinet && doorStyle === 'Handle' && !hideHandle && (
        <mesh position={[0, pullY, frontZ + DOOR_T / 2 - PULL_DEPTH / 2]}>
          <boxGeometry args={[panelW * 0.6, PULL_H, PULL_DEPTH]} />
          <meshStandardMaterial color="#111" roughness={1} />
        </mesh>
      )}
  </>)

  return (
    <group position={[x, y, 0]}>
      {!isOpen && !noBacking && !shape && (
        <mesh position={[0, 0, D / 2 + 0.001]}>
          <boxGeometry args={[panelW + GAP * 2 + 0.002, panelH + GAP * 2 + 0.002, 0.002]} />
          <meshStandardMaterial key={edgeColor || carcassColor} color={edgeColor || carcassColor} roughness={0.8} />
        </mesh>
      )}
      {canOpen ? (
        <OpeningFront frontKey={frontKey} hinge={hinge} doorW={doorW} frontZ={frontZ} openAngle={openAngle}
          slide={D * 0.65} renderInside={renderInside || renderDrawerBox || renderDoorBin}>
          {front}
        </OpeningFront>
      ) : front}
    </group>
  )
}

// ---- Lift-up fronts (wall cabinets) ----
// One full-width front (two stacked for a bi-fold) that, in Open fronts mode,
// opens the way its mechanism does: a stay lift tilts up on its top edge, a
// bi-fold folds its two fronts up, a vertical lift rises straight up and an
// up-and-over swings up over the cabinet top. The open angles come from
// accessories.js, which also uses them for the ceiling check.
const STAY_OPEN = STAY_LIFT_OPEN_DEG * Math.PI / 180
const FOLD_OPEN = BI_FOLD_OPEN_DEG * Math.PI / 180
const FOLD_LOWER_BACK = BI_FOLD_LOWER_BACK_DEG * Math.PI / 180

function liftPose(subtype, p, H, D) {
  switch (subtype) {
    case 'stay_lift': return { dy: 0, dz: 0, rotX: -STAY_OPEN * p, foldX: 0 }
    // The lower front's fold is relative to the upper, so it ends hanging
    // FOLD_LOWER_BACK from vertical, its bottom edge toward the cabinet.
    case 'bi_fold': return { dy: 0, dz: 0, rotX: -FOLD_OPEN * p, foldX: (FOLD_OPEN + FOLD_LOWER_BACK) * p }
    case 'vertical_lift': return { dy: H * p, dz: 0.006 * p, rotX: 0, foldX: 0 }
    case 'up_and_over': return { dy: H * p, dz: -D * 0.35 * p + 0.12 * H * Math.sin(Math.PI * p), rotX: 0, foldX: 0 }
    default: return { dy: 0, dz: 0, rotX: 0, foldX: 0 }
  }
}

function LiftFronts({ subtype, split, W, H, D, panel, frontKey = 'lift' }) {
  const { enabled, openKeys, shownKeys, toggle, carcassColor, edgeColor } = useContext(CabinetFrontsContext)
  const isOpen = enabled && openKeys.includes(frontKey)
  const outer = useRef()
  const fold = useRef()
  const progress = useRef(isOpen ? 1 : 0)
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => { invalidate() }, [isOpen, invalidate])
  const pivotY = H / 2
  const pivotZ = D / 2 + 0.001
  const GAP = 0.003
  const biFold = subtype === 'bi_fold'
  const lowerH = biFold ? (H - GAP) * split : H
  const upperH = biFold ? H - GAP - lowerH : 0
  const jointY = H / 2 - upperH - GAP / 2
  const apply = (p) => {
    const pose = liftPose(subtype, p, H, D)
    if (outer.current) {
      outer.current.position.set(0, pivotY + pose.dy, pivotZ + pose.dz)
      outer.current.rotation.x = pose.rotX
    }
    if (fold.current) fold.current.rotation.x = pose.foldX
  }
  useFrame((state, dt) => {
    const target = isOpen ? 1 : 0
    const p = progress.current
    if (p === target) return
    const next = Math.abs(target - p) < 0.002 ? target : p + (target - p) * Math.min(1, dt * 6)
    progress.current = next
    apply(next)
    if (next === target) state.gl.shadowMap.needsUpdate = true
    state.invalidate()
  })
  const pose0 = liftPose(subtype, progress.current, H, D)
  const handlers = enabled ? {
    onClick: (e) => { e.stopPropagation(); if (e.delta > 5) return; toggle(frontKey) },
    onPointerOver: (e) => { e.stopPropagation(); document.body.style.cursor = 'pointer' },
    onPointerOut: () => { document.body.style.cursor = '' },
  } : {}
  const front = (key, y, h, extra = {}) => (
    <DoorPanel key={key} x={0} y={y} D={D} doorW={W} doorH={h} noBacking {...panel} {...extra} />
  )
  return (
    <group>
      {!shownKeys.includes(frontKey) && (
        <mesh position={[0, 0, D / 2 + 0.001]}>
          <boxGeometry args={[W, H, 0.002]} />
          <meshStandardMaterial key={edgeColor || carcassColor} color={edgeColor || carcassColor} roughness={0.8} />
        </mesh>
      )}
      <group ref={outer} position={[0, pivotY + pose0.dy, pivotZ + pose0.dz]} rotation={[pose0.rotX, 0, 0]} {...handlers}>
        <group position={[0, -pivotY, -pivotZ]}>
          {biFold ? (
            <>
              {front('lift-up', H / 2 - upperH / 2, upperH, { hideHandle: true })}
              <group ref={fold} position={[0, jointY, pivotZ]} rotation={[pose0.foldX, 0, 0]}>
                <group position={[0, -jointY, -pivotZ]}>
                  {front('lift-lo', -H / 2 + lowerH / 2, lowerH, { handlePosition: 'bottom' })}
                </group>
              </group>
            </>
          ) : front('lift', 0, H, { handlePosition: 'bottom' })}
        </group>
      </group>
    </group>
  )
}

// ---- Half-moon (blind corner) ----
// A half-moon lazy susan: two half-round trays turning on a post that stands at
// the door's hinge, where the opening meets the blind section. Each tray's
// straight edge runs along the front with the post at its middle, so the tray
// reaches both into the opening and behind the blind panel; the curve goes back
// into the corner. Shown at rest once the cabinet is opened in Open fronts mode.
// Coordinates: cabinet group origin (carcass bottom, centred in x and z).
const CHROME = { color: '#d9dcdf', metalness: 0.9, roughness: 0.2 }
const RAIL_POST_ANGLES = [0.3, 0.85, 1.57, 2.29, 2.84]

function HalfMoonTrays({ W, H, D, hand = 'left', blindW = BLIND_PANEL_WIDTH / 1000 }) {
  const T = 0.018
  const px = hand === 'right' ? W / 2 - blindW - 0.03 : -W / 2 + blindW + 0.03
  const pz = D / 2 - 0.05
  const reachOpening = W - blindW - 0.03 - T - 0.012
  const reachBlind = blindW + 0.03 - T - 0.012
  const R = Math.max(0.15, Math.min(D - 0.07, reachOpening, reachBlind))
  const trayYs = [0.09, Math.max(0.25, H * 0.52)]
  const railR = R - 0.008
  // A solid 12mm half disc (a partial cylinder would leave its straight side open).
  const trayGeo = useMemo(() => {
    const shape = new THREE.Shape()
    shape.absarc(0, 0, R, Math.PI, 2 * Math.PI, false)
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false, curveSegments: 48 })
  }, [R])
  useEffect(() => () => trayGeo.dispose(), [trayGeo])
  return (
    <group position={[px, 0, pz]}>
      <mesh position={[0, (trayYs[1] + 0.08) / 2 + 0.02, 0]}>
        <cylinderGeometry args={[0.013, 0.013, trayYs[1] + 0.06, 12]} />
        <meshStandardMaterial {...CHROME} />
      </mesh>
      {trayYs.map((y, i) => (
        <group key={i} position={[0, y, 0]}>
          <mesh geometry={trayGeo} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} castShadow receiveShadow>
            <meshStandardMaterial color="#3b3e42" roughness={0.55} />
          </mesh>
          {[0.035, 0.065].map(h => (
            <React.Fragment key={h}>
              <mesh position={[0, h, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <torusGeometry args={[railR, 0.004, 6, 56, Math.PI]} />
                <meshStandardMaterial {...CHROME} />
              </mesh>
              <mesh position={[0, h, -0.008]} rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.004, 0.004, 2 * railR, 6]} />
                <meshStandardMaterial {...CHROME} />
              </mesh>
            </React.Fragment>
          ))}
          {RAIL_POST_ANGLES.map(a => (
            <mesh key={a} position={[railR * Math.cos(a), 0.035, -railR * Math.sin(a)]}>
              <cylinderGeometry args={[0.003, 0.003, 0.06, 6]} />
              <meshStandardMaterial {...CHROME} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}

// ---- LeMans (blind corner) ----
// Two kidney-shaped trays on a post at the door's hinge: the big lobe sits in
// the blind section toward the back, the small lobe in the opening, joined by a
// notch along the front. Shown at rest once the cabinet is opened in Open
// fronts mode. Outline in (u, v): u from the post toward the blind side, v from
// the front toward the back (m).
function leMansOutline(reachBlind, reachOpening, depth) {
  const r1 = Math.min(reachBlind * 0.42, depth * 0.48)
  const u1 = reachBlind - r1, v1 = depth - r1
  const r2 = Math.min(reachOpening * 0.45, depth * 0.4, r1 * 0.9)
  const u2 = -(reachOpening - r2), v2 = r2 + 0.01
  const pts = []
  const arc = (cu, cv, r, from, to, n) => {
    for (let i = 0; i <= n; i++) {
      const a = from + (to - from) * (i / n)
      pts.push([cu + r * Math.cos(a), cv + r * Math.sin(a)])
    }
  }
  const quad = (a, c, b, n) => {
    for (let i = 1; i < n; i++) {
      const t = i / n, m = 1 - t
      pts.push([m * m * a[0] + 2 * m * t * c[0] + t * t * b[0], m * m * a[1] + 2 * m * t * c[1] + t * t * b[1]])
    }
  }
  arc(u2, v2, r2, -Math.PI / 2, -1.5 * Math.PI, 18)
  // Back edge bows out slightly toward the cabinet back.
  quad([u2, v2 + r2], [(u1 + u2) / 2, depth], [u1, v1 + r1], 12)
  arc(u1, v1, r1, Math.PI / 2, -Math.PI / 2, 24)
  // The kidney's waist: a deep notch along the front between the two lobes.
  const f1 = [u1, v1 - r1], f2 = [u2, v2 - r2]
  quad(f1, [(f1[0] + f2[0]) / 2, (f1[1] + f2[1]) / 2 + depth * 0.45], f2, 16)
  return pts
}

function LeMansTrays({ W, H, D, hand = 'left', blindW = BLIND_PANEL_WIDTH / 1000 }) {
  const T = 0.018
  const toBlind = hand === 'right' ? 1 : -1
  const px = hand === 'right' ? W / 2 - blindW - 0.03 : -W / 2 + blindW + 0.03
  const pz = D / 2 - 0.05
  const { trayGeo, railGeo, railPosts, bracket } = useMemo(() => {
    const reachBlind = blindW + 0.03 - T - 0.012
    const reachOpening = Math.max(0.12, W - blindW - 0.03 - T - 0.012)
    const outline = leMansOutline(reachBlind, reachOpening, D - 0.08)
    const shape = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(toBlind * u, -v)))
    const trayGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false, curveSegments: 4 })
    const curve = new THREE.CatmullRomCurve3(outline.map(([u, v]) => new THREE.Vector3(toBlind * u, 0, -v)), true)
    const railGeo = new THREE.TubeGeometry(curve, 160, 0.004, 6, true)
    // Short uprights tying the rail to the tray, about every 9cm along the edge.
    const railPosts = curve.getSpacedPoints(Math.max(8, Math.round(curve.getLength() / 0.09))).slice(1)
      .map(p => [p.x, p.z])
    // Arm from the post to the tray: to the nearest edge point, then 6cm on
    // toward the tray's middle so it reaches under the tray.
    const cx = outline.reduce((a, [u]) => a + u, 0) / outline.length
    const cv = outline.reduce((a, [, v]) => a + v, 0) / outline.length
    const [nu, nv] = outline.reduce((best, pt) => (Math.hypot(...pt) < Math.hypot(...best) ? pt : best))
    const dl = Math.hypot(cx - nu, cv - nv) || 1
    const tu = nu + (cx - nu) / dl * 0.06, tv = nv + (cv - nv) / dl * 0.06
    const tx = toBlind * tu, tz = -tv
    const bracket = { length: Math.hypot(tx, tz), angle: Math.atan2(-tz, tx), mid: [tx / 2, tz / 2] }
    return { trayGeo, railGeo, railPosts, bracket }
  }, [W, D, toBlind, blindW])
  useEffect(() => () => { trayGeo.dispose(); railGeo.dispose() }, [trayGeo, railGeo])
  const trayYs = [0.09, Math.max(0.25, H * 0.52)]
  return (
    <group position={[px, 0, pz]}>
      <mesh position={[0, (trayYs[1] + 0.08) / 2 + 0.02, 0]}>
        <cylinderGeometry args={[0.013, 0.013, trayYs[1] + 0.06, 12]} />
        <meshStandardMaterial {...CHROME} />
      </mesh>
      {trayYs.map((y, i) => (
        <group key={i} position={[0, y, 0]}>
          <mesh geometry={trayGeo} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} castShadow receiveShadow>
            <meshStandardMaterial color="#3b3e42" roughness={0.55} />
          </mesh>
          <mesh geometry={railGeo} position={[0, 0.045, 0]}>
            <meshStandardMaterial {...CHROME} />
          </mesh>
          {railPosts.map(([x, z], k) => (
            <mesh key={k} position={[x, 0.03, z]}>
              <cylinderGeometry args={[0.0025, 0.0025, 0.032, 5]} />
              <meshStandardMaterial {...CHROME} />
            </mesh>
          ))}
          <mesh position={[bracket.mid[0], -0.008, bracket.mid[1]]} rotation={[0, bracket.angle, 0]}>
            <boxGeometry args={[bracket.length, 0.016, 0.03]} />
            <meshStandardMaterial color="#5b5f64" metalness={0.6} roughness={0.35} />
          </mesh>
          <mesh position={[0, -0.008, 0]}>
            <cylinderGeometry args={[0.022, 0.022, 0.04, 14]} />
            <meshStandardMaterial color="#5b5f64" metalness={0.6} roughness={0.35} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

// ---- Pull-outs (wire baskets, bottle pull-outs) ----
// Chrome wire baskets on full-extension runners, stacked in tiers. Each basket
// is one merged geometry (wires as thin bars) so a cabinet adds a handful of
// meshes, not hundreds. Coordinates: cabinet group origin (carcass bottom,
// centred in x and z); the baskets' fronts sit just behind the front.
const WIRE = 0.0035

function wireBasketGeometry(w, d, h, { grid = true } = {}) {
  const parts = []
  const bar = (sx, sy, sz, x, y, z) => {
    const g = new THREE.BoxGeometry(sx, sy, sz)
    g.translate(x, y, z)
    parts.push(g)
  }
  for (const y of [0, h]) {
    bar(w, WIRE, WIRE, 0, y, d / 2)
    bar(w, WIRE, WIRE, 0, y, -d / 2)
    bar(WIRE, WIRE, d, -w / 2, y, 0)
    bar(WIRE, WIRE, d, w / 2, y, 0)
  }
  const posts = (len, n, at) => { for (let i = 0; i <= n; i++) at(-len / 2 + len * i / n) }
  posts(w, Math.max(2, Math.round(w / 0.06)), x => { bar(WIRE, h, WIRE, x, h / 2, d / 2); bar(WIRE, h, WIRE, x, h / 2, -d / 2) })
  posts(d, Math.max(2, Math.round(d / 0.08)), z => { bar(WIRE, h, WIRE, -w / 2, h / 2, z); bar(WIRE, h, WIRE, w / 2, h / 2, z) })
  if (grid) {
    posts(w, Math.max(2, Math.round(w / 0.035)), x => bar(WIRE, WIRE, d, x, 0, 0))
    posts(d, 3, z => bar(w, WIRE, WIRE, 0, 0, z))
  }
  const merged = mergeGeometries(parts)
  parts.forEach(g => g.dispose())
  return merged
}

// Lowest basket 60mm above the carcass bottom; the top one ends 130mm under the
// carcass top, leaving room to reach in.
const PULL_OUT_BOTTOM_GAP = 0.06
const PULL_OUT_TOP_GAP = 0.13

function PullOutAssembly({ W, H, D, bottle = false, tiers = 2, onFront = false }) {
  const T = 0.018
  const w = Math.max(0.08, W - 2 * T - 0.026)
  // On a pull-out front the baskets hang off the front itself; behind a door
  // they stop short of it.
  const d = Math.max(0.2, D - (onFront ? 0.06 : 0.08))
  const h = bottle ? 0.08 : 0.12
  const frontZ = onFront ? D / 2 - 0.004 : D / 2 - 0.03
  const zc = frontZ - d / 2
  const geo = useMemo(() => wireBasketGeometry(w, d, h), [w, d, h])
  useEffect(() => () => geo.dispose(), [geo])
  const bottom = T + PULL_OUT_BOTTOM_GAP
  const span = Math.max(0, H - T - PULL_OUT_TOP_GAP - h - bottom)
  const ys = Array.from({ length: tiers }, (_, i) => bottom + (tiers > 1 ? span * i / (tiers - 1) : 0))
  const top = ys[ys.length - 1] + h
  return (
    <group position={[0, 0, zc]}>
      {ys.map((y, i) => (
        <group key={i} position={[0, y, 0]}>
          <mesh geometry={geo} castShadow>
            <meshStandardMaterial {...CHROME} />
          </mesh>
          {[-1, 1].map(side => (
            <mesh key={side} position={[side * (W / 2 - T - 0.007), 0.012, 0]}>
              <boxGeometry args={[0.012, 0.035, d]} />
              <meshStandardMaterial color="#8a8d91" metalness={0.5} roughness={0.4} />
            </mesh>
          ))}
        </group>
      ))}
      {bottle && [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[sx * w / 2, (bottom + top) / 2, sz * d / 2]}>
          <boxGeometry args={[0.012, top - bottom, 0.004]} />
          <meshStandardMaterial {...CHROME} />
        </mesh>
      ))}
      {onFront && [-1, 1].map(sx => (
        // Front frame: an upright at each front corner, screwed to the back of
        // the front with a plate at every basket.
        <group key={`f${sx}`} position={[sx * (w / 2 - 0.02), 0, d / 2]}>
          <mesh position={[0, (bottom + top) / 2, -0.006]}>
            <boxGeometry args={[0.02, top - bottom + 0.02, 0.008]} />
            <meshStandardMaterial {...CHROME} />
          </mesh>
          {ys.map((y, i) => (
            <mesh key={i} position={[0, y + h / 2, 0.002]}>
              <boxGeometry args={[0.045, 0.07, 0.006]} />
              <meshStandardMaterial color="#8a8d91" metalness={0.5} roughness={0.4} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}

function pullOutFor3D(cab) {
  const entry = pullOutEntry(cab)
  if (!entry) return null
  return { bottle: isBottlePullOut(entry), tiers: pullOutTiers(entry), mount: pullOutMount(entry) }
}

// ---- Inserts (under-sink mat, waste bin, cutlery tray) ----
// Each is one or two merged geometries, built from boxes. Origin: bottom
// centre, front edge toward +z. Shown only with the fronts open.

function mergedBoxes(boxes) {
  const parts = boxes.map(([sx, sy, sz, x, y, z]) => {
    const g = new THREE.BoxGeometry(Math.max(0.001, sx), Math.max(0.001, sy), Math.max(0.001, sz))
    g.translate(x, y, z)
    return g
  })
  const merged = mergeGeometries(parts)
  parts.forEach(g => g.dispose())
  return merged
}

function useMergedBoxes(build, deps) {
  const geo = useMemo(() => mergedBoxes(build()), deps)
  useEffect(() => () => geo.dispose(), [geo])
  return geo
}

// Ribbed rubber mat on the carcass bottom panel: 6mm base, 3mm ribs every
// ~25mm along the depth, 15mm lip on all four edges.
function SinkMat({ W, D }) {
  const T = 0.018
  const w = Math.max(0.1, W - 2 * T - 0.004)
  const d = Math.max(0.1, D - 0.04)
  const geo = useMergedBoxes(() => {
    const BASE = 0.006, LIP = 0.015, LIP_T = 0.006, RIB = 0.003
    const boxes = [
      [w, BASE, d, 0, BASE / 2, 0],
      [w, LIP, LIP_T, 0, LIP / 2, d / 2 - LIP_T / 2],
      [w, LIP, LIP_T, 0, LIP / 2, -d / 2 + LIP_T / 2],
      [LIP_T, LIP, d, -w / 2 + LIP_T / 2, LIP / 2, 0],
      [LIP_T, LIP, d, w / 2 - LIP_T / 2, LIP / 2, 0],
    ]
    const inner = d - 2 * LIP_T
    const n = Math.max(2, Math.round(inner / 0.025))
    for (let i = 1; i < n; i++) {
      boxes.push([w - 2 * LIP_T, RIB, 0.004, 0, BASE + RIB / 2, -inner / 2 + inner * i / n])
    }
    return boxes
  }, [w, d])
  return (
    <mesh geometry={geo} position={[0, T, -0.01]} receiveShadow>
      <meshStandardMaterial color="#3a3d42" roughness={0.8} />
    </mesh>
  )
}

// Open plastic bin (3mm walls) with a black lid ring round its rim.
function WasteBin({ w, h, d }) {
  const body = useMergedBoxes(() => {
    const t = 0.003
    return [
      [w, t, d, 0, t / 2, 0],
      [w, h, t, 0, h / 2, d / 2 - t / 2],
      [w, h, t, 0, h / 2, -d / 2 + t / 2],
      [t, h, d, -w / 2 + t / 2, h / 2, 0],
      [t, h, d, w / 2 - t / 2, h / 2, 0],
    ]
  }, [w, h, d])
  const ring = useMergedBoxes(() => {
    const r = 0.012, rh = 0.018, y = h - rh / 2 + 0.004
    return [
      [w + 0.006, rh, r, 0, y, d / 2 - r / 2 + 0.003],
      [w + 0.006, rh, r, 0, y, -d / 2 + r / 2 - 0.003],
      [r, rh, d, -w / 2 + r / 2 - 0.003, y, 0],
      [r, rh, d, w / 2 - r / 2 + 0.003, y, 0],
    ]
  }, [w, h, d])
  return (
    <group>
      <mesh geometry={body}><meshStandardMaterial color="#9aa0a6" roughness={0.55} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={ring}><meshStandardMaterial color="#111" roughness={0.6} /></mesh>
    </group>
  )
}

// Grey cutlery insert: base, rim, one divider across the back third and
// lengthwise dividers in the front two thirds.
function CutleryTray({ w, d, boxW = w, h = 0.05 }) {
  const geo = useMergedBoxes(() => {
    const t = 0.004
    const boxes = [
      [w, t, d, 0, t / 2, 0],
      [w, h, t, 0, h / 2, d / 2 - t / 2],
      [w, h, t, 0, h / 2, -d / 2 + t / 2],
      [t, h, d, -w / 2 + t / 2, h / 2, 0],
      [t, h, d, w / 2 - t / 2, h / 2, 0],
      [w, h, t, 0, h / 2, -d / 2 + d / 3],
    ]
    const n = Math.min(6, Math.max(4, Math.round(boxW / 0.09)))
    const len = d * 2 / 3
    for (let i = 1; i <= n; i++) {
      boxes.push([t, h * 0.9, len, -w / 2 + w * i / (n + 1), h * 0.45, d / 2 - len / 2])
    }
    return boxes
  }, [w, d, h, boxW])
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial color="#c8c8c8" roughness={0.6} />
    </mesh>
  )
}

// Door-mounted bin, in the door's own frame (DoorPanel): hangs behind the door
// 30mm above its bottom edge and swings with it.
const DOOR_BIN_H = 0.4
const DOOR_BIN_D = 0.28
function DoorWasteBin({ cabW, D, panelW, panelH, doorBackZ }) {
  const w = Math.max(0.12, Math.min(cabW - 0.08, 0.3, panelW - 0.04))
  const h = Math.min(DOOR_BIN_H, panelH - 0.08)
  const d = Math.max(0.15, Math.min(DOOR_BIN_D, D - 0.1))
  const zc = doorBackZ - 0.012 - d / 2
  return (
    <group position={[0, -panelH / 2 + 0.03, zc]}>
      <WasteBin w={w} h={h} d={d} />
      {/* Mounting bracket between the bin and the back of the door. */}
      <mesh position={[0, h * 0.75, d / 2 + 0.006]}>
        <boxGeometry args={[w * 0.8, 0.03, 0.012]} />
        <meshStandardMaterial color="#5f6368" metalness={0.5} roughness={0.4} />
      </mesh>
    </group>
  )
}

function insertsFor3D(cab) {
  return { wasteBin: !!wasteBinEntry(cab), cutlery: !!cutleryTrayEntry(cab) }
}

// The panel closing the blind section's front (formulaEngine's 'Blind panel'
// and its stile). The closed cabinet's solid block stands in for it; once the
// cabinet is opened and drawn as real panels it has to be drawn itself.
function BlindFrontPanel({ W, H, D, blindSide = 'left', blindW = BLIND_PANEL_WIDTH / 1000, color, matProps }) {
  const T = 0.018
  const w = blindW - T
  const x = blindSide === 'right' ? W / 2 - T - w / 2 : -W / 2 + T + w / 2
  return (
    <SmartBox args={[w, H - 0.002, T]} position={[x, H / 2, D / 2 - T / 2]}
      castShadow receiveShadow color={color} matProps={matProps} envMapIntensity={0.5} />
  )
}

// ---- Gola milling constants (Richelieu art.1004-1005) ----
// Side panels keep their full blank size (e.g. 720 x 560); notches are
// cutouts WITHIN that outline, matching the CNC milling drawing.
const GOLA_NOTCH_DEPTH = 0.027   // notch depth into front edge (27mm)
const GOLA_L_NOTCH_H   = 0.0565  // top notch for L profile (56.5mm)
const GOLA_C_NOTCH_H   = 0.073   // mid notch for C profile (73mm)
const GOLA_C_RECESS    = 0.026   // C profile recess from front plane (26mm)
const GOLA_CH          = 0.025   // channel opening / door height reduction (25mm)
// Gola fronts sit 2mm further below the channel than its own opening, so with
// DoorPanel's 3mm reveal the front reads 30mm short -- matches
// GOLA_FRONT_REDUCTION_MM in formulaEngine.js's cut sizes.
const GOLA_FRONT_DROP  = GOLA_CH + 0.002

// Shared drawer-stack layout so door fronts, C channels and side panel notches
// always agree (single source of truth) — driven by the cabinet's own interior-
// layout zones (see formulaEngine.js's buildZonePresets/resolveZonePreset),
// listed top-to-bottom. Which zones get a channel (golaNeedsChannelAbove) and
// how tall each front is cut (golaFrontReductionMm) both come from
// formulaEngine.js, so the render and the cut list never disagree.
function computeGolaDrawerLayout(H, zones) {
  // Fronts are cut to formulaEngine's own sizes (golaFrontReductionMm) and
  // stacked top to bottom: each channel (the top L included) takes GOLA_CH,
  // and whatever height is left over is shared out as the reveal below each
  // front. A channel therefore sits right under the front above it, not on a
  // zone boundary (e.g. under a 165 small drawer, not at 180).
  const fronts = zones.map((z, i) => (z.h - golaFrontReductionMm(zones, i)) / 1000)
  const hasChannel = zones.map((_, i) => i === 0 || golaNeedsChannelAbove(zones, i))
  const used = fronts.reduce((s, f) => s + f, 0) + hasChannel.filter(Boolean).length * GOLA_CH
  const reveal = Math.max(0, (H - used) / zones.length)
  let cursor = H / 2
  const positions = []
  const channels = []
  zones.forEach((zone, i) => {
    if (hasChannel[i]) {
      if (i > 0) channels.push({ y: cursor - GOLA_CH / 2, size: GOLA_CH })
      cursor -= GOLA_CH
    }
    // DoorPanel takes its own 3mm reveal off h, so hand it the front plus that.
    const h = fronts[i] + 0.003
    positions.push({ h, yCenter: cursor - h / 2, type: zone.type })
    cursor -= fronts[i] + reveal
  })
  return { positions, channels }
}

// Non-Gola equivalent: fronts stack directly with no milled channel, relying on
// DoorPanel's own small built-in reveal gap between adjacent fronts (matches the
// old fixed-4-equal-drawers behavior, generalized to arbitrary zone heights).
function computeSimpleZoneLayout(H, zones) {
  let yTop = H / 2
  const positions = []
  zones.forEach((zone) => {
    const h = zone.h / 1000
    positions.push({ h, yCenter: yTop - h / 2, type: zone.type })
    yTop -= h
  })
  return positions
}

// Side panel with milled notches on the front edge (Shape + Extrude).
// Blank stays full H x D; notches are cut into the outline (art.1004-1005).
class FallbackBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: false } }
  static getDerivedStateFromError() { return { error: true } }
  render() { return this.state.error ? this.props.fallback : this.props.children }
}

function NotchedSidePanel({ H, D, T = 0.018, x, notches = [], color, matProps = {}, texEntry = null }) {
  const geom = useMemo(() => {
    const ND = GOLA_NOTCH_DEPTH
    const shape = new THREE.Shape()
    const sorted = [...notches].sort((a, b) => a.yBottom - b.yBottom)
    shape.moveTo(-D / 2, 0)
    shape.lineTo(D / 2, 0)
    let reachedTop = false
    for (const n of sorted) {
      shape.lineTo(D / 2, n.yBottom)
      shape.lineTo(D / 2 - ND, n.yBottom)
      shape.lineTo(D / 2 - ND, Math.min(n.yTop, H))
      if (n.yTop >= H - 1e-4) reachedTop = true
      else shape.lineTo(D / 2, n.yTop)
    }
    if (!reachedTop) shape.lineTo(D / 2, H)
    shape.lineTo(-D / 2, H)
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false })
  }, [H, D, T, JSON.stringify(notches)])
  const flat = (
    <mesh geometry={geom} position={[x, 0, 0]} rotation={[0, -Math.PI / 2, 0]} castShadow receiveShadow>
      <meshPhysicalMaterial color={color} roughness={matProps.roughness ?? 0.6} metalness={matProps.metalness ?? 0} envMapIntensity={0.5} />
    </mesh>
  )
  if (!texEntry) return flat
  // Extrude cap UVs are the shape's own coords in meters, so repeat = 1/physical size.
  const physW = (texEntry.texture_physical_width_mm || 600) / 1000
  const physH = (texEntry.texture_physical_height_mm || 600) / 1000
  return (
    <FallbackBoundary fallback={flat}>
      <Suspense fallback={flat}>
        <mesh geometry={geom} position={[x, 0, 0]} rotation={[0, -Math.PI / 2, 0]} castShadow receiveShadow>
          <PhotoPanelMaterial imageUrl={texEntry.texture_image} color={color} matProps={matProps}
            envMapIntensity={0.8} repeatU={1 / physW} repeatV={1 / physH} />
        </mesh>
      </Suspense>
    </FallbackBoundary>
  )
}

// Panel-based carcass for Gola cabinets: notched sides + recessed inner body,
// so the L/C profiles sit inside a real milled shadow gap.
function GolaCarcass({ W, H, D, color, matProps = {}, isDrawers, baseHeight, zones, isTall, isSink }) {
  const T = 0.018
  const shapes = useContext(ShapedPanelsContext)
  const baseH = cabinetBaseHeight({ baseHeight }) / 1000
  // Tall units: no top notch — a C-notch at base-cabinet-top level keeps the
  // horizontal Gola line continuous around the kitchen (Richelieu art.1004).
  const notches = isTall
    ? [{ yBottom: baseH - GOLA_C_NOTCH_H / 2, yTop: baseH + GOLA_C_NOTCH_H / 2 }]
    : [{ yBottom: H - GOLA_L_NOTCH_H, yTop: H }]
  if (isDrawers) {
    const zoneList = (zones?.length > 0) ? zones : [{ type: 'drawer', h: Math.round(H * 1000) }]
    const { channels } = computeGolaDrawerLayout(H, zoneList)
    channels.forEach((c) => {
      const yAbs = c.y + H / 2
      notches.push({ yBottom: yAbs - GOLA_C_NOTCH_H / 2, yTop: yAbs + GOLA_C_NOTCH_H / 2 })
    })
  }
  // The interior shell is recessed GOLA_NOTCH_DEPTH from the front so it sits
  // behind the door/channel notches. Base cabinets have a notch reaching all the
  // way to H, so the recess is always hidden behind a Gola profile piece there.
  // Tall cabinets have no top notch (see comment above), so above the topmost
  // notch the side panels stay full depth while this box doesn't — add a flush,
  // full-depth cap for that region so there's no visible gap from top-down.
  const topNotchY = notches.length > 0 ? Math.max(...notches.map((n) => n.yTop)) : 0
  const hasFlushTopGap = topNotchY < H - 0.002 - 1e-4
  let lowerH = hasFlushTopGap ? topNotchY : H - 0.002
  const upperH = hasFlushTopGap ? (H - 0.002 - topNotchY) : 0
  // Sink cabinets: same reasoning as the plain SmartBox carcass — the
  // countertop has a hole above this cabinet, so the interior shell's top
  // needs to sit below the sink basin's depth instead of reaching up to H.
  if (isSink) {
    const sinkDropH = Math.min(H * 0.6, 0.20)
    lowerH = Math.max(0.05, Math.min(lowerH, H - sinkDropH))
  }
  return (
    <group>
      {shapes?.['side-left'] ? <ShapedPanel3D override={shapes['side-left']} orient="sideLeft" args={[T, H, D]} position={[-W / 2 + T / 2, H / 2, 0]} color={color} matProps={matProps} envMapIntensity={0.5} />
        : <NotchedSidePanel H={H} D={D} T={T} x={-W / 2 + T} notches={notches} color={color} matProps={matProps} />}
      {shapes?.['side-right'] ? <ShapedPanel3D override={shapes['side-right']} orient="sideRight" args={[T, H, D]} position={[W / 2 - T / 2, H / 2, 0]} color={color} matProps={matProps} envMapIntensity={0.5} />
        : <NotchedSidePanel H={H} D={D} T={T} x={W / 2} notches={notches} color={color} matProps={matProps} />}
      {lowerH > 0.0001 && (
        <mesh position={[0, lowerH / 2, -GOLA_NOTCH_DEPTH / 2]} castShadow receiveShadow>
          <boxGeometry args={[W - 2 * T + 0.001, lowerH, D - GOLA_NOTCH_DEPTH]} />
          <meshPhysicalMaterial color={color} roughness={matProps.roughness ?? 0.6} metalness={matProps.metalness ?? 0} envMapIntensity={0.5} />
        </mesh>
      )}
      {hasFlushTopGap && (
        <mesh position={[0, topNotchY + upperH / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[W - 2 * T + 0.001, upperH, D]} />
          <meshPhysicalMaterial color={color} roughness={matProps.roughness ?? 0.6} metalness={matProps.metalness ?? 0} envMapIntensity={0.5} />
        </mesh>
      )}
    </group>
  )
}

function ProfileBar({ kind, W, h, foot, t, webT, r, children }) {
  const geometry = useMemo(() => {
    const shape = new THREE.Shape()
    if (kind === 'L') {
      shape.moveTo(0, -h)
      shape.lineTo(foot, -h)
      shape.lineTo(foot, -h + t)
      shape.lineTo(webT + r, -h + t)
      shape.quadraticCurveTo(webT, -h + t, webT, -h + t + r)
      shape.lineTo(webT, 0)
      shape.lineTo(0, 0)
      shape.closePath()
    } else {
      const hh = h / 2
      shape.moveTo(0, -hh)
      shape.lineTo(foot, -hh)
      shape.lineTo(foot, -hh + t)
      shape.lineTo(webT + r, -hh + t)
      shape.quadraticCurveTo(webT, -hh + t, webT, -hh + t + r)
      shape.lineTo(webT, hh - t - r)
      shape.quadraticCurveTo(webT, hh - t, webT + r, hh - t)
      shape.lineTo(foot, hh - t)
      shape.lineTo(foot, hh)
      shape.lineTo(0, hh)
      shape.closePath()
    }
    const g = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: false, curveSegments: 8 })
    g.rotateY(-Math.PI / 2)
    g.translate(W / 2, 0, 0)
    return g
  }, [kind, W, h, foot, t, webT, r])
  useEffect(() => () => geometry.dispose(), [geometry])
  return <mesh geometry={geometry} castShadow>{children}</mesh>
}

function GolaProfile({ W, D, golaHex, golaColor }) {
  const NOTCH_H = GOLA_L_NOTCH_H
  const ND = GOLA_NOTCH_DEPTH
  const isMetallic = golaColor === 'silver' || golaColor === 'champagne'
  const mat = {
    roughness: isMetallic ? 0.12 : 0.4,
    metalness: isMetallic ? 0.92 : 0.05,
    clearcoat: isMetallic ? 1.0 : 0.3,
    clearcoatRoughness: isMetallic ? 0.04 : 0.2,
    envMapIntensity: isMetallic ? 3.0 : 1.0,
  }
  return (
    <group position={[0, 0, D / 2 - ND]}>
      <ProfileBar kind="L" W={W - 0.001} h={NOTCH_H - 0.001} foot={ND - 0.006} t={0.004} webT={0.0035} r={0.008}>
        <meshPhysicalMaterial color={golaHex} roughness={mat.roughness} metalness={mat.metalness} clearcoat={mat.clearcoat} clearcoatRoughness={mat.clearcoatRoughness} envMapIntensity={mat.envMapIntensity} />
      </ProfileBar>
    </group>
  )
}

function CDrawerChannel({ W, D, y, golaHex }) {
  const NOTCH_H = GOLA_C_NOTCH_H
  const RECESS = GOLA_C_RECESS
  return (
    <group position={[0, y, D / 2 - RECESS]}>
      <ProfileBar kind="C" W={W - 0.004} h={NOTCH_H - 0.002} foot={RECESS - 0.006} t={0.004} webT={0.0035} r={0.007}>
        <meshPhysicalMaterial color={golaHex} roughness={0.25} metalness={0.7} envMapIntensity={1.8} />
      </ProfileBar>
    </group>
  )
}

// Doors hang in pairs: the left one of each pair hinges on its left edge, the
// right one on its right edge; a single door hinges on the cabinet's chosen
// side (cab.hingeSide, left by default).
function doorHinge(i, count, singleSide = 'left') {
  if (count <= 1) return singleSide === 'right' ? 'right' : 'left'
  return i % 2 === 0 ? 'left' : 'right'
}

function CabinetDoors({ W, H, D, doorStyle, frontColor, frontMaterial, frontMaterialCode, textureMap = {}, numDoors, isDrawers, zonePreset, handlePosition, golaColor, isWallCabinet, isTall, isBroom, splitEnabled, baseHeight, isBlind, blindSide = 'left', blindWidthMm = BLIND_PANEL_WIDTH, hingeSide = 'left', niche = null, lift = null, pullOut = null, inserts = null, keyPrefix = '', openAngle = DOOR_OPEN_ANGLE }) {
  const matProps = getMaterialProps(frontMaterial)
  const golaHex = GOLA_COLORS[golaColor] || GOLA_COLORS.black
  const effectiveDoorStyle = isWallCabinet ? 'Push' : doorStyle
  const GOLA_RECESS = (effectiveDoorStyle === 'Gola' && !isTall) ? GOLA_FRONT_DROP : 0
  const doorH = H - GOLA_RECESS
  const BLIND_PANEL_W_M = blindWidthMm / 1000
  const doorW = isBlind ? Math.max(0.05, W - BLIND_PANEL_W_M - 0.003) : W / numDoors
  const doors = []

  const drawerChannels = []
  if (isDrawers) {
    // Zones come from the cabinet's own Interior Layout choice (see
    // formulaEngine.js's resolveZonePreset) -- falls back to a single full-
    // height drawer if somehow unset, so this never renders empty.
    const zoneList = (zonePreset?.zones?.length > 0) ? zonePreset.zones : [{ type: 'drawer', h: Math.round(H * 1000) }]
    const zoneDoorCount = zonePreset?.doorCount === 2 ? 2 : 1
    const isGolaDrawers = effectiveDoorStyle === 'Gola' && !isWallCabinet
    // Layout shared with the side-panel notch milling via computeGolaDrawerLayout
    // (single source of truth, Richelieu art.1004-1005).
    const golaLayout = isGolaDrawers ? computeGolaDrawerLayout(H, zoneList) : null
    const positions = isGolaDrawers ? golaLayout.positions : computeSimpleZoneLayout(H, zoneList)
    if (isGolaDrawers) golaLayout.channels.forEach((c) => drawerChannels.push(c))
    let drawerIdx = 0
    let zoneDoorIdx = 0
    // The cutlery tray goes in the top drawer, the waste bin in the bottom one.
    const lastDrawerIdx = positions.filter(p => p.type !== 'door').length - 1
    positions.forEach((p, i) => {
      if (p.type === 'door') {
        const dw = W / zoneDoorCount
        for (let k = 0; k < zoneDoorCount; k++) {
          zoneDoorIdx++
          doors.push(
            <DoorPanel key={`zd-${i}-${k}`}
              x={-W / 2 + dw * k + dw / 2} y={p.yCenter} D={D}
              doorW={dw} doorH={p.h}
              frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={frontMaterialCode} textureMap={textureMap}
              matProps={matProps} doorStyle={doorStyle}
              golaHex={golaHex} golaColor={golaColor}
              handlePosition={handlePosition}
              isWallCabinet={isWallCabinet}
              frontKey={`zd-${i}-${k}`} hinge={doorHinge(k, zoneDoorCount, hingeSide)}
              shapeRole={keyPrefix ? null : `door-${zoneDoorIdx}`}
            />
          )
        }
      } else {
        doors.push(
          <DoorPanel key={`zd-${i}`}
            x={0} y={p.yCenter} D={D}
            doorW={W} doorH={p.h}
            frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={frontMaterialCode} textureMap={textureMap}
            matProps={matProps} doorStyle={doorStyle}
            golaHex={golaHex} golaColor={golaColor}
            handlePosition="center"
            isWallCabinet={isWallCabinet}
            drawerIndex={drawerIdx}
            frontKey={`zd-${i}`} hinge="drawer"
            shapeRole={keyPrefix ? null : `drawer-front-${drawerIdx + 1}`}
            cutlery={!!inserts?.cutlery && drawerIdx === 0}
            wasteBin={!!inserts?.wasteBin && drawerIdx === lastDrawerIdx && !(inserts?.cutlery && drawerIdx === 0)}
          />
        )
        drawerIdx++
      }
    })
  } else if (pullOut && pullOut.mount === 'front' && !isWallCabinet && !isTall && !isBlind) {
    // One front on the pull-out's runners: it slides out with the baskets.
    const yOff = effectiveDoorStyle === 'Gola' ? -GOLA_RECESS / 2 : 0
    doors.push(
      <DoorPanel key="pull" x={0} y={yOff} D={D}
        doorW={W} doorH={doorH}
        frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={frontMaterialCode} textureMap={textureMap}
        matProps={matProps} doorStyle={doorStyle}
        golaHex={golaHex} golaColor={golaColor}
        handlePosition={handlePosition || 'top'}
        isWallCabinet={isWallCabinet}
        frontKey="pull" hinge="drawer"
        renderInside={() => (
          <group position={[0, -(H / 2 + yOff), 0]}>
            <PullOutAssembly W={W} H={H} D={D} bottle={pullOut.bottle} tiers={pullOut.tiers} onFront />
          </group>
        )} />
    )
  } else if (lift && isWallCabinet && !isTall) {
    doors.push(
      <LiftFronts key="lift" subtype={lift.subtype} split={lift.split ?? 0.5} W={W} H={doorH} D={D}
        panel={{ frontColor, frontMaterial, frontMaterialCode, textureMap, matProps, doorStyle, golaHex, golaColor, isWallCabinet }} />
    )
  } else if (niche) {
    // Appliance Niche (formulaEngine.js nicheDoorHeights): a door on the carcass
    // bottom and one ending 3mm under the top, the opening between them. Each
    // slot gets DoorPanel's 2mm reveal back so the panels cut to the BOM sizes.
    const lowerH = niche.lower / 1000 + 0.004
    const upperH = niche.upper / 1000 + 0.004
    const upperTop = H - 0.003 + 0.002
    ;[['lo', -H / 2 - 0.002 + lowerH / 2, lowerH, 'top'], ['up', -H / 2 + upperTop - upperH / 2, upperH, 'bottom']].forEach(([key, y, h, pull], i) => {
      doors.push(
        <DoorPanel key={key} x={0} y={y} D={D}
          doorW={W} doorH={h}
          frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={frontMaterialCode} textureMap={textureMap}
          matProps={matProps} doorStyle={doorStyle}
          golaHex={golaHex} golaColor={golaColor}
          handlePosition={pull} isWallCabinet={isWallCabinet} drawerIndex={i}
          // Gola has no channel here: the opening itself is the finger pull.
          hideHandle={doorStyle === 'Gola'}
          frontKey={key} hinge={doorHinge(0, 1, hingeSide)} />
      )
    })
  } else if (isTall && splitEnabled) {
    // Tall units: lower + upper door split at base-cabinet-top level (all styles). Excludes broom/linen units, which use one continuous door.
    const isGolaTall = effectiveDoorStyle === 'Gola'
    const baseH = cabinetBaseHeight({ baseHeight }) / 1000
    const GAP = 0.003
    const yChan = baseH - H / 2
    const lowerH = isGolaTall ? baseH - GOLA_FRONT_DROP - GAP : baseH - GAP
    const upperH = H - baseH - GAP
    if (isGolaTall) drawerChannels.push({ y: yChan })
    for (let i = 0; i < numDoors; i++) {
      const xOff = -W / 2 + doorW * i + doorW / 2
      doors.push(
        <DoorPanel key={`lo-${i}`} x={xOff} y={-H / 2 + lowerH / 2} D={D}
          doorW={doorW} doorH={lowerH}
          frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={frontMaterialCode} textureMap={textureMap}
          matProps={matProps} doorStyle={doorStyle}
          golaHex={golaHex} golaColor={golaColor}
          handlePosition="top" isWallCabinet={isWallCabinet}
          frontKey={`lo-${i}`} hinge={doorHinge(i, numDoors, hingeSide)} />
      )
      doors.push(
        <DoorPanel key={`up-${i}`} x={xOff} y={yChan + upperH / 2} D={D}
          doorW={doorW} doorH={upperH}
          frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={frontMaterialCode} textureMap={textureMap}
          matProps={matProps} doorStyle={doorStyle}
          golaHex={golaHex} golaColor={golaColor}
          handlePosition="bottom" isWallCabinet={isWallCabinet} drawerIndex={i}
          frontKey={`up-${i}`} hinge={doorHinge(i, numDoors, hingeSide)} />
      )
    }
  } else {
    for (let i = 0; i < numDoors; i++) {
      const xOff = isBlind
        ? (blindSide === 'left' ? (W / 2 - doorW / 2) : (-W / 2 + doorW / 2))
        : (-W / 2 + doorW * i + doorW / 2)
      const yOff = effectiveDoorStyle === 'Gola' ? -GOLA_RECESS / 2 : 0
      doors.push(
        <DoorPanel key={i}
          x={xOff} y={yOff} D={D}
          doorW={doorW} doorH={doorH}
          frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={frontMaterialCode} textureMap={textureMap}
          matProps={matProps} doorStyle={doorStyle}
          golaHex={golaHex} golaColor={golaColor}
          handlePosition={handlePosition || 'bottom'}
          isWallCabinet={isWallCabinet}
          frontKey={`${keyPrefix}d-${i}`}
          openAngle={openAngle}
          // Door-mounted waste bin: on the (left) first door of a base cabinet.
          wasteBin={!!inserts?.wasteBin && i === 0 && !isBlind && !isWallCabinet && !isTall}
          cabW={W}
          // A blind door hinges on the stile beside the blind panel.
          hinge={isBlind ? (blindSide === 'left' ? 'left' : 'right') : doorHinge(i, numDoors, hingeSide)}
          shapeRole={keyPrefix ? null : `door-${i + 1}`}
        />
      )
    }
    if (isBlind) {
      // Fixed 150mm fascia panel starting 3mm from the door's edge and extending toward the
      // hidden section — covers just the visible sliver next to the door, same plane, matching
      // front material; the rest of the blind section stays bare (it's fully hidden behind the
      // neighboring cabinet, so it doesn't need a finished front).
      const FASCIA_W = BLIND_FILLER_WIDTH / 1000
      const FASCIA_GAP = 0.003
      const doorEdgeX = blindSide === 'left' ? (W / 2 - doorW) : (-W / 2 + doorW)
      const blindXOff = blindSide === 'left'
        ? (doorEdgeX - FASCIA_GAP - FASCIA_W / 2)
        : (doorEdgeX + FASCIA_GAP + FASCIA_W / 2)
      const blindWidth = FASCIA_W
      doors.push(
        <DoorPanel key="blind-fascia"
          x={blindXOff} y={effectiveDoorStyle === 'Gola' ? -GOLA_RECESS / 2 : 0} D={D}
          doorW={blindWidth} doorH={doorH}
          frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={frontMaterialCode} textureMap={textureMap}
          matProps={matProps} doorStyle={doorStyle}
          golaHex={golaHex} golaColor={golaColor}
          handlePosition={handlePosition || 'bottom'}
          isWallCabinet={isWallCabinet}
          hideHandle
        />
      )
    }
  }

  return (
    <>
      {doors}
      {effectiveDoorStyle === 'Gola' && !isWallCabinet && !isTall && (
        <group position={[0, H / 2, 0]}>
          <GolaProfile W={W} D={D} golaHex={golaHex} golaColor={golaColor} />
        </group>
      )}
      {drawerChannels.map((c, i) => (
        <CDrawerChannel key={`ch-${i}`} W={W} D={D} y={c.y} golaHex={golaHex} />
      ))}
    </>
  )
}

// Renders one backsplash segment as a textured panel, using the exact same
// material/texture-mapping approach as Countertop so they match visually.
// Bottom edge is anchored at the countertop's top surface (leg height + cabinet
// carcass height + countertop thickness) for the cabinet it's attached to;
// height extends upward from there toward the ceiling.
// Mirrors RoomCanvas.jsx's getCabinetEdgePx, but in real-world meters instead of
// scaled px -- kept as a hand-synced twin rather than shared, since the 2D canvas
// and 3D scene run on different unit systems. A backsplash segment has no
// standalone position of its own: it's anchored to a cabinet edge (cabinetId +
// side), so moving/rotating that cabinet carries the backsplash along with it.
function cabinetEdgeM(cab, side) {
  const cx = cab.x + cab.width / 2, cy = cab.y + cab.depth / 2
  const rad = ((cab.rotation || 0) * Math.PI) / 180
  const cos = Math.cos(rad), sin = Math.sin(rad)
  const rot = (px, py) => {
    const dx = px - cx, dy = py - cy
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }
  }
  let p1mm, p2mm
  if (side === 'top') { p1mm = { x: cab.x, y: cab.y }; p2mm = { x: cab.x + cab.width, y: cab.y } }
  else if (side === 'bottom') { p1mm = { x: cab.x, y: cab.y + cab.depth }; p2mm = { x: cab.x + cab.width, y: cab.y + cab.depth } }
  else if (side === 'left') { p1mm = { x: cab.x, y: cab.y }; p2mm = { x: cab.x, y: cab.y + cab.depth } }
  else { p1mm = { x: cab.x + cab.width, y: cab.y }; p2mm = { x: cab.x + cab.width, y: cab.y + cab.depth } }
  const p1 = rot(p1mm.x, p1mm.y), p2 = rot(p2mm.x, p2mm.y)
  return { x1: p1.x / 1000, y1: p1.y / 1000, x2: p2.x / 1000, y2: p2.y / 1000 }
}

// Trims the full cabinet edge down to the segment's own length (if shorter),
// anchored at whichever end `fixedEnd` names -- matching resolveBacksplashSegmentPx
// in RoomCanvas.jsx so the 2D line and this 3D slab always agree.
function resolveBacksplashSegmentM(cab, seg) {
  const full = cabinetEdgeM(cab, seg.side)
  const fullLen = Math.hypot(full.x2 - full.x1, full.y2 - full.y1)
  if (fullLen < 1e-6) return full
  const len = Math.min(seg.length != null ? seg.length / 1000 : fullLen, fullLen)
  const ux = (full.x2 - full.x1) / fullLen, uy = (full.y2 - full.y1) / fullLen
  if ((seg.fixedEnd || 'start') === 'end') {
    return { x1: full.x2 - ux * len, y1: full.y2 - uy * len, x2: full.x2, y2: full.y2 }
  }
  return { x1: full.x1, y1: full.y1, x2: full.x1 + ux * len, y2: full.y1 + uy * len }
}

function Backsplash3D({ seg, cabinets, countertopMat, countertopThickness, backsplashHeightDefault, backsplashThicknessMm, textureMap = {} }) {
  const cab = cabinets.find(c => c.id === seg.cabinetId)
  if (!cab) return null

  const legHmm = isFloating(cab) ? Number(cab.elevation) || 0 : legHeightFor(cab)
  const legH = legHmm / 1000
  const H = cab.height / 1000
  const ctThickness = countertopThickness / 1000
  const bottomY = legH + H + ctThickness

  const heightM = (seg.height ?? backsplashHeightDefault) / 1000
  const thicknessM = backsplashThicknessMm / 1000

  const edge = resolveBacksplashSegmentM(cab, seg)
  const x1 = edge.x1, z1 = edge.y1
  const x2 = edge.x2, z2 = edge.y2
  const dx = x2 - x1, dz = z2 - z1
  const lengthM = Math.hypot(dx, dz)
  if (lengthM < 0.001) return null
  const angle = Math.atan2(-dz, dx)
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2
  const cy = bottomY + heightM / 2

  const mat = countertopMat || { color: '#e8e2da', roughness: 0.18, metalness: 0.02 }
  const texEntry = textureMap[mat.code || mat.id]
  const imageUrl = texEntry?.texture_image || mat.textureUrl || null
  const physW = (texEntry?.texture_physical_width_mm || mat.physical_width_mm || 600) / 1000
  const physH = (texEntry?.texture_physical_height_mm || mat.physical_height_mm || 600) / 1000
  const hasPhoto = Boolean(imageUrl)
  const matProps = hasPhoto
    ? { roughness: mat.roughness ?? 0.3, metalness: mat.metalness ?? 0, clearcoat: 0.05, clearcoatRoughness: 0.4 }
    : { roughness: mat.roughness, metalness: mat.metalness, clearcoat: 0.5, clearcoatRoughness: 0.08 }

  return (
    <group position={[cx, cy, cz]} rotation={[0, angle, 0]}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[lengthM, heightM, thicknessM]} />
        {imageUrl ? (
          <PhotoPanelMaterial imageUrl={imageUrl} color={mat.color} matProps={matProps} envMapIntensity={0.6}
            repeatU={lengthM / physW} repeatV={heightM / physH} />
        ) : (
          <meshPhysicalMaterial color={mat.color} roughness={mat.roughness} metalness={mat.metalness}
            clearcoat={0.5} clearcoatRoughness={0.08} envMapIntensity={0.8} reflectivity={0.45} />
        )}
      </mesh>
    </group>
  )
}

// A basin built by extruding a rectangle-with-a-rectangular-hole shape downward
// — the same technique already used elsewhere in this file (NotchedSidePanel) for
// milled cabinet notches, so it's a proven-working approach in this codebase.
// This produces the 4 walls as ONE continuous connected mesh (a hollow frame),
// unlike the earlier attempt with 4 separate thin panels which never rendered
// correctly for reasons that weren't identifiable from screenshots alone.
function sinkFinishProps(color = '#3a3a3a', roughness = 0.35, metalness = 0.85) {
  if (metalness >= 0.5) {
    return { color, metalness: 1, roughness: Math.min(roughness, 0.26), clearcoat: 0, clearcoatRoughness: 0, envMapIntensity: 1.6 }
  }
  return { color, metalness: 0, roughness: Math.min(roughness, 0.3), clearcoat: 1, clearcoatRoughness: roughness > 0.5 ? 0.22 : 0.05, envMapIntensity: 1.2 }
}

function shadeSinkWalls(geom, depth) {
  const pos = geom.attributes.position
  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, pos.getZ(i) / depth))
    const v = 1 - 0.5 * Math.pow(t, 1.4)
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = v
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geom
}

function shadeSinkFloor(geom, w, d) {
  const pos = geom.attributes.position
  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const ex = 1 - Math.abs(pos.getX(i)) / (w / 2)
    const ez = 1 - Math.abs(pos.getZ(i)) / (d / 2)
    const edge = Math.min(1, Math.min(ex * w, ez * d) / 0.06)
    const v = 0.5 + 0.12 * edge
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = v
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geom
}

function SinkBasin({ w, d, depth = 0.18, color = '#3a3a3a', roughness = 0.35, metalness = 0.85 }) {
  const wallT = 0.006
  const geom = useMemo(() => {
    const shape = new THREE.Shape()
    shape.moveTo(-w / 2, -d / 2)
    shape.lineTo(w / 2, -d / 2)
    shape.lineTo(w / 2, d / 2)
    shape.lineTo(-w / 2, d / 2)
    shape.closePath()

    const hw = w / 2 - wallT, hd = d / 2 - wallT
    const hole = new THREE.Path()
    hole.moveTo(-hw, -hd)
    hole.lineTo(hw, -hd)
    hole.lineTo(hw, hd)
    hole.lineTo(-hw, hd)
    hole.closePath()
    shape.holes.push(hole)

    return shadeSinkWalls(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 4 }), depth)
  }, [w, d, depth])
  const floorW = Math.max(0.02, w - wallT * 2)
  const floorD = Math.max(0.02, d - wallT * 2)
  const floorGeom = useMemo(() => shadeSinkFloor(new THREE.BoxGeometry(floorW, wallT, floorD, 6, 1, 6), floorW, floorD), [floorW, floorD])
  useEffect(() => () => { geom.dispose(); floorGeom.dispose() }, [geom, floorGeom])
  const finish = sinkFinishProps(color ?? undefined, roughness ?? undefined, metalness ?? undefined)

  return (
    <group>
      <mesh geometry={geom} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial {...finish} vertexColors side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={floorGeom} position={[0, -depth + wallT / 2, 0]} receiveShadow castShadow>
        <meshPhysicalMaterial {...finish} vertexColors />
      </mesh>
      <mesh position={[0, -depth + wallT + 0.002, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.018, 0.018, 0.004, 16]} />
        <meshPhysicalMaterial color="#1a1a1a" metalness={0.9} roughness={0.3} />
      </mesh>
    </group>
  )
}

// L-shaped faucet: vertical riser, then a horizontal arm reaching forward over
// the basin, then a short downward spout — all straight right-angle segments so
// they connect precisely without needing curve-fitting a torus arc by eye.
function SinkFaucet({ position = [0, 0, 0] }) {
  const riserH = 0.20
  const armLen = 0.10
  const spoutH = 0.08
  const mat = <meshPhysicalMaterial color="#c0c0c0" metalness={0.95} roughness={0.05} envMapIntensity={3} />
  return (
    <group position={position}>
      <mesh position={[0, riserH / 2, 0]} castShadow>
        <cylinderGeometry args={[0.010, 0.010, riserH, 12]} />
        {mat}
      </mesh>
      <mesh position={[0, riserH, armLen / 2]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.009, 0.009, armLen, 12]} />
        {mat}
      </mesh>
      <mesh position={[0, riserH - spoutH / 2, armLen]} castShadow>
        <cylinderGeometry args={[0.008, 0.008, spoutH, 12]} />
        {mat}
      </mesh>
    </group>
  )
}

const WORKTOP_UV_VERTEX = `#include <uv_vertex>
#ifdef USE_MAP
  vec3 wtWp = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  vec3 wtAx = normalize( modelMatrix[0].xyz );
  vec3 wtAy = normalize( modelMatrix[1].xyz );
  vec3 wtAz = normalize( modelMatrix[2].xyz );
  vec3 wtN = abs( normal );
  vec2 wtUv = ( wtN.y >= wtN.x && wtN.y >= wtN.z )
    ? vec2( dot( wtWp, wtAx ), -dot( wtWp, wtAz ) )
    : ( wtN.z >= wtN.x ? vec2( dot( wtWp, wtAx ), dot( wtWp, wtAy ) ) : vec2( dot( wtWp, wtAz ), dot( wtWp, wtAy ) ) );
  vMapUv = ( mapTransform * vec3( wtUv, 1.0 ) ).xy;
#endif`

function worktopSlabGeometry(w, T, d, r) {
  const shape = new THREE.Shape()
  shape.moveTo(-d / 2, -T / 2)
  shape.lineTo(d / 2, -T / 2)
  shape.lineTo(d / 2, T / 2 - r)
  shape.absarc(d / 2 - r, T / 2 - r, r, 0, Math.PI / 2, false)
  shape.lineTo(-d / 2, T / 2)
  shape.lineTo(-d / 2, -T / 2)
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false, curveSegments: 4 })
  geo.rotateY(-Math.PI / 2)
  geo.translate(w / 2, 0, 0)
  return geo
}

function worktopUvPatch(shader) {
  shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', WORKTOP_UV_VERTEX)
}

function worktopProgramKey() {
  return 'worktop-world-uv'
}

function WorktopPhotoMaterial({ imageUrl, physW, physH, matProps, envMapIntensity }) {
  const { gl } = useThree()
  const texture = useLoader(THREE.TextureLoader, imageUrl)
  const maxPx = useContext(TextureLimitContext)
  const texKey = `worktopTex|${maxPx}|${imageUrl}|${physW}|${physH}`
  const map = useSharedTexture(texture, gl, texKey, { repeatU: 1 / physW, repeatV: 1 / physH, maxPx })
  const { roughness, metalness, clearcoat, clearcoatRoughness } = matProps
  const material = useShared(`worktopMat|${texKey}|${roughness}|${metalness}|${clearcoat}|${clearcoatRoughness}|${envMapIntensity}`, () => {
    const m = new THREE.MeshPhysicalMaterial(definedProps({ map, roughness, metalness, clearcoat, clearcoatRoughness, envMapIntensity }))
    m.onBeforeCompile = worktopUvPatch
    m.customProgramCacheKey = worktopProgramKey
    return m
  }, [map])
  return <primitive object={material} attach="material" dispose={null} />
}

function worktopPolyGeometry(points, T, r) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)))
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, T - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 1, curveSegments: 4 })
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, r, 0)
  return geo
}

function WorktopPolySlab({ points, T, radius, children }) {
  const geometry = useMemo(() => worktopPolyGeometry(points, T, radius), [points, T, radius])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      {children}
    </mesh>
  )
}

function WorktopSlab({ w, T, d, radius, position, children }) {
  const geometry = useMemo(() => worktopSlabGeometry(w, T, d, radius), [w, T, d, radius])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} position={position} castShadow receiveShadow>
      {children}
    </mesh>
  )
}

function Countertop({ W, D, material, thickness = 0.030, sinkType = null, sinkColorHex, sinkRoughness, sinkMetalness, sinkBowlSide = 'left', textureMap = {}, overhang = CT_OVERHANG_DEFAULTS, outline = null }) {
  const mat = material || { color: '#e8e2da', roughness: 0.18, metalness: 0.02 }
  const T = thickness
  const oF = (overhang.front ?? CT_OVERHANG_DEFAULTS.front) / 1000
  const oB = (overhang.back ?? CT_OVERHANG_DEFAULTS.back) / 1000
  const oL = (overhang.left ?? CT_OVERHANG_DEFAULTS.left) / 1000
  const oR = (overhang.right ?? CT_OVERHANG_DEFAULTS.right) / 1000
  const totalW = W + oL + oR
  const totalD = D + oF + oB
  const xOffset = (oR - oL) / 2
  const zOffset = (oF - oB) / 2
  const EDGE_RADIUS = 0.002 // 2mm eased edge on all top edges — realistic fabricated-stone finish

  const texEntry = textureMap[mat.code || mat.id]
  const imageUrl = texEntry?.texture_image || mat.textureUrl || null

  const physW = (texEntry?.texture_physical_width_mm  || mat.physical_width_mm  || 600) / 1000
  const physH = (texEntry?.texture_physical_height_mm || mat.physical_height_mm || 600) / 1000

  const hasPhoto = Boolean(imageUrl)
  const liveRoughness = texEntry?.roughness ?? mat.roughness ?? 0.3
  const liveMetalness = texEntry?.metalness ?? mat.metalness ?? 0
  const isGloss = (texEntry?.finish || mat.finish) === 'gloss'
  const ctMatProps = hasPhoto
    ? isGloss
      ? { roughness: Math.min(liveRoughness, 0.15), metalness: liveMetalness, clearcoat: 1, clearcoatRoughness: 0.04 }
      : { roughness: liveRoughness, metalness: liveMetalness, clearcoat: 0.05, clearcoatRoughness: 0.4 }
    : { roughness: mat.roughness, metalness: mat.metalness, clearcoat: 0.5, clearcoatRoughness: 0.08 }
  const envInt = hasPhoto ? (isGloss ? 1.0 : 0.6) : 0.8

  const matNode = imageUrl ? (
    <WorktopPhotoMaterial imageUrl={imageUrl} physW={physW} physH={physH} matProps={ctMatProps} envMapIntensity={envInt} />
  ) : (
    <meshPhysicalMaterial color={mat.color} roughness={mat.roughness} metalness={mat.metalness}
      clearcoat={0.5} clearcoatRoughness={0.08} envMapIntensity={0.8} reflectivity={0.45} />
  )

  const slab = (w, d, pos, idx = 0) => (
    <WorktopSlab key={idx} w={w} T={T} d={d} radius={EDGE_RADIUS} position={pos}>
      {matNode}
    </WorktopSlab>
  )

  if (outline) {
    return <WorktopPolySlab points={outline} T={T} radius={EDGE_RADIUS}>{matNode}</WorktopPolySlab>
  }

  if (!sinkType) {
    return slab(totalW, totalD, [xOffset, T / 2, zOffset])
  }

  const cutW = W - 0.100
  const cutD = 0.500
  const cx = -xOffset
  const cz = 0.020 - zOffset
  const leftW = Math.max(0.001, cx - cutW / 2 + totalW / 2)
  const rightW = Math.max(0.001, totalW / 2 - (cx + cutW / 2))
  const frontD = Math.max(0.001, totalD / 2 - (cz + cutD / 2))
  const backD = Math.max(0.001, (cz - cutD / 2) + totalD / 2)
  const leftX = -totalW / 2 + leftW / 2
  const rightX = totalW / 2 - rightW / 2
  const frontZ = cz + cutD / 2 + frontD / 2
  const backZ = cz - cutD / 2 - backD / 2
  const faucetZ = cz - (cutD / 2 + 0.015)

  const dividerW = 0.04
  const mainLeft = sinkBowlSide !== 'right'
  const sgn = mainLeft ? 1 : -1
  const bowls = []
  const dividers = []
  let drainer = null
  if (sinkType === 'double') {
    const bw = (cutW - dividerW) / 2
    bowls.push({ x: -(bw / 2 + dividerW / 2), w: bw, depth: 0.18 }, { x: bw / 2 + dividerW / 2, w: bw, depth: 0.18 })
    dividers.push(0)
  } else if (sinkType === 'one_half') {
    const bigW = (cutW - dividerW) * 0.62
    const smallW = cutW - dividerW - bigW
    bowls.push({ x: sgn * (-cutW / 2 + bigW / 2), w: bigW, depth: 0.18 }, { x: sgn * (cutW / 2 - smallW / 2), w: smallW, depth: 0.13 })
    dividers.push(sgn * (-cutW / 2 + bigW + dividerW / 2))
  } else if (sinkType === 'single_drainer') {
    const bw = Math.min(cutW * 0.55, 0.45)
    const dw = cutW - bw
    bowls.push({ x: sgn * (-cutW / 2 + bw / 2), w: bw, depth: 0.18 })
    drainer = { x: sgn * (cutW / 2 - dw / 2), w: dw }
  } else {
    bowls.push({ x: 0, w: cutW, depth: 0.18 })
  }
  const faucetX = sinkType === 'double' ? 0 : bowls[0].x
  const sinkMat = (
    <meshPhysicalMaterial {...sinkFinishProps(sinkColorHex || undefined, sinkRoughness ?? undefined, sinkMetalness ?? undefined)} />
  )

  return (
    <group position={[xOffset, T / 2, zOffset]}>
      {slab(leftW, totalD, [leftX, 0, 0], 0)}
      {slab(rightW, totalD, [rightX, 0, 0], 1)}
      {slab(cutW, frontD, [cx, 0, frontZ], 2)}
      {slab(cutW, backD, [cx, 0, backZ], 3)}
      {dividers.map((dx, i) => slab(dividerW, cutD, [cx + dx, 0, cz], 4 + i))}
      {bowls.map((b, i) => (
        <group key={'bowl' + i} position={[cx + b.x, T / 2, cz]}>
          <SinkBasin w={b.w - 0.001} d={cutD - 0.001} depth={b.depth} color={sinkColorHex} roughness={sinkRoughness} metalness={sinkMetalness} />
        </group>
      ))}
      {drainer && (
        <group position={[cx + drainer.x, T / 2, cz]}>
          <mesh position={[0, -0.001, 0]} castShadow receiveShadow>
            <boxGeometry args={[drainer.w - 0.001, 0.006, cutD - 0.001]} />
            {sinkMat}
          </mesh>
          {[-0.3, -0.15, 0, 0.15, 0.3].map(f => (
            <mesh key={f} position={[f * drainer.w, 0.0025, 0]} castShadow>
              <boxGeometry args={[0.008, 0.003, (cutD - 0.001) * 0.8]} />
              {sinkMat}
            </mesh>
          ))}
        </group>
      )}
      <SinkFaucet position={[cx + faucetX, T / 2, faucetZ]} />
    </group>
  )
}

// A glass door swings like any other door in open fronts mode; outside it the
// door renders as-is.
function GlassDoorOpening({ frontKey, hinge, doorW, frontZ, children }) {
  if (frontKey == null || hinge == null) return children
  return <OpeningFront frontKey={frontKey} hinge={hinge} doorW={doorW} frontZ={frontZ}>{children}</OpeningFront>
}

function GlassDoor({ W, H, D, numDoors, handlePosition, isWallCabinet, isTall = false, glassType = 'clear', doorStyle = 'Handle', frameColor = 'black', hingeSide = 'left' }) {
  const doorW = W / numDoors
  const GAP = 0.002
  const PROUD = 0.020
  const DOOR_T = 0.019
  const FRAME_T = 0.018
  const FRAME_W = 0.022
  const frontZ = D / 2 + PROUD
  const panelW = doorW - GAP * 2
  const isGola = doorStyle === 'Gola'
  const frameHex = GOLA_COLORS[frameColor] || GOLA_COLORS.black
  const isMetallic = frameColor === 'silver' || frameColor === 'champagne'
  const frameMatProps = {
    roughness: isMetallic ? 0.12 : 0.4,
    metalness: isMetallic ? 0.92 : 0.15,
    clearcoat: isMetallic ? 1.0 : 0.3,
    clearcoatRoughness: isMetallic ? 0.04 : 0.2,
    envMapIntensity: isMetallic ? 3.0 : 1.0,
  }
  // Gola glass doors extend 25mm below the carcass bottom (matching the same finger-pull
  // convention used for opaque Gola doors), achieved by growing the panel by 25mm and
  // shifting the whole door down by half that so the TOP stays aligned, only the bottom extends.
  const panelH = isGola ? (H - GAP * 2 + 0.025) : (H - GAP * 2)
  const doorGroupY = isGola ? -0.0125 : 0
  const pullY = -panelH / 2 + 0.01 + 0.006

  return (
    <>
      {Array.from({ length: numDoors }).map((_, i) => {
        const xOff = -W / 2 + doorW * i + doorW / 2
        return (
          <group key={i} position={[xOff, doorGroupY, 0]}>
            <GlassDoorOpening frontKey={`g-${i}`} hinge={doorHinge(i, numDoors, hingeSide)} doorW={doorW} frontZ={frontZ}>
            <mesh position={[0, panelH / 2 - FRAME_W / 2, frontZ - FRAME_T / 2]} castShadow>
              <boxGeometry args={[panelW, FRAME_W, FRAME_T]} />
              <meshPhysicalMaterial color={frameHex} roughness={frameMatProps.roughness} metalness={frameMatProps.metalness} clearcoat={frameMatProps.clearcoat} clearcoatRoughness={frameMatProps.clearcoatRoughness} envMapIntensity={frameMatProps.envMapIntensity} />
            </mesh>
            <mesh position={[0, -panelH / 2 + FRAME_W / 2, frontZ - FRAME_T / 2]} castShadow>
              <boxGeometry args={[panelW, FRAME_W, FRAME_T]} />
              <meshPhysicalMaterial color={frameHex} roughness={frameMatProps.roughness} metalness={frameMatProps.metalness} clearcoat={frameMatProps.clearcoat} clearcoatRoughness={frameMatProps.clearcoatRoughness} envMapIntensity={frameMatProps.envMapIntensity} />
            </mesh>
            <mesh position={[-panelW / 2 + FRAME_W / 2, 0, frontZ - FRAME_T / 2]} castShadow>
              <boxGeometry args={[FRAME_W, panelH, FRAME_T]} />
              <meshPhysicalMaterial color={frameHex} roughness={frameMatProps.roughness} metalness={frameMatProps.metalness} clearcoat={frameMatProps.clearcoat} clearcoatRoughness={frameMatProps.clearcoatRoughness} envMapIntensity={frameMatProps.envMapIntensity} />
            </mesh>
            <mesh position={[panelW / 2 - FRAME_W / 2, 0, frontZ - FRAME_T / 2]} castShadow>
              <boxGeometry args={[FRAME_W, panelH, FRAME_T]} />
              <meshPhysicalMaterial color={frameHex} roughness={frameMatProps.roughness} metalness={frameMatProps.metalness} clearcoat={frameMatProps.clearcoat} clearcoatRoughness={frameMatProps.clearcoatRoughness} envMapIntensity={frameMatProps.envMapIntensity} />
            </mesh>
            <mesh position={[0, 0, frontZ - DOOR_T / 2]}>
              <boxGeometry args={[panelW - FRAME_W * 2, panelH - FRAME_W * 2, 0.005]} />
              {glassType === 'black' ? (
                <meshPhysicalMaterial color="#0a0a0a" transparent opacity={0.88} roughness={0.05} metalness={0.0} transmission={0.1} thickness={0.3} envMapIntensity={1.6} reflectivity={0.95} />
              ) : (
                <meshPhysicalMaterial color="#141414" transparent opacity={0.18} roughness={0.02} metalness={0.0} transmission={0.92} thickness={0.3} envMapIntensity={1.6} reflectivity={0.9} />
              )}
            </mesh>
            {isWallCabinet && doorStyle === 'Handle' && (
              <mesh position={[0, pullY, frontZ + 0.002]}>
                <boxGeometry args={[panelW * 0.5, 0.010, 0.006]} />
                <meshStandardMaterial color="#111" roughness={1} />
              </mesh>
            )}
            </GlassDoorOpening>
          </group>
        )
      })}
      {isGola && !isWallCabinet && !isTall && (
        // Same aluminum L-profile channel piece an opaque Gola door's carcass
        // gets (see CabinetDoors' own GolaProfile) -- without it, a glass Gola
        // door was just a panel dropped 25mm with no actual channel/handle at
        // all, which looked like a mistake rather than a handleless pull.
        // Excluded for tall units same as CabinetDoors: tall Gola cabinets get
        // a mid-height C-channel at the base-cabinet-top split line instead of
        // a top L-profile, which this carcass doesn't attempt to replicate yet.
        <group position={[0, H / 2, 0]}>
          <GolaProfile W={W} D={D} golaHex={frameHex} golaColor={frameColor} />
        </group>
      )}
    </>
  )
}


const SKIRTING_PVC_COLORS = {
  pvc_black: '#1a1a1a',
  pvc_champagne: '#c8a96e',
  pvc_silver: '#c0c0c0',
}

// Shared color resolution for every skirting-board mesh (cabinet runs, corner
// joins, and side-panel fills) so the three never drift out of sync.
function skirtingColorProps(skirtingMaterial, countertopMat) {
  if (skirtingMaterial === 'match_countertop' && countertopMat) {
    return { color: countertopMat.color, roughness: countertopMat.roughness, metalness: countertopMat.metalness }
  }
  if (SKIRTING_PVC_COLORS[skirtingMaterial]) {
    return { color: SKIRTING_PVC_COLORS[skirtingMaterial], roughness: 0.3, metalness: 0.1 }
  }
  return { color: '#1a1a1a', roughness: 0.4, metalness: 0.0 }
}

function SkirtingCornerJoins({ cabinets, countertopMat }) {
  const skirtable = cabinets.filter(c => !isLShape(c) && (['base', 'vanity', 'corner', 'tall'].includes(c.category) || c.subtype === 'Side Panel') && (c.elevation || 0) === 0 && c.skirtingSides && c.skirtingSides.length > 0)
  const joins = detectCornerJoins(skirtable)
  return (
    <>
      {joins.map((j, i) => {
        const a = cabinets.find(c => c.id === j.aId), b = cabinets.find(c => c.id === j.bId)
        if (!a || !b) return null
        const matKey = a.skirtingMaterial || b.skirtingMaterial || 'match_countertop'
        const { color, roughness, metalness } = skirtingColorProps(matKey, countertopMat)
        const legHmm = legHeightFor(a)
        const legH = legHmm / 1000
        return (
          <mesh key={i} position={[j.x / 1000, legH / 2, j.y / 1000]} castShadow receiveShadow>
            <boxGeometry args={[0.05, legH, 0.05]} />
            <meshPhysicalMaterial color={color} roughness={roughness} metalness={metalness} />
          </mesh>
        )
      })}
    </>
  )
}

function SkirtingBoard({ sides, W, D, legH, skirtingMaterial, countertopMat }) {
  const T = 0.018
  const { color, roughness, metalness } = skirtingColorProps(skirtingMaterial, countertopMat)

  // Skirting sits at the leg line (same 25mm inset from the cabinet edge used for leg placement),
  // not flush with the outer cabinet face — matching real toe-kick clip installation.
  // Detecting a touching neighbor to extend into proved unreliable across rotations/corner
  // units/appliances, so instead the front/back board is simply always cut 20mm wider than
  // the cabinet on each side, overlapping into whatever sits next to it so the seam reads as
  // continuous regardless of exact adjacency. When this cabinet also has its own left/right
  // end panel selected (it's the exposed end of a run, not butted against a neighbor), that
  // side's overhang is cut back flush instead, since the end panel is what should terminate it.
  const legInset = 0.025
  const overhang = 0.02
  const frontBackInsetL = sides.includes('left') ? legInset : -overhang
  const frontBackInsetR = sides.includes('right') ? legInset : -overhang
  const frontBackWidth = W - frontBackInsetL - frontBackInsetR
  const frontBackOffsetX = (frontBackInsetR - frontBackInsetL) / 2

  const panels = []
  if (sides.includes('front')) {
    panels.push({ pos: [frontBackOffsetX, -legH / 2, D / 2 - legInset], size: [frontBackWidth, legH, T] })
  }
  if (sides.includes('back')) {
    panels.push({ pos: [frontBackOffsetX, -legH / 2, -D / 2 + legInset], size: [frontBackWidth, legH, T] })
  }
  if (sides.includes('left')) {
    panels.push({ pos: [-W / 2 + legInset, -legH / 2, 0], size: [T, legH, D - legInset * 2] })
  }
  if (sides.includes('right')) {
    panels.push({ pos: [W / 2 - legInset, -legH / 2, 0], size: [T, legH, D - legInset * 2] })
  }

  return (
    <>
      {panels.map((p, i) => (
        <mesh key={i} position={p.pos} castShadow receiveShadow>
          <boxGeometry args={p.size} />
          <meshPhysicalMaterial color={color} roughness={roughness} metalness={metalness} />
        </mesh>
      ))}
    </>
  )
}

// A side/end panel (base or tall) sits on top of the toe-kick line, not flush to the
// floor -- see the `lift` calc in SidePanelSlab -- leaving a gap the same height as a
// regular cabinet's legs. This fills that gap with a single board spanning the panel's
// full footprint (its width IS the skirting board's thickness, its depth the board's
// length), rather than the thin offset strip SkirtingBoard uses for a normal cabinet's
// much wider face.
function PanelSkirtingFill({ W, D, height, skirtingMaterial, countertopMat }) {
  const { color, roughness, metalness } = skirtingColorProps(skirtingMaterial, countertopMat)
  return (
    <mesh position={[0, height / 2, 0]} castShadow receiveShadow>
      <boxGeometry args={[W, height, D]} />
      <meshPhysicalMaterial color={color} roughness={roughness} metalness={metalness} />
    </mesh>
  )
}


// ---- Appliance visuals (fridge, oven, dishwasher, hood) — real look instead of generic cabinet doors ----
// Two-tone appliance finish: 'black' is a black body with chrome/silver hardware
// (knobs, handles, buttons), 'silver' is a stainless body with black hardware --
// the two combinations that keep hardware legible against the body, matching the
// two options real appliance ranges are actually sold in. Each appliance component
// below keeps its historical look as the default so existing designs don't shift
// colors on their own; `cab.applianceFinish` (set per-cabinet in the properties
// panel) overrides it.
const APPLIANCE_FINISHES = {
  black:  { body: '#2b2b2b', hardware: '#c9cccf', glass: '#111418' },
  silver: { body: '#d7dadd', hardware: '#232323', glass: '#111418' },
}
function applianceFinish(name) {
  return APPLIANCE_FINISHES[name] || APPLIANCE_FINISHES.black
}

function BuiltInHoodFront({ W, D, frontH, finish = 'silver' }) {
  const { body: metalColor, hardware } = applianceFinish(finish)
  const FT = 0.019
  const z = D / 2 + 0.001 + FT / 2
  const stripH = Math.max(0.01, frontH - 0.004)
  const filterW = Math.max(0.05, W - 0.04)
  const filterD = Math.max(0.05, D - 0.03)
  const buttonXs = [W / 2 - 0.04, W / 2 - 0.065, W / 2 - 0.09]
  return (
    <group>
      <mesh position={[0, frontH / 2, z]} castShadow receiveShadow>
        <boxGeometry args={[W - 0.004, stripH, FT]} />
        <meshPhysicalMaterial color={metalColor} metalness={0.8} roughness={0.25} envMapIntensity={1.3} />
      </mesh>
      <mesh position={[W / 2 - 0.065, frontH / 2, z + FT / 2 + 0.0004]}>
        <boxGeometry args={[0.09, Math.min(0.016, stripH * 0.5), 0.0008]} />
        <meshStandardMaterial color="#0d0d0d" roughness={0.3} />
      </mesh>
      {buttonXs.map((bx, i) => (
        <mesh key={i} position={[bx, frontH / 2, z + FT / 2 + 0.001]}>
          <boxGeometry args={[0.006, 0.004, 0.0008]} />
          <meshStandardMaterial color={hardware} emissive={i === 0 ? '#ffffff' : '#000000'} emissiveIntensity={i === 0 ? 0.6 : 0} />
        </mesh>
      ))}
      <group position={[0, -0.0015, -0.005]}>
        <mesh>
          <boxGeometry args={[filterW, 0.003, filterD]} />
          <meshStandardMaterial color="#2a2a2a" metalness={0.6} roughness={0.45} />
        </mesh>
        {Array.from({ length: 9 }).map((_, j) => (
          <mesh key={j} position={[0, -0.0018, (j - 4) * (filterD / 10)]}>
            <boxGeometry args={[filterW * 0.94, 0.0008, 0.003]} />
            <meshStandardMaterial color="#555555" metalness={0.7} roughness={0.35} />
          </mesh>
        ))}
        {[-W / 4, W / 4].map((lx, i) => (
          <mesh key={`l-${i}`} position={[lx, -0.0022, filterD / 2 - 0.02]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.001, 20]} />
            <meshStandardMaterial color="#fffbe8" emissive="#fff4d6" emissiveIntensity={0.9} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

function FridgeAppliance({ W, H, D, finish = 'silver' }) {
  const { body: bodyColor, hardware: handleColor } = applianceFinish(finish)
  const seamColor = '#9aa0a4'
  const doorSplitY = H * 0.62
  return (
    <group>
      <mesh position={[0, H / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[W, H, D]} />
        <meshPhysicalMaterial color={bodyColor} metalness={0.7} roughness={0.3} envMapIntensity={1.3} />
      </mesh>
      <mesh position={[0, doorSplitY, D / 2 + 0.001]}>
        <boxGeometry args={[W - 0.01, 0.004, 0.002]} />
        <meshBasicMaterial color={seamColor} />
      </mesh>
      <mesh position={[0, (doorSplitY + H) / 2, D / 2 + 0.001]}>
        <boxGeometry args={[0.004, H - doorSplitY - 0.01, 0.002]} />
        <meshBasicMaterial color={seamColor} />
      </mesh>
      {[-W * 0.08, W * 0.08].map((hx, i) => (
        <mesh key={i} position={[hx, (doorSplitY + H) / 2, D / 2 + 0.015]}>
          <boxGeometry args={[0.02, H - doorSplitY - 0.06, 0.02]} />
          <meshPhysicalMaterial color={handleColor} metalness={0.9} roughness={0.2} />
        </mesh>
      ))}
      <mesh position={[0, doorSplitY / 2 + 0.02, D / 2 + 0.015]}>
        <boxGeometry args={[W * 0.3, 0.02, 0.02]} />
        <meshPhysicalMaterial color={handleColor} metalness={0.9} roughness={0.2} />
      </mesh>
    </group>
  )
}

function FreestandingOvenAppliance({ W, H, D, finish = 'black' }) {
  const { body: bodyColor, hardware, glass: doorGlass } = applianceFinish(finish)
  return (
    <group>
      <mesh position={[0, H / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[W, H, D]} />
        <meshPhysicalMaterial color={bodyColor} metalness={0.5} roughness={0.35} envMapIntensity={1.2} />
      </mesh>
      <mesh position={[0, H - 0.035, D / 2 + 0.001]}>
        <boxGeometry args={[W - 0.02, 0.05, 0.002]} />
        <meshPhysicalMaterial color={hardware} metalness={0.6} roughness={0.3} />
      </mesh>
      {[-0.15, -0.05, 0.05, 0.15].map((kx, i) => (
        <mesh key={i} position={[W * kx, H - 0.035, D / 2 + 0.008]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 0.01, 12]} />
          <meshPhysicalMaterial color={hardware} metalness={0.8} roughness={0.2} />
        </mesh>
      ))}
      <mesh position={[0, H * 0.35, D / 2 + 0.001]}>
        <boxGeometry args={[W - 0.06, H * 0.42, 0.002]} />
        <meshPhysicalMaterial color={doorGlass} metalness={0.3} roughness={0.15} />
      </mesh>
      <mesh position={[0, H * 0.35 + H * 0.21 + 0.01, D / 2 + 0.02]}>
        <boxGeometry args={[W * 0.75, 0.02, 0.025]} />
        <meshPhysicalMaterial color={hardware} metalness={0.85} roughness={0.2} />
      </mesh>
      <mesh position={[0, H + 0.005, 0]}>
        <boxGeometry args={[W, 0.01, D]} />
        <meshPhysicalMaterial color="#111" metalness={0.3} roughness={0.15} />
      </mesh>
      {[[-W * 0.22, -D * 0.18], [W * 0.22, -D * 0.18], [-W * 0.22, D * 0.18], [W * 0.22, D * 0.18]].map(([bx, bz], i) => (
        <mesh key={i} position={[bx, H + 0.011, bz]} rotation={[-Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.035, 0.004, 8, 24]} />
          <meshPhysicalMaterial color="#2a2a2a" metalness={0.4} roughness={0.3} />
        </mesh>
      ))}
    </group>
  )
}

function OvenTowerAppliance({ W, H, D, isDouble, shelves = { lower: 0, upper: 0 }, baseHeight, columns = 1, frontColor, frontMaterial, frontMaterialCode, textureMap = {}, carcassColor, carcassMaterial, carcassMatProps, hingeSide = 'left', finish = 'black' }) {
  const { body: bodyColor, hardware, glass: doorGlass } = applianceFinish(finish)
  const { shownKeys } = useContext(CabinetFrontsContext)
  const showInterior = shownKeys.length > 0
  const matProps = getMaterialProps(frontMaterial)
  const edgeGap = 0.003
  const ovenW = W - edgeGap * 2
  const ovenH = 0.595
  const baseH = cabinetBaseHeight({ baseHeight }) / 1000
  const stripT = 0.018
  const doorZ0 = D / 2 + stripT + 0.002
  const doorZ1 = D / 2 + stripT + 0.0335
  const doorZ2 = D / 2 + stripT + 0.037
  const ovenBottom = isDouble ? DOUBLE_OVEN_BOTTOM / 1000 : baseH
  const ovenTop = ovenBottom + ovenH * (isDouble ? 2 : 1)
  const front = { D, frontColor, frontMaterial, frontMaterialCode, textureMap, matProps, isWallCabinet: false, doorStyle: 'Push', hideHandle: true }

  const splitDoors = (key, h, cy) => {
    if (h <= 0.01) return null
    const count = Math.max(1, columns)
    const slot = W / count
    return Array.from({ length: count }, (_, i) => (
      <DoorPanel key={`${key}-${i}`} {...front}
        x={count === 1 ? 0 : -W / 2 + slot * (i + 0.5)} y={cy}
        doorW={(count === 1 ? ovenW : slot - edgeGap) + 0.004} doorH={h}
        frontKey={`ot-${key}-${i}`} hinge={doorHinge(i, count, hingeSide)} />
    ))
  }

  const ovenDoor = (key, cy, bandH) => ([
    <mesh key={key + '-body'} position={[0, cy, doorZ0]} castShadow>
      <boxGeometry args={[ovenW, bandH, 0.03]} />
      <meshPhysicalMaterial color={bodyColor} metalness={0.5} roughness={0.35} envMapIntensity={1.2} />
    </mesh>,
    <mesh key={key + '-glass'} position={[0, cy, doorZ1]}>
      <boxGeometry args={[ovenW - 0.06, bandH - 0.06, 0.002]} />
      <meshPhysicalMaterial color={doorGlass} metalness={0.3} roughness={0.15} />
    </mesh>,
    <mesh key={key + '-handle'} position={[0, cy, doorZ2]}>
      <boxGeometry args={[ovenW * 0.75, 0.02, 0.025]} />
      <meshPhysicalMaterial color={hardware} metalness={0.85} roughness={0.2} />
    </mesh>,
  ])

  const carcassProps = { color: carcassColor, materialName: carcassMaterial, matProps: carcassMatProps }
  const body = showInterior ? (
    <>
      {ovenBottom > 0.04 && <HollowGlassCarcass W={W} H={ovenBottom} D={D} {...carcassProps} shelfCount={shelves.lower} />}
      <SmartBox args={[W, ovenTop - ovenBottom, D]} position={[0, (ovenBottom + ovenTop) / 2, 0]} castShadow receiveShadow
        {...carcassProps} envMapIntensity={1.0} radius={0.001} />
      {H - ovenTop > 0.04 && (
        <group position={[0, ovenTop, 0]}>
          <HollowGlassCarcass W={W} H={H - ovenTop} D={D} {...carcassProps} shelfCount={shelves.upper} />
        </group>
      )}
    </>
  ) : (
    <SmartBox args={[W, H, D]} position={[0, H / 2, 0]} castShadow receiveShadow
      {...carcassProps} envMapIntensity={1.0} radius={0.001} />
  )

  return (
    <group>
      {body}
      {splitDoors('top', H - ovenTop, (ovenTop + H) / 2)}
      {splitDoors('bottom', ovenBottom, ovenBottom / 2)}
      {isDouble ? (
        <>
          {ovenDoor('door1', ovenBottom + ovenH * 1.5, ovenH)}
          {ovenDoor('door2', ovenBottom + ovenH / 2, ovenH)}
        </>
      ) : ovenDoor('door', ovenBottom + ovenH / 2, ovenH)}
    </group>
  )
}

function OvenMicroTowerAppliance({ cab, W, H, D, frontColor, frontMaterial, frontMaterialCode, textureMap = {}, carcassColor, carcassMaterial, carcassMatProps, doorStyle, handlePosition, finish = 'black' }) {
  const { body: bodyColor, hardware, glass: doorGlass } = applianceFinish(finish)
  const spec = ovenMicroTowerSpec(cab)
  const m = (mm) => mm / 1000
  const matProps = getMaterialProps(frontMaterial)
  const frontZ = D / 2 + 0.020
  const front = { D, frontColor, frontMaterial, frontMaterialCode, textureMap, matProps, isWallCabinet: false }

  const drawerH = m(spec.drawerH)
  const grillH = m(spec.grillH)
  const ovenBottom = m(spec.ovenBottom)
  const ovenH = m(spec.ovenH)
  const microBottom = m(spec.microBottom)
  const microTop = m(spec.microTop)
  const microClear = m(spec.microClearH)
  const microW = m(spec.microW)
  const sideW = m(spec.sideW)
  const upperH = m(spec.upperH)
  const applianceW = W - 0.006

  const slots = Math.max(2, Math.floor((grillH - 0.012) / 0.008))
  const ovenCy = ovenBottom + ovenH / 2
  const microCy = microBottom + 0.018 + microClear / 2
  const microFaceW = microW - 0.006
  const microFaceH = Math.max(0.05, microClear - 0.004)
  const windowW = microFaceW * 0.66
  const T = 0.018
  const solidH = microTop - T
  const hollowH = H - solidH

  return (
    <group>
      <SmartBox args={[W, solidH, D]} position={[0, solidH / 2, 0]} castShadow receiveShadow
        color={carcassColor} materialName={carcassMaterial} matProps={carcassMatProps} envMapIntensity={1.0} radius={0.001} />
      <group position={[0, solidH, 0]}>
        <HollowGlassCarcass W={W} H={hollowH} D={D} color={carcassColor} materialName={carcassMaterial} matProps={carcassMatProps} shelfCount={shelfCountFor(cab)} />
      </group>

      <DoorPanel {...front} x={0} y={drawerH / 2} doorW={W} doorH={drawerH}
        doorStyle={doorStyle === 'Gola' ? 'Push' : doorStyle} handlePosition="top" frontKey="omt-drawer" hinge="drawer" />

      <group position={[0, drawerH + grillH / 2, frontZ - 0.006]}>
        <mesh>
          <boxGeometry args={[applianceW, Math.max(0.01, grillH - 0.004), 0.012]} />
          <meshPhysicalMaterial color={bodyColor} metalness={0.6} roughness={0.35} />
        </mesh>
        {Array.from({ length: slots }, (_, i) => (
          <mesh key={i} position={[0, -grillH / 2 + 0.006 + (i + 0.5) * ((grillH - 0.012) / slots), 0.0062]}>
            <boxGeometry args={[applianceW - 0.03, 0.003, 0.001]} />
            <meshStandardMaterial color="#0c0c0c" roughness={1} />
          </mesh>
        ))}
      </group>

      <mesh position={[0, ovenCy, frontZ - 0.013]} castShadow>
        <boxGeometry args={[applianceW, ovenH - 0.004, 0.03]} />
        <meshPhysicalMaterial color={bodyColor} metalness={0.5} roughness={0.35} envMapIntensity={1.2} />
      </mesh>
      <mesh position={[0, ovenCy - 0.02, frontZ + 0.0025]}>
        <boxGeometry args={[applianceW - 0.06, ovenH - 0.14, 0.002]} />
        <meshPhysicalMaterial color={doorGlass} metalness={0.3} roughness={0.15} />
      </mesh>
      <mesh position={[0, ovenCy + ovenH / 2 - 0.055, frontZ + 0.016]}>
        <boxGeometry args={[applianceW * 0.75, 0.02, 0.025]} />
        <meshPhysicalMaterial color={hardware} metalness={0.85} roughness={0.2} />
      </mesh>

      <mesh position={[0, microCy, frontZ - 0.013]} castShadow>
        <boxGeometry args={[microFaceW, microFaceH, 0.03]} />
        <meshPhysicalMaterial color={bodyColor} metalness={0.5} roughness={0.35} envMapIntensity={1.2} />
      </mesh>
      <mesh position={[-microFaceW / 2 + 0.02 + windowW / 2, microCy, frontZ + 0.0025]}>
        <boxGeometry args={[windowW, microFaceH - 0.05, 0.002]} />
        <meshPhysicalMaterial color={doorGlass} metalness={0.3} roughness={0.15} />
      </mesh>
      <mesh position={[microFaceW / 2 - (microFaceW - windowW - 0.04) / 2 - 0.01, microCy, frontZ + 0.0025]}>
        <boxGeometry args={[Math.max(0.02, microFaceW - windowW - 0.06), microFaceH - 0.05, 0.002]} />
        <meshStandardMaterial color="#151515" roughness={0.6} />
      </mesh>

      {spec.hasSides && [-1, 1].map(side => (
        <DoorPanel key={side} {...front} x={side * (W / 2 - sideW / 2)} y={(microBottom + microTop) / 2}
          doorW={sideW} doorH={microTop - microBottom} doorStyle="Push" hideHandle
          frontKey={spec.sideMode === 'doors' ? `omt-side-${side}` : null}
          hinge={spec.sideMode === 'doors' ? (side < 0 ? 'left' : 'right') : null} />
      ))}

      {[-1, 1].map(side => (
        <DoorPanel key={`up${side}`} {...front} x={side * W / 4} y={microTop + upperH / 2}
          doorW={W / 2} doorH={upperH} doorStyle={doorStyle === 'Gola' ? 'Push' : doorStyle}
          handlePosition={handlePosition || 'bottom'}
          frontKey={`omt-upper-${side}`} hinge={side < 0 ? 'left' : 'right'} />
      ))}
    </group>
  )
}

// Base-height cooker cabinet: a control fascia band (hob knobs) at the top of
// the front, with the built-in single oven door below it — the hob itself
// sits on the countertop above (see HobPlate), not on this carcass front.
function HobOvenAppliance({ W, H, D, frontColor, frontMaterial, frontMaterialCode, textureMap = {}, carcassColor, carcassMaterial, carcassMatProps, finish = 'black', doorStyle, golaColor }) {
  const { body: bodyColor, hardware, glass: doorGlass } = applianceFinish(finish)
  const matProps = getMaterialProps(frontMaterial)
  const texEntry = frontMaterialCode ? textureMap[frontMaterialCode] : null
  const edgeGap = 0.003
  const frontW = W - edgeGap * 2
  const stripT = 0.018
  const stripZ = D / 2 + stripT / 2
  const doorZ0 = D / 2 + stripT + 0.002
  const doorZ1 = D / 2 + stripT + 0.0335
  const doorZ2 = D / 2 + stripT + 0.037

  // Plain control fascia band up top (the hob's own knobs sit on the hob itself,
  // see HobPlate), then the oven cavity door below it, then whatever's left down
  // to the toe kick as a plain filler. On Gola-style kitchens the fascia sits
  // directly under the worktop just like a door front does, so it loses the same
  // GOLA_CH sliver off its top to the milled L-channel (GolaProfile) -- otherwise
  // the continuous handleless groove running along the rest of the run would
  // visibly stop dead at this cabinet.
  const isGola = doorStyle === 'Gola'
  const golaHex = GOLA_COLORS[golaColor] || GOLA_COLORS.black
  const golaRecess = isGola ? GOLA_CH : 0
  const fasciaH = Math.max(0.01, Math.min(H * 0.14, 0.09) - golaRecess)
  const ovenH = Math.min(0.595, Math.max(0.3, H - fasciaH - golaRecess - 0.05))
  const fasciaBottom = H - golaRecess - fasciaH
  const fasciaCenter = (H - golaRecess + fasciaBottom) / 2
  const doorBottom = fasciaBottom - ovenH
  const doorCenter = (fasciaBottom + doorBottom) / 2

  const frontPiece = (key, w, h, cy) => texEntry ? (() => {
    const physW = (texEntry.texture_physical_width_mm || 600) / 1000
    const physH = (texEntry.texture_physical_height_mm || 600) / 1000
    return (
      <PhotoTexturedBox key={key} args={[w, h, stripT]} position={[0, cy, stripZ]} castShadow receiveShadow
        imageUrl={texEntry.texture_image} color={frontColor} matProps={matProps}
        envMapIntensity={1.2} repeatU={w / physW} repeatV={h / physH} radius={0.001} />
    )
  })() : (
    <SmartBox key={key} args={[w, h, stripT]} position={[0, cy, stripZ]} castShadow receiveShadow
      color={frontColor} materialName={frontMaterial} matProps={matProps} envMapIntensity={1.0} radius={0.001} />
  )

  return (
    <group>
      {isGola ? (
        // Recessed like GolaCarcass's own body (art.1004-1005): the fascia/oven-door
        // pieces below sit proud of this box everywhere, so pulling it back by the
        // milling depth is invisible except in the exposed notch, where it stops the
        // carcass's own (carcassColor) front face from sitting in front of -- and
        // hiding -- the GolaProfile channel piece rendered just below.
        <SmartBox args={[W, H, D - GOLA_NOTCH_DEPTH]} position={[0, H / 2, -GOLA_NOTCH_DEPTH / 2]} castShadow receiveShadow
          color={carcassColor} materialName={carcassMaterial} matProps={carcassMatProps} envMapIntensity={1.0} radius={0.001} />
      ) : (
        <SmartBox args={[W, H, D]} position={[0, H / 2, 0]} castShadow receiveShadow
          color={carcassColor} materialName={carcassMaterial} matProps={carcassMatProps} envMapIntensity={1.0} radius={0.001} />
      )}
      {isGola && (
        <group position={[0, H, 0]}>
          <GolaProfile W={W} D={D} golaHex={golaHex} golaColor={golaColor} />
        </group>
      )}
      {frontPiece('fascia', frontW, fasciaH, fasciaCenter)}
      {doorBottom > 0 && frontPiece('fill', frontW, doorBottom, doorBottom / 2)}
      <mesh position={[0, doorCenter, doorZ0]} castShadow>
        <boxGeometry args={[frontW, ovenH, 0.03]} />
        <meshPhysicalMaterial color={bodyColor} metalness={0.5} roughness={0.35} envMapIntensity={1.2} />
      </mesh>
      <mesh position={[0, doorCenter, doorZ1]}>
        <boxGeometry args={[frontW - 0.06, ovenH - 0.06, 0.002]} />
        <meshPhysicalMaterial color={doorGlass} metalness={0.3} roughness={0.15} />
      </mesh>
      <mesh position={[0, doorCenter, doorZ2]}>
        <boxGeometry args={[frontW * 0.75, 0.02, 0.025]} />
        <meshPhysicalMaterial color={hardware} metalness={0.85} roughness={0.2} />
      </mesh>
    </group>
  )
}

// Generic 4-plate solid-hotplate electric hob, sitting on top of the
// countertop surface (no cutout). Control knobs sit on the hob itself, in a
// row near the front edge (in front of the burners), not on the cabinet
// front below. Front-left plate shown lit like a real indicator light,
// matching how these hobs read in showroom renders.
//
// A CylinderGeometry's flat caps already face up/down by default (its axis
// runs along Y) -- unlike a CircleGeometry, which needs the -90°-about-X
// rotation to lie flat. The burner discs below deliberately carry NO
// rotation for that reason; only the red indicator circle needs one.
function HobPlate({ W, D }) {
  const hobW = Math.min(W - 0.04, 0.86)
  const hobD = Math.min(D - 0.05, 0.51)
  const plateT = 0.006
  const plateR = Math.min(hobW, hobD) * 0.11
  // +Z is the cabinet's front. Front-left burner (index 0) is the lit one.
  const positions = [
    [-hobW * 0.26,  hobD * 0.22],
    [ hobW * 0.26,  hobD * 0.22],
    [-hobW * 0.26, -hobD * 0.22],
    [ hobW * 0.26, -hobD * 0.22],
  ]
  const knobXs = [-0.30, -0.10, 0.10, 0.30].map(f => f * hobW)
  const knobH = 0.014
  const knobZ = hobD / 2 - 0.035

  return (
    <group>
      <RoundedBox args={[hobW, plateT, hobD]} radius={0.002} smoothness={2} position={[0, plateT / 2, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial color="#15161a" metalness={0.7} roughness={0.35} envMapIntensity={1.2} />
      </RoundedBox>
      {positions.map(([px, pz], i) => (
        <group key={i} position={[px, plateT + 0.003, pz]}>
          <mesh castShadow>
            <cylinderGeometry args={[plateR, plateR, 0.006, 24]} />
            <meshPhysicalMaterial color="#1c1c1c" metalness={0.6} roughness={0.5} />
          </mesh>
          {i === 0 && (
            <mesh position={[0, 0.0032, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[plateR * 0.16, 16]} />
              <meshStandardMaterial color="#ff2200" emissive="#ff2200" emissiveIntensity={2} toneMapped={false} />
            </mesh>
          )}
        </group>
      ))}
      {knobXs.map((kx, i) => (
        <mesh key={i} position={[kx, plateT + knobH / 2, knobZ]} castShadow>
          <cylinderGeometry args={[0.010, 0.010, knobH, 16]} />
          <meshPhysicalMaterial color="#111" metalness={0.8} roughness={0.2} />
        </mesh>
      ))}
    </group>
  )
}

function DishwasherAppliance({ W, H, D, finish = 'silver' }) {
  const { body: bodyColor, hardware } = applianceFinish(finish)
  return (
    <group>
      <mesh position={[0, H / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[W, H, D]} />
        <meshPhysicalMaterial color={bodyColor} metalness={0.65} roughness={0.3} envMapIntensity={1.2} />
      </mesh>
      <mesh position={[0, H - 0.04, D / 2 + 0.001]}>
        <boxGeometry args={[W - 0.02, 0.06, 0.002]} />
        <meshPhysicalMaterial color={hardware} metalness={0.5} roughness={0.3} />
      </mesh>
      {[-0.25, -0.1, 0.05, 0.2].map((kx, i) => (
        <mesh key={i} position={[W * kx, H - 0.04, D / 2 + 0.003]}>
          <boxGeometry args={[0.02, 0.015, 0.002]} />
          <meshBasicMaterial color={hardware} />
        </mesh>
      ))}
      <mesh position={[0, H * 0.55, D / 2 + 0.015]}>
        <boxGeometry args={[W * 0.7, 0.02, 0.02]} />
        <meshPhysicalMaterial color={hardware} metalness={0.85} roughness={0.2} />
      </mesh>
    </group>
  )
}

// A ceiling-suspended island hood, modeled on the common telescopic box-style
// island hood: a flat-topped pyramid (frustum) body -- wide underside facing
// the cooktop, where 3 mesh grease filters and a single control knob sit --
// narrows at its neck into a square duct that telescopes up to the ceiling in
// two sliding square sections (a fixed, wider outer tube near the body and a
// narrower inner tube sliding up into the ceiling bracket). Unlike the
// wall-mounted ChimneyHood below (whose duct fills the space down to the hob,
// since it hangs right under an upper cabinet run), an island hood has nothing
// above or below it in frame, so the wide part has to read as the bottom or
// the whole thing looks like an inverted pedestal table instead of a hood.
function FreestandingHoodAppliance({ W, H, D, finish = 'silver' }) {
  const bodyH = Math.min(H * 0.32, 0.16)
  const ductH = H - bodyH
  const topW = W * 0.46, topD = D * 0.46
  const { body: metalColor, hardware } = applianceFinish(finish)

  // Frustum body: 8 explicit corner vertices (bottom WxD, top topWxtopD) rather
  // than a lathe/cylinder trick, since that's the only way to taper width and
  // depth independently with flat faces aligned to the X/Z axes. flatShading
  // gives the faceted pyramid look from just 8 shared vertices; DoubleSide
  // guards against the hand-written triangle winding being backwards anywhere.
  const bodyGeom = useMemo(() => {
    const bw = W / 2, bd = D / 2, tw = topW / 2, td = topD / 2
    const positions = new Float32Array([
      -bw, 0, -bd,  bw, 0, -bd,  bw, 0, bd,  -bw, 0, bd,
      -tw, bodyH, -td,  tw, bodyH, -td,  tw, bodyH, td,  -tw, bodyH, td,
    ])
    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geom.setIndex([
      0, 1, 2, 0, 2, 3,
      4, 6, 5, 4, 7, 6,
      0, 4, 5, 0, 5, 1,
      1, 5, 6, 1, 6, 2,
      2, 6, 7, 2, 7, 3,
      3, 7, 4, 3, 4, 0,
    ])
    geom.computeVertexNormals()
    return geom
  }, [W, D, topW, topD, bodyH])

  const ductW = topW * 0.9, ductD = topD * 0.9
  const lowerH = ductH * 0.4, upperH = ductH - lowerH
  const upperW = ductW * 0.82, upperD = ductD * 0.82

  const filterXs = [-W * 0.26, 0, W * 0.26]
  const filterW = W * 0.24, filterD = D * 0.7

  return (
    <group>
      {/* Frustum body: wide underside facing the cooktop, narrowing up to the duct */}
      <mesh geometry={bodyGeom} castShadow receiveShadow>
        <meshStandardMaterial color={metalColor} metalness={0.7} roughness={0.32} flatShading side={THREE.DoubleSide} />
      </mesh>
      {/* Grease filter mesh panels, recessed into the flat underside */}
      {filterXs.map((fx, i) => (
        <group key={i} position={[fx, -0.002, 0]}>
          <mesh>
            <boxGeometry args={[filterW, 0.003, filterD]} />
            <meshStandardMaterial color="#1c1c1c" metalness={0.5} roughness={0.5} />
          </mesh>
          {Array.from({ length: 5 }).map((_, j) => (
            <mesh key={j} position={[0, -0.0005, (j - 2) * (filterD / 5)]}>
              <boxGeometry args={[filterW * 0.92, 0.001, 0.003]} />
              <meshStandardMaterial color="#3a3a3a" metalness={0.6} roughness={0.4} />
            </mesh>
          ))}
        </group>
      ))}
      {/* Single control knob on the body's front edge */}
      <mesh position={[W * 0.34, bodyH * 0.5, D / 2 - 0.01]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.012, 0.012, 0.008, 20]} />
        <meshPhysicalMaterial color={hardware} metalness={0.85} roughness={0.2} />
      </mesh>
      {/* Lower (fixed, wider) duct section rising from the body's neck */}
      <mesh position={[0, bodyH + lowerH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[ductW, lowerH, ductD]} />
        <meshPhysicalMaterial color={metalColor} metalness={0.75} roughness={0.28} envMapIntensity={1.3} />
      </mesh>
      {/* Upper (narrower, telescoping) duct section sliding up into the ceiling */}
      <mesh position={[0, bodyH + lowerH + upperH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[upperW, upperH, upperD]} />
        <meshPhysicalMaterial color={metalColor} metalness={0.78} roughness={0.25} envMapIntensity={1.3} />
      </mesh>
    </group>
  )
}

function ChimneyHood({ width = 900, ceilingHeight = 2800, mountHeight = 1480, finish = 'silver' }) {
  const glassDepth = 500
  const glassT = 8
  const glassDip = 70
  const canopyW = width * 0.6
  const canopyD = 480
  const canopyH = 90
  const canopyBottomInset = 40
  const controlW = 240
  const controlH = 35
  const controlT = 4
  const chimneyW = width * 0.32
  const chimneyD = 250
  const chimneyInset = 6
  const boltDia = 12

  const archY = (x) => -glassDip * (x / (width / 2)) ** 2
  const chimneyTotalH = Math.max(300, ceilingHeight - mountHeight - canopyH)
  const lowerH = chimneyTotalH * 0.75
  const upperH = chimneyTotalH - lowerH
  const upperW = chimneyW - chimneyInset * 2
  const upperD = chimneyD - chimneyInset * 2

  const bodyColor = finish === 'black' ? '#3a3d40' : '#c9ccd0'
  const hardwareColor = applianceFinish(finish).hardware

  const glassGeom = useMemo(() => {
    const shape = new THREE.Shape()
    const half = width / 2
    const N = 24
    const pts = []
    for (let i = 0; i <= N; i++) {
      const x = -half + (i / N) * width
      pts.push([x / 1000, (-glassDip * (x / half) ** 2) / 1000])
    }
    shape.moveTo(pts[0][0], pts[0][1])
    pts.forEach(([x, y]) => shape.lineTo(x, y))
    for (let i = N; i >= 0; i--) shape.lineTo(pts[i][0], pts[i][1] - glassT / 1000)
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: glassDepth / 1000, bevelEnabled: false, steps: 1 })
  }, [width])

  const canopyGeom = useMemo(() => {
    const shape = new THREE.Shape()
    const halfTop = canopyW / 2
    const halfBottom = halfTop - canopyBottomInset
    shape.moveTo(-halfBottom / 1000, 0)
    shape.lineTo(halfBottom / 1000, 0)
    const N = 16
    for (let i = 0; i <= N; i++) {
      const x = halfTop - (i / N) * canopyW
      shape.lineTo(x / 1000, (canopyH + archY(x)) / 1000)
    }
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: canopyD / 1000, bevelEnabled: false, steps: 1 })
  }, [width])

  const displayTexture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 32
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#0a0a0a'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#ff2a2a'
    ctx.font = 'bold 22px monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowColor = '#ff2a2a'
    ctx.shadowBlur = 8
    ctx.fillText('88:88', canvas.width / 2, canvas.height / 2 + 1)
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }, [])

  const iconXs = [-100, -75, -50, 50, 75, 100]
  const boltXs = [-canopyW * 0.32, canopyW * 0.32]
  const boltZs = [glassDepth * 0.14, glassDepth * 0.8]

  return (
    <group>
      <mesh geometry={glassGeom} position={[0, (canopyH + glassT) / 1000, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial color="#e4e9ea" roughness={0.05} transmission={0.9} ior={1.5} thickness={0.008} envMapIntensity={1.4} side={THREE.DoubleSide} />
      </mesh>
      {boltXs.flatMap(bx =>
        boltZs.map((bz, i) => (
          <mesh key={`${bx}-${i}`} position={[bx / 1000, (canopyH + glassT + archY(bx) + boltDia * 0.4) / 1000, bz / 1000]}>
            <cylinderGeometry args={[boltDia / 2000, boltDia / 2000, boltDia / 2000, 12]} />
            <meshPhysicalMaterial color={hardwareColor} metalness={0.95} roughness={0.15} envMapIntensity={1.6} />
          </mesh>
        ))
      )}
      <mesh geometry={canopyGeom} castShadow receiveShadow>
        <meshStandardMaterial color={bodyColor} metalness={0.9} roughness={0.3} />
      </mesh>
      <mesh position={[0, 3 / 1000, canopyD / 2 / 1000]}>
        <boxGeometry args={[(canopyW - 20) / 1000, 4 / 1000, (canopyD - 20) / 1000]} />
        <meshStandardMaterial color="#2a2a2a" metalness={0.2} roughness={0.6} />
      </mesh>
      <mesh position={[0, (canopyH * 0.5) / 1000, (canopyD + controlT / 2) / 1000]}>
        <boxGeometry args={[controlW / 1000, controlH / 1000, controlT / 1000]} />
        <meshPhysicalMaterial color="#0a0a0a" roughness={0.15} clearcoat={1} clearcoatRoughness={0.05} metalness={0.1} />
      </mesh>
      <mesh position={[0, (canopyH * 0.5) / 1000, (canopyD + controlT + 1) / 1000]}>
        <planeGeometry args={[60 / 1000, 16 / 1000]} />
        <meshBasicMaterial map={displayTexture} toneMapped={false} />
      </mesh>
      {iconXs.map((ix, i) => (
        <mesh key={i} position={[ix / 1000, (canopyH * 0.5) / 1000, (canopyD + controlT / 2 + 1) / 1000]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[3 / 1000, 3 / 1000, 1 / 1000, 12]} />
          <meshStandardMaterial color="#e8e8e8" metalness={0.1} roughness={0.5} />
        </mesh>
      ))}
      <RoundedBox args={[chimneyW / 1000, lowerH / 1000, chimneyD / 1000]} radius={0.004} smoothness={2}
        position={[0, (canopyH + lowerH / 2) / 1000, chimneyD / 2 / 1000]} castShadow receiveShadow>
        <meshStandardMaterial color={bodyColor} metalness={0.9} roughness={0.3} />
      </RoundedBox>
      <RoundedBox args={[upperW / 1000, upperH / 1000, upperD / 1000]} radius={0.004} smoothness={2}
        position={[0, (canopyH + lowerH + upperH / 2) / 1000, chimneyD / 2 / 1000]} castShadow receiveShadow>
        <meshStandardMaterial color={bodyColor} metalness={0.9} roughness={0.3} />
      </RoundedBox>
      {[-1, 1].map(side =>
        Array.from({ length: 8 }).map((_, i) => (
          <mesh key={`${side}-${i}`}
            position={[side * (upperW / 2 + 1) / 1000, (canopyH + lowerH + upperH * 0.55 + i * 10) / 1000, chimneyD / 2 / 1000]}>
            <boxGeometry args={[2 / 1000, 4 / 1000, (upperD * 0.5) / 1000]} />
            <meshStandardMaterial color="#1a1a1a" metalness={0.2} roughness={0.5} />
          </mesh>
        ))
      )}
    </group>
  )
}


// ---- LED strip light: real aluminum channel + frosted diffuser profile (18.6mm x 12.5mm outer, 15.2mm diffuser) ----
const LED_STRIP_LUMINANCE = 260

function RecessedLEDStrip({ length, x, y, z, inward, withLight = false }) {
  const lipW = 0.0186, lensW = 0.0152
  return (
    <group position={[x, y, z]}>
      <mesh position={[inward * 0.0004, 0, 0]}>
        <boxGeometry args={[0.0008, length, lipW]} />
        <meshPhysicalMaterial color="#c8c8c8" metalness={0.75} roughness={0.35} />
      </mesh>
      <mesh position={[inward * 0.0009, 0, 0]}>
        <boxGeometry args={[0.0004, Math.max(0.01, length - 0.002), lensW]} />
        <meshStandardMaterial color="#fff4d6" emissive="#ffdb8a" emissiveIntensity={4.5} toneMapped={false} />
      </mesh>
      {withLight && (
        <rectAreaLight position={[inward * 0.002, 0, 0]} rotation={[0, -inward * Math.PI / 2, 0]}
          width={lensW} height={Math.max(0.01, length - 0.002)} color="#ffcb8a" intensity={LED_STRIP_LUMINANCE} />
      )}
    </group>
  )
}

// A profile set into a groove on a wood shelf's underside: only its lip and
// lens show, flush with the board (as RecessedLEDStrip is in the cabinet sides).
// y is the shelf's underside; the strip runs along x and lights downward.
function FlushShelfLEDStrip({ length, y, z }) {
  const lipW = 0.0186, lensW = 0.0152
  return (
    <group position={[0, y, z]}>
      <mesh position={[0, -0.0004, 0]}>
        <boxGeometry args={[length, 0.0008, lipW]} />
        <meshPhysicalMaterial color="#c8c8c8" metalness={0.75} roughness={0.35} />
      </mesh>
      <mesh position={[0, -0.0009, 0]}>
        <boxGeometry args={[Math.max(0.01, length - 0.002), 0.0004, lensW]} />
        <meshStandardMaterial color="#fff4d6" emissive="#ffdb8a" emissiveIntensity={4.5} toneMapped={false} />
      </mesh>
      <rectAreaLight position={[0, -0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}
        width={Math.max(0.01, length - 0.002)} height={lensW} color="#ffcb8a" intensity={LED_STRIP_LUMINANCE} />
    </group>
  )
}

function LEDStripLight({ length, rotation = [0, 0, 0], position = [0, 0, 0], withLight = true }) {
  const outerW = 0.0186, outerH = 0.0125, diffW = 0.0152, diffH = 0.003
  return (
    <group position={position} rotation={rotation}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[outerW, outerH, length]} />
        <meshPhysicalMaterial color="#c8c8c8" metalness={0.75} roughness={0.35} />
      </mesh>
      <mesh position={[0, -(outerH / 2 - diffH / 2 + 0.0005), 0]}>
        <boxGeometry args={[diffW, diffH, Math.max(0.01, length - 0.002)]} />
        {/* toneMapped=false keeps this genuinely bright under ACES filmic tone mapping, which otherwise
            crushes emissive materials down to looking barely lit */}
        <meshStandardMaterial color="#fff4d6" emissive="#ffdb8a" emissiveIntensity={4.5} toneMapped={false} />
      </mesh>
      {withLight && (
        <rectAreaLight position={[0, -outerH / 2 - 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}
          width={diffW} height={Math.max(0.01, length - 0.002)} color="#ffcb8a" intensity={LED_STRIP_LUMINANCE} />
      )}
    </group>
  )
}

// Memoized: with 50+ cabinets in a design, a single cabinet's drag/property
// edit used to re-run every cabinet's (unmemoized) render function on every
// commit -- rebuilding all 50 heavy mesh subtrees (doors, drawers, gola
// profiles, notched panels) instead of just the one that actually changed.
// `cab` keeps a stable object reference for every cabinet except the one
// being edited (state updates use `cabinets.map(c => c.id === id ? {...} : c)`),
// so memoizing here turns an O(N) rebuild into O(1) per edit.
function liftFor3D(cab) {
  const entry = liftEntry(cab)
  if (!entry) return null
  return { subtype: liftSubtype(entry), split: liftIsBiFold(entry) ? liftSplit(entry) : null }
}

function LShapeSkirting({ sides, W, D, leg, legH, skirtingMaterial, countertopMat }) {
  const T = 0.018
  const { color, roughness, metalness } = skirtingColorProps(skirtingMaterial, countertopMat)
  const inset = 0.025
  const over = 0.02
  const faceA = -D / 2 + leg
  const faceB = -W / 2 + leg
  const left = sides.includes('left')
  const right = sides.includes('right')
  const boards = []
  if (sides.includes('front')) {
    const x0 = faceB - inset - T / 2
    const x1 = W / 2 + over
    boards.push({ pos: [(x0 + x1) / 2, -legH / 2, faceA - inset], size: [x1 - x0, legH, T] })
    const z0 = faceA - inset + T / 2
    const z1 = D / 2 + over
    boards.push({ pos: [faceB - inset, -legH / 2, (z0 + z1) / 2], size: [T, legH, z1 - z0] })
  }
  if (sides.includes('back')) {
    const x0 = left ? -W / 2 + inset : -W / 2 - over
    const x1 = right ? W / 2 - inset : W / 2 + over
    boards.push({ pos: [(x0 + x1) / 2, -legH / 2, -D / 2 + inset], size: [x1 - x0, legH, T] })
  }
  if (left) boards.push({ pos: [-W / 2 + inset, -legH / 2, 0], size: [T, legH, D - inset * 2] })
  if (right) boards.push({ pos: [W / 2 - inset, -legH / 2, -D / 2 + leg / 2], size: [T, legH, leg - inset * 2] })
  return (
    <>
      {boards.map((b, i) => (
        <mesh key={i} position={b.pos} castShadow receiveShadow>
          <boxGeometry args={b.size} />
          <meshPhysicalMaterial color={color} roughness={roughness} metalness={metalness} />
        </mesh>
      ))}
    </>
  )
}

function LShapeCabinet({ cab, W, H, D, legH, showLegs, carcassColor, carcassMaterial, carcassMatProps, frontColor, frontMaterial, textureMap, doorStyle, golaColor, handlePosition, hingeSide, countertopMat, countertopThickness }) {
  const T = 0.018
  const leg = lShapeLeg(cab) / 1000
  const sx = lShapeSide(cab) === 'right' ? -1 : 1
  const isGola = doorStyle === 'Gola'
  const ND = isGola ? GOLA_NOTCH_DEPTH : 0
  const NH = GOLA_L_NOTCH_H
  const o = countertopOverhang(cab)
  const oF = o.front / 1000, oB = o.back / 1000, oR = o.right / 1000
  const outline = useMemo(() => ([
    [-W / 2, -D / 2 - oB],
    [W / 2 + oR, -D / 2 - oB],
    [W / 2 + oR, -D / 2 + leg + oF],
    [-W / 2 + leg + oF, -D / 2 + leg + oF],
    [-W / 2 + leg + oF, D / 2 + oF],
    [-W / 2, D / 2 + oF],
  ]), [W, D, leg, oF, oB, oR])
  const legPts = [
    [-W / 2 + 0.025, -D / 2 + 0.025],
    [W / 2 - 0.025, -D / 2 + 0.025],
    [W / 2 - 0.025, -D / 2 + leg - 0.025],
    [-W / 2 + leg - 0.025, -D / 2 + leg - 0.025],
    [-W / 2 + leg - 0.025, D / 2 - 0.025],
    [-W / 2 + 0.025, D / 2 - 0.025],
  ]
  const doorProps = { H, doorStyle, frontColor, frontMaterial, frontMaterialCode: cab.frontMaterialCode, textureMap, numDoors: 1, handlePosition, golaColor, hingeSide, openAngle: L_DOOR_OPEN_ANGLE }
  // The doors are the cut list's (lShapeDoorWidths), each flush with its arm's
  // outer end less half the gap, so the side panel and the rest of the gap
  // show at the inside corner. DoorPanel draws 2mm in from each slot edge.
  const [doorA, doorB] = lShapeDoorWidths(cab).map(w => w / 1000)
  const doorEnd = L_DOOR_GAP / 2 / 1000
  const DOOR_REVEAL = 0.004
  const nShelves = Number.isFinite(Number(cab.shelves)) ? Math.max(0, Number(cab.shelves)) : 1
  const sf = ND + 0.010
  const part = (key, args, pos) => (
    <SmartBox key={key} args={args} position={pos} castShadow receiveShadow
      color={carcassColor} materialName={carcassMaterial} matProps={carcassMatProps} envMapIntensity={0.5} />
  )
  const endA = []
  const endB = []
  const lenA = leg - T
  const zA0 = -D / 2 + T
  const lenB = leg - T
  const xB0 = -W / 2 + T
  if (isGola) {
    endA.push(part('eA1', [T, H - NH, lenA], [W / 2 - T / 2, (H - NH) / 2, zA0 + lenA / 2]))
    endA.push(part('eA2', [T, NH, lenA - ND], [W / 2 - T / 2, H - NH / 2, zA0 + (lenA - ND) / 2]))
    endB.push(part('eB1', [lenB, H - NH, T], [xB0 + lenB / 2, (H - NH) / 2, D / 2 - T / 2]))
    endB.push(part('eB2', [lenB - ND, NH, T], [xB0 + (lenB - ND) / 2, H - NH / 2, D / 2 - T / 2]))
  } else {
    endA.push(part('eA', [T, H, lenA], [W / 2 - T / 2, H / 2, zA0 + lenA / 2]))
    endB.push(part('eB', [lenB, H, T], [xB0 + lenB / 2, H / 2, D / 2 - T / 2]))
  }
  const faceA = -D / 2 + leg
  const faceB = -W / 2 + leg
  const rail = 0.100
  return (
    <group scale={[sx, 1, 1]}>
      {showLegs && legPts.map(([lx, lz], i) => (
        <mesh key={i} position={[lx, -legH / 2, lz]}>
          <cylinderGeometry args={[0.008, 0.008, legH, 8]} />
          <meshPhysicalMaterial color="#1a1a1a" metalness={0.85} roughness={0.15} envMapIntensity={2} />
        </mesh>
      ))}
      {showLegs && cab.skirtingSides && cab.skirtingSides.length > 0 && (
        <LShapeSkirting sides={cab.skirtingSides} W={W} D={D} leg={leg} legH={legH} skirtingMaterial={cab.skirtingMaterial} countertopMat={countertopMat} />
      )}
      {part('back', [W, H, T], [0, H / 2, -D / 2 + T / 2])}
      {part('left', [T, H, D - T], [-W / 2 + T / 2, H / 2, T / 2])}
      {endA}
      {endB}
      {part('botA', [W - 2 * T, T, leg - T - ND], [0, T / 2, (-D / 2 + T + faceA - ND) / 2])}
      {part('botB', [leg - T - ND, T, D - leg + ND - T], [(xB0 + faceB - ND) / 2, T / 2, (faceA - ND + D / 2 - T) / 2])}
      {part('railA', [W - 2 * T, T, rail], [0, H - T / 2, faceA - ND - rail / 2])}
      {part('railB', [rail, T, D - leg + ND - T], [faceB - ND - rail / 2, H - T / 2, (faceA - ND + D / 2 - T) / 2])}
      {Array.from({ length: nShelves }, (_, k) => {
        const y = (H * (k + 1)) / (nShelves + 1)
        return (
          <group key={`sh-${k}`}>
            {part(`shA${k}`, [W - 2 * T - 0.002, T, leg - T - sf], [0, y, (-D / 2 + T + faceA - sf) / 2])}
            {part(`shB${k}`, [leg - T - sf, T, D - leg + sf - T - 0.002], [(xB0 + faceB - sf) / 2, y, (faceA - sf + D / 2 - T) / 2])}
          </group>
        )
      })}
      <group position={[W / 2 - doorEnd - doorA / 2, H / 2, -D / 2 + leg / 2]}>
        <CabinetDoors {...doorProps} W={doorA + DOOR_REVEAL} D={leg} hingeSide="right" keyPrefix="a-" />
      </group>
      <group position={[-W / 2 + leg / 2, H / 2, D / 2 - doorEnd - doorB / 2]} rotation={[0, Math.PI / 2, 0]}>
        <CabinetDoors {...doorProps} W={doorB + DOOR_REVEAL} D={leg} hingeSide="left" keyPrefix="b-" />
      </group>
      <group position={[0, H, 0]}>
        <Countertop W={W} D={D} material={countertopMat} thickness={countertopThickness / 1000} textureMap={textureMap} overhang={o} outline={outline} />
      </group>
    </group>
  )
}

const Cabinet = React.memo(function Cabinet({ cab, countertopMat, countertopThickness = 30, textureMap = {}, roomHeightMm = 2800, openMode = false, openKeys = NO_OPEN_KEYS, onToggleFront = null }) {
  const W = cab.width / 1000
  const H = cab.height / 1000
  const D = cab.depth / 1000
  const x = cab.x / 1000
  const z = cab.y / 1000
  const rot = (cab.rotation || 0) * Math.PI / 180
  // Leg height is the cabinet's stamped skirtingHeight (from the room's height standard), or for
  // older rooms the base-height rule (720mm -> 150mm legs, else 80mm) -- see heights.js, shared
  // with formulaEngine.js chooseToeKickAndLegs(). Independent of the cabinet's own box height.
  const legHmm = legHeightFor(cab)
  const legH = legHmm / 1000
  const legR = 0.008

  // A freestanding dishwasher sits under the countertop like any other base
  // cabinet (unlike the freestanding oven/fridge, which are standalone units
  // taller than counter height), so it gets legs + a countertop slab too.
  const isBase    = cab.category === 'base' || cab.category === 'vanity' || cab.category === 'corner' || cab.subtype === 'Freestanding Dishwasher'
  const isWall    = cab.category === 'wall'
  const isTall    = cab.category === 'tall'
  const isShelf   = cab.subtype === 'Shelf' || cab.subtype === 'Open Shelf' || cab.subtype === 'Filler' || cab.subtype === 'Panel' || cab.subtype === 'Toe Kick'
  const isDrawers = cab.subtype === 'Drawers' || cab.subtype === '2Drw+Door'
  const zonePreset = isDrawers ? resolveZonePreset(cab) : null
  const isPanel   = cab.subtype === 'Side Panel' || cab.subtype === 'Filler' || cab.subtype === 'Panel' || cab.subtype === 'Top Panel'
  const isSidePanel = cab.subtype === 'Side Panel'
  // A panel sits on the same leg/toe-kick gap as any floor cabinet, so it's lifted
  // by legH regardless of its own height -- the user sets Height to whatever reaches
  // the top of the neighbouring run (previously this guessed a "target top" from a
  // hardcoded 2220mm tall-cabinet assumption, which silently dropped the gap to 0
  // for any tall panel resized past that, e.g. to match a 2400mm-tall run).
  // Hoisted out of SidePanelSlab so the same gap height can also size PanelSkirtingFill.
  const panelLift = (cab.elevation || 0) > 0 ? 0 : legH
  const isGlass   = cab.subtype === 'Glass Door'
  const isNiche   = cab.subtype === APPLIANCE_NICHE
  const niche     = isNiche ? nicheDoorHeights(cab) : null
  const applianceKind =
    cab.subtype === 'Fridge' ? 'fridge' :
    (cab.subtype === 'Oven Tower' || cab.subtype === 'Double Oven') ? 'ovenTower' :
    isOvenMicroTower(cab) ? 'ovenMicro' :
    cab.subtype === 'Hob + Oven' ? 'hobOven' :
    (cab.category === 'wall' && cab.subtype === 'Appliance') ? 'hood' :
    cab.subtype === 'Freestanding Oven' ? 'freestandingOven' :
    cab.subtype === 'Freestanding Fridge' ? 'freestandingFridge' :
    cab.subtype === 'Freestanding Dishwasher' ? 'freestandingDishwasher' :
    cab.subtype === 'Freestanding Hood' ? 'freestandingHood' :
    null
  const showLegs  = (isBase || isTall) && (cab.elevation || 0) === 0 && !isFloating(cab)
  const isHoodCab = isHoodCabinet(cab)
  const hoodSpec = isHoodCab ? hoodCabinetSpec(cab) : null

  const isBlindCab = cab.subtype === 'Blind'
  const isLCab = isLShape(cab)
  const requestedDoorCount = cab.doorCount ?? getDefaultDoorCount(cab.width)
  const numDoors = isBlindCab ? 1 : (isTall && requestedDoorCount > 1 ? Math.max(1, Math.round(requestedDoorCount / 2)) : requestedDoorCount)
  const doorStyle = cab.doorStyle || 'Handle'
  const frontColor = cab.frontColor || '#FFFFFF'
  const frontMaterial = cab.frontMaterial || ''
  const carcassColor = cab.carcassColor || '#F0EDE8'
  const carcassMaterial = cab.carcassMaterial || ''
  const carcassMatProps = getMaterialProps(carcassMaterial)
  const elevation = cab.elevation || 0
  // Open-box and glass-door cabinets show their carcass from the front (no
  // door, or a see-through one), so they can borrow the front color/material
  // instead of the carcass one (set via the Box Color toggle in the
  // properties panel), e.g. to match the doors on the rest of the run.
  const useFrontForBox = (cab.subtype === 'Open Shelf' || isGlass) && cab.openBoxMaterialSource === 'front'
  const boxColor = useFrontForBox ? frontColor : carcassColor
  const boxMaterial = useFrontForBox ? frontMaterial : carcassMaterial
  const boxMatProps = useFrontForBox ? getMaterialProps(frontMaterial) : carcassMatProps
  const boxTexEntry = useFrontForBox && cab.frontMaterialCode ? textureMap[cab.frontMaterialCode] || null : null

  const cabId = cab.id
  const drawerBoxColor = cab.drawerBoxConstruction === 'metal_sided' ? (METAL_BOX_COLORS[cab.drawerBoxColor] || METAL_BOX_COLORS.lightgrey) : null
  const shownKeys = useShownKeys(openMode ? openKeys : NO_OPEN_KEYS)
  const edgeColor = usePhotoEdgeColor(textureMap[cab.frontMaterialCode]?.texture_image, frontColor)
  const frontsCtx = useMemo(() => ({
    enabled: openMode,
    openKeys,
    shownKeys,
    toggle: (key) => onToggleFront && onToggleFront(cabId, key),
    carcassColor,
    edgeColor,
    drawerBoxColor,
  }), [openMode, openKeys, shownKeys, onToggleFront, cabId, carcassColor, edgeColor, drawerBoxColor])
  // An opened cabinet shows its real panels (sides, bottom, top or rails, back,
  // shelves) instead of the solid block every closed cabinet is drawn as.
  const showInterior = shownKeys.length > 0
  const shapes = useMemo(() => kitchenShapes(cab), [cab])
  const isSinkCabinet = cab.subtype === 'Sink' || cab.subtype === 'Single Sink' || cab.subtype === 'Double Sink'

  return (
    <ShapedPanelsContext.Provider value={shapes}>
    <CabinetFrontsContext.Provider value={frontsCtx}>
    <group position={[x + W/2, (showLegs ? legH : 0) + elevation/1000, z + D/2]} rotation={[0, -rot, 0]}>
      {showLegs && !isLCab && [[-W/2+0.025,-D/2+0.025],[W/2-0.025,-D/2+0.025],[-W/2+0.025,D/2-0.025],[W/2-0.025,D/2-0.025]].map(([lx,lz],i) => (
        <mesh key={i} position={[lx,-legH/2,lz]}>
          <cylinderGeometry args={[legR,legR,legH,8]} />
          <meshPhysicalMaterial color="#1a1a1a" metalness={0.85} roughness={0.15} envMapIntensity={2} />
        </mesh>
      ))}
      {isLCab ? (
        <LShapeCabinet cab={cab} W={W} H={H} D={D} legH={legH} showLegs={showLegs}
          carcassColor={carcassColor} carcassMaterial={carcassMaterial} carcassMatProps={carcassMatProps}
          frontColor={frontColor} frontMaterial={frontMaterial} textureMap={textureMap}
          doorStyle={doorStyle} golaColor={cab.golaColor || 'black'} handlePosition={cab.handlePosition || 'bottom'}
          hingeSide={cab.hingeSide || 'left'} countertopMat={countertopMat} countertopThickness={countertopThickness} />
      ) : applianceKind === 'fridge' ? (
        <FridgeAppliance W={W} H={H} D={D} finish={cab.applianceFinish} />
      ) : applianceKind === 'ovenTower' ? (
        <OvenTowerAppliance W={W} H={H} D={D} isDouble={cab.subtype === 'Double Oven'} shelves={ovenTowerShelves(cab)} baseHeight={cab.baseHeight} columns={numDoors}
          frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={cab.frontMaterialCode} textureMap={textureMap}
          carcassColor={carcassColor} carcassMaterial={carcassMaterial} carcassMatProps={carcassMatProps}
          hingeSide={cab.hingeSide || 'left'} finish={cab.applianceFinish} />
      ) : applianceKind === 'ovenMicro' ? (
        <OvenMicroTowerAppliance cab={cab} W={W} H={H} D={D}
          frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={cab.frontMaterialCode} textureMap={textureMap}
          carcassColor={carcassColor} carcassMaterial={carcassMaterial} carcassMatProps={carcassMatProps}
          doorStyle={doorStyle} handlePosition={cab.handlePosition} finish={cab.applianceFinish} />
      ) : applianceKind === 'hobOven' ? (
        <HobOvenAppliance W={W} H={H} D={D}
          frontColor={frontColor} frontMaterial={frontMaterial} frontMaterialCode={cab.frontMaterialCode} textureMap={textureMap}
          carcassColor={carcassColor} carcassMaterial={carcassMaterial} carcassMatProps={carcassMatProps} finish={cab.applianceFinish}
          doorStyle={doorStyle} golaColor={cab.golaColor || 'black'} />
      ) : applianceKind === 'hood' ? (
        <group position={[0, 0, -D / 2]}>
          <ChimneyHood width={cab.width} ceilingHeight={roomHeightMm} mountHeight={elevation} finish={cab.applianceFinish} />
        </group>
      ) : applianceKind === 'freestandingOven' ? (
        <FreestandingOvenAppliance W={W} H={H} D={D} finish={cab.applianceFinish} />
      ) : applianceKind === 'freestandingFridge' ? (
        <FridgeAppliance W={W} H={H} D={D} finish={cab.applianceFinish} />
      ) : applianceKind === 'freestandingDishwasher' ? (
        <DishwasherAppliance W={W} H={H} D={D} finish={cab.applianceFinish} />
      ) : applianceKind === 'freestandingHood' ? (
        cab.hoodMount === 'wall' ? (
          <group position={[0, 0, -D / 2]}>
            <ChimneyHood width={cab.width} ceilingHeight={roomHeightMm} mountHeight={elevation} finish={cab.applianceFinish} />
          </group>
        ) : (
          <FreestandingHoodAppliance W={W} H={H} D={D} finish={cab.applianceFinish} />
        )
      ) : (isGlass || cab.subtype === 'Open Shelf') ? (
        <HollowGlassCarcass W={W} H={H} D={D} color={boxColor} materialName={boxMaterial} matProps={boxMatProps} texEntry={boxTexEntry}
          shelfCount={shelfCountFor(cab)}
          glassShelf={hasGlassShelves(cab)}
          shelfThick={shelfThicknessFor(cab) / 1000}
          isGola={isGlass && doorStyle === 'Gola' && isBase && !isShelf}
          backInset={hasBoxBoardBack(cab) ? OPEN_BOX_BACK_GAP / 1000 : 0} />
      ) : isNiche ? (
        // Open carcass so the appliance opening shows its real sides and back; the
        // doors hide the rest. Adjustable shelves sit evenly spaced in each section
        // behind the doors (nicheShelfSplit), never across the opening.
        <>
          {(() => {
            const sp = nicheShelfSplit(cab)
            const sections = [[0.018, sp.clearLower / 1000, sp.lower], [H - 0.018 - sp.clearUpper / 1000, sp.clearUpper / 1000, sp.upper]]
            // Shelves are spaced as if the section ended at the door edge, so one
            // never sits right at the opening.
            return sections.flatMap(([y0, clear, n], s) => Array.from({ length: n }, (_, k) => {
              const gap = (clear - n * 0.018) / (n + 1)
              const y = y0 + gap * (k + 1) + 0.018 * k + 0.009
              return <SmartBox key={`ns-${s}-${k}`} args={[W - 0.040, 0.018, D - 0.046]} position={[0, y, 0.004]} color={carcassColor} materialName={carcassMaterial} matProps={carcassMatProps} envMapIntensity={0.5} castShadow receiveShadow />
            }))
          })()}
          <HollowGlassCarcass W={W} H={H} D={D} color={carcassColor} materialName={carcassMaterial} matProps={carcassMatProps} shelfCount={0} />
        </>
      ) : isHoodCab ? (() => {
        const frontH = hoodSpec.frontH / 1000
        const doorZoneH = H - frontH
        return (
          <>
            <SmartBox args={[W, H, D]} position={[0, H / 2, 0]} castShadow receiveShadow
              color={carcassColor} materialName={carcassMaterial} matProps={carcassMatProps} envMapIntensity={0.5} />
            <BuiltInHoodFront W={W} D={D} frontH={frontH} finish={cab.applianceFinish || 'silver'} />
            <group position={[0, frontH + doorZoneH / 2, 0]}>
              <CabinetDoors W={W} H={doorZoneH} D={D}
                doorStyle={doorStyle === 'Gola' ? 'Push' : doorStyle}
                frontColor={frontColor}
                frontMaterial={frontMaterial}
                frontMaterialCode={cab.frontMaterialCode}
                textureMap={textureMap}
                numDoors={numDoors}
                handlePosition={cab.handlePosition || 'bottom'}
                golaColor={cab.golaColor || 'black'}
                isWallCabinet
                hingeSide={cab.hingeSide || 'left'}
              />
            </group>
          </>
        )
      })() : isPanel ? (
        <SidePanelSlab W={W} H={H} D={D} cab={cab} frontColor={frontColor} frontMaterial={frontMaterial} textureMap={textureMap} lift={panelLift} />
      ) : showInterior && !isShelf ? (() => {
        const golaWallLift = isWall && doorStyle === 'Gola' ? GOLA_CH : 0
        return (
          <group position={[0, golaWallLift, 0]}>
            <HollowGlassCarcass W={W} H={H - golaWallLift} D={D} color={carcassColor} materialName={carcassMaterial} matProps={carcassMatProps}
              shelfCount={isDrawers ? 0 : shelfCountFor(cab)}
              isGola={doorStyle === 'Gola' && isBase}
              topRails={isBase}
              openFront={isSinkCabinet}
              edge={{ color: frontColor, materialName: frontMaterial, matProps: getMaterialProps(frontMaterial), texEntry: cab.frontMaterialCode ? textureMap[cab.frontMaterialCode] || null : null }} />
          </group>
        )
      })() : doorStyle === 'Gola' && (isBase || isTall) && !isShelf ? (
        <GolaCarcass W={W} H={H} D={D} color={carcassColor} matProps={carcassMatProps} isDrawers={isDrawers} baseHeight={cab.baseHeight} zones={zonePreset?.zones} isTall={isTall}
          isSink={cab.subtype === 'Sink' || cab.subtype === 'Single Sink' || cab.subtype === 'Double Sink'} />
      ) : (() => {
        // Sink cabinets have a hole cut in the countertop above them, exposing
        // whatever's directly underneath. A full-height carcass box would show
        // its own top face right through that hole (and pick up carcass color,
        // not sink color) — so for sink cabinets, drop the carcass top low
        // enough to clear the sink basin's depth, leaving genuine open space.
        const isSinkCab = cab.subtype === 'Sink' || cab.subtype === 'Single Sink' || cab.subtype === 'Double Sink'
        const sinkDropH = isSinkCab ? Math.min(H * 0.6, 0.20) : 0
        // Gola wall cabinets: the carcass is cut GOLA_CH short at the bottom so the
        // full-height door overhangs it as the finger pull (formulaEngine.js isWallGola).
        const golaWallLift = isWall && doorStyle === 'Gola' ? GOLA_CH : 0
        const carcassH = H - sinkDropH - golaWallLift
        if (shapes?.['side-left'] || shapes?.['side-right']) {
          const T = 0.018
          const l = shapes['side-left'] ? T : 0
          const r = shapes['side-right'] ? T : 0
          const y = golaWallLift + carcassH / 2
          return (
            <>
              <SmartBox args={[W - l - r, carcassH, D]} position={[(l - r) / 2, y, 0]} castShadow receiveShadow
                color={carcassColor} materialName={carcassMaterial} matProps={carcassMatProps} envMapIntensity={0.5} />
              {l > 0 && <ShapedPanel3D override={shapes['side-left']} orient="sideLeft" args={[T, carcassH, D]} position={[-W / 2 + T / 2, y, 0]} color={carcassColor} matProps={carcassMatProps} envMapIntensity={0.5} />}
              {r > 0 && <ShapedPanel3D override={shapes['side-right']} orient="sideRight" args={[T, carcassH, D]} position={[W / 2 - T / 2, y, 0]} color={carcassColor} matProps={carcassMatProps} envMapIntensity={0.5} />}
            </>
          )
        }
        return (
          <SmartBox
            args={[W, carcassH, D]}
            position={[0, golaWallLift + carcassH / 2, 0]}
            castShadow receiveShadow
            color={carcassColor}
            materialName={carcassMaterial}
            matProps={carcassMatProps}
            envMapIntensity={0.5}
          />
        )
      })()}
      {showInterior && !isBlindCab && (() => {
        const po = pullOutFor3D(cab)
        return po && po.mount === 'door' ? <PullOutAssembly W={W} H={H} D={D} bottle={po.bottle} tiers={po.tiers} /> : null
      })()}
      {showInterior && !isBlindCab && isBase && sinkMatEntry(cab) && <SinkMat W={W} D={D} />}
      {showInterior && !isBlindCab && isBase && !isDrawers && cutleryTrayEntry(cab) && (() => {
        // No drawers: the tray sits on the first shelf (else the floor), just inside the door.
        const T = 0.018
        const n = shelfCountFor(cab)
        const shelfT = shelfThicknessFor(cab) / 1000
        const y = n > 0 ? T + (H - 2 * T) / (n + 1) + shelfT / 2 : T + (sinkMatEntry(cab) ? 0.008 : 0)
        const w = Math.max(0.1, W - 2 * T - 0.02)
        const d = Math.max(0.15, Math.min(D - 0.08, 0.45))
        return (
          <group position={[0, y, D / 2 - 0.03 - d / 2]}>
            <CutleryTray w={w} d={d} />
          </group>
        )
      })()}
      {showInterior && isBlindCab && (
        <BlindFrontPanel W={W} H={H} D={D} blindSide={cab.blindSide || 'left'} blindW={blindPanelWidth(cab) / 1000} color={carcassColor} matProps={carcassMatProps} />
      )}
      {showInterior && isBlindCab && cornerFittingEntry(cab) && (() => {
        const fitting = cornerFittingEntry(cab)
        const Trays = cornerFittingKind(fitting) === 'lemans' ? LeMansTrays : HalfMoonTrays
        return <Trays W={W} H={H} D={D} hand={accessoryHand(cab, fitting)} blindW={blindPanelWidth(cab) / 1000} />
      })()}
      {showLegs && !isLCab && cab.skirtingSides && cab.skirtingSides.length > 0 && (
        <SkirtingBoard sides={cab.skirtingSides} W={W} D={D} legH={legH} skirtingMaterial={cab.skirtingMaterial} countertopMat={countertopMat} />
      )}
      {isSidePanel && panelLift > 0.001 && cab.skirtingSides?.includes('left') && (
        <PanelSkirtingFill W={W} D={D} height={panelLift} skirtingMaterial={cab.skirtingMaterial} countertopMat={countertopMat} />
      )}
      {cab.subtype === 'Filler' && cab.height === cab.baseHeight && (cab.elevation || 0) === 0 && cab.skirtingSides && cab.skirtingSides.length > 0 && (
        // A filler has no leg-lifted outer group (showLegs is false for accessories --
        // see the countertop group above), so wrap SkirtingBoard in a group lifted by
        // legH to put it back on the same leg line a normal cabinet's toe-kick sits on.
        <group position={[0, legH, 0]}>
          <SkirtingBoard sides={cab.skirtingSides} W={W} D={D} legH={legH} skirtingMaterial={cab.skirtingMaterial} countertopMat={countertopMat} />
        </group>
      )}
      {hasCountertop(cab) && !isLCab && (
        // isPanel is only true here for the Filler branch: a filler has no leg-lifted
        // outer group of its own (showLegs is false for accessories), so SidePanelSlab
        // lifts the slab itself by panelLift (=legH) to land on the same leg height as
        // the rest of the run. The countertop above it needs that same lift added back
        // in, or it sits legH too low and ends up sunk into the filler block. A base-
        // category Open Shelf (an "open box" cabinet) isn't excluded by the isShelf
        // guard here the way wall/tall ones are -- like any other base unit, it still
        // has a real countertop running across its top, so it's added back in
        // explicitly (it already has its own leg-lifted group, so no extra lift needed).
        <group position={[0, H + (isPanel ? panelLift : 0), 0]}>
          <Countertop W={W} D={D} material={countertopMat} thickness={countertopThickness / 1000}
            {...sinkRenderProps(cab)}
            textureMap={textureMap} overhang={countertopOverhang(cab)} />
          {hasHob(cab) && (
            <group position={[0, countertopThickness / 1000, 0]}>
              <HobPlate W={W} D={D} />
            </group>
          )}
        </group>
      )}
      {isTall && cab.subtype === 'Pantry' && requestedDoorCount > 1 && (() => {
        // Fixed panel behind the lower/upper door joint (formulaEngine.js
        // hasPantryFixedPanel); its front edge is banded in front color and shows
        // through the door gap. Gola units sit it behind the C-channel notch.
        const T = 0.018
        const baseH = cabinetBaseHeight(cab) / 1000
        const frontZ = D / 2 - (doorStyle === 'Gola' ? GOLA_NOTCH_DEPTH : 0) + 0.0005
        const depth = D - 0.030
        return (
          <group position={[0, baseH - 0.0015, frontZ - depth / 2]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[W - 2 * T, T, depth]} />
              <meshPhysicalMaterial color={carcassColor} roughness={carcassMatProps.roughness ?? 0.6} metalness={carcassMatProps.metalness ?? 0} envMapIntensity={0.5} />
            </mesh>
            <mesh position={[0, 0, depth / 2 + 0.0003]}>
              <boxGeometry args={[W - 2 * T, T, 0.0006]} />
              <meshPhysicalMaterial color={frontColor} roughness={0.5} envMapIntensity={0.5} />
            </mesh>
          </group>
        )
      })()}
      {/* Open Shelf is in isShelf (no doors/fronts) but is a real open box with an
          interior, so it must still get its LED strips -- the BOM already bills them. */}
      {cab.ledStripInterior && (!isShelf || cab.subtype === 'Open Shelf') && (() => {
        const T = 0.018
        const len = Math.max(0.05, H - T * 2)
        const z = -D / 2 + 0.058
        return (
          <>
            <RecessedLEDStrip length={len} x={W / 2 - T} y={H / 2} z={z} inward={-1} withLight />
            <RecessedLEDStrip length={len} x={-W / 2 + T} y={H / 2} z={z} inward={1} withLight />
          </>
        )
      })()}
      {/* Shelf LEDs (open boxes), at the heights HollowGlassCarcass spaces the
          shelves, 30mm behind the shelf front: set flush into a wood shelf's
          underside (the CNC grooves it), surface-mounted under a glass one. */}
      {cab.ledStripShelves && cab.subtype === 'Open Shelf' && (() => {
        const T = 0.018
        const n = shelfCountFor(cab)
        const glass = hasGlassShelves(cab)
        const shelfT = glass ? 0.008 : shelfThicknessFor(cab) / 1000
        const usableH = H - T * 2
        const backInset = hasBoxBoardBack(cab) ? OPEN_BOX_BACK_GAP / 1000 : 0
        const shelfFront = backInset / 2 - 0.005 + (D - backInset - T - 0.01) / 2
        const z = shelfFront - 0.030
        const len = Math.max(0.05, W - T * 2 - 0.004)
        return [
          <FlushShelfLEDStrip key="top-led" length={len} y={H - T} z={D / 2 - 0.030} />,
          ...Array.from({ length: n }, (_, k) => {
            const underside = T + (usableH * (k + 1)) / (n + 1) - shelfT / 2
            return glass
              ? <LEDStripLight key={`shelf-led-${k}`} length={Math.max(0.05, W - 0.04)} rotation={[0, Math.PI / 2, 0]} position={[0, underside - 0.0125 / 2, z]} />
              : <FlushShelfLEDStrip key={`shelf-led-${k}`} length={len} y={underside} z={z} />
          }),
        ]
      })()}
      {cab.ledStripUnder && (isWall || isFloating(cab)) && (
        <LEDStripLight length={Math.max(0.05, W - 0.04)} rotation={[0, Math.PI / 2, 0]}
          position={[0, -0.01, -D / 2 + 0.030]} />
      )}
      {!isShelf && !isPanel && !applianceKind && !isHoodCab && !isLCab && (
        <group position={[0, H/2, 0]}>
          {isGlass ? (
            <GlassDoor
              W={W} H={H} D={D}
              numDoors={numDoors}
              handlePosition={cab.handlePosition || 'bottom'}
              isWallCabinet={isWall}
              isTall={isTall}
              glassType={cab.glassType || 'clear'}
              doorStyle={doorStyle}
              frameColor={cab.frameColor || 'black'}
              hingeSide={cab.hingeSide || 'left'}
            />
          ) : (
            <CabinetDoors W={W} H={H} D={D}
              doorStyle={doorStyle}
              frontColor={frontColor}
              frontMaterial={frontMaterial}
              frontMaterialCode={cab.frontMaterialCode}
              textureMap={textureMap}
              numDoors={numDoors}
              isDrawers={isDrawers}
              zonePreset={zonePreset}
              baseHeight={cab.baseHeight}
              handlePosition={cab.handlePosition || 'bottom'}
              golaColor={cab.golaColor || 'black'}
              isWallCabinet={isWall}
              isTall={isTall}
              isBroom={cab.subtype === 'Broom/Linen'}
              splitEnabled={requestedDoorCount > 1}
              isBlind={isBlindCab}
              blindSide={cab.blindSide || 'left'}
              blindWidthMm={blindPanelWidth(cab)}
              hingeSide={cab.hingeSide || 'left'}
              niche={niche}
              lift={liftFor3D(cab)}
              pullOut={pullOutFor3D(cab)}
              inserts={insertsFor3D(cab)}
            />
          )}
        </group>
      )}
    </group>
    </CabinetFrontsContext.Provider>
    </ShapedPanelsContext.Provider>
  )
})

// Memoized for the same reason as Cabinet: `wall` keeps a stable reference
// for every wall except the one being edited, and `elements` is stable
// whenever cabinets (not doors/windows) are what changed.
//
// The wall's own x1/y1-x2/y2 is its room-face line (unmitered, exactly what's
// typed as length) -- the outer face is mitered per neighbor and can extend
// or trim past a flat parallel offset at either end, so it isn't a simple
// extrude depth. The shape/holes are built exactly as before (extrude depth
// is just scaffolding), then every vertex on the outer cap is remapped from
// its position along the flat scaffold to the true mitered outer point --
// interpolated between the wall's own outerStart/outerEnd (from
// computeWallBodies, the same corner math the 2D view uses) so both ends
// land exactly on the shared corner point neighboring walls also use.

// Solid treads+risers as one box per step (floor to that step's own top height --
// see computeStairSteps), an optional nosing lip at each tread's front edge, and
// two extruded stringer boards following the actual staircase profile down both
// sides. Treads/nosing reuse the same PhotoTexturedBox/SmartBox split every other
// solid surface in this file uses; the stringers get a flat/wood material since
// UV-mapping a photo texture onto their sawtooth profile isn't worth the
// complexity for a secondary structural element.
function footprintPrismGeometry(footprint, heightMm) {
  const shape = new THREE.Shape()
  footprint.forEach(([wx, wz], i) => {
    const u = wx / 1000, v = -wz / 1000
    if (i === 0) shape.moveTo(u, v)
    else shape.lineTo(u, v)
  })
  shape.closePath()
  return new THREE.ExtrudeGeometry(shape, { depth: heightMm / 1000, bevelEnabled: false })
}

// A winder tread's footprint (triangle, kite, or pentagon -- see
// computeStairSteps) is already in absolute world mm, unlike a straight
// stair's local run/width scalars, so it's extruded directly as a polygon
// prism (floor to that step's own top height) instead of a boxGeometry.
// Stringers and nosing are straight-run-specific constructs that don't
// generalize cleanly to a bent walking path, so a winder renders solid
// tread/riser prisms only for now.
const WinderStair3D = React.memo(function WinderStair3D({ stair, textureMap = {} }) {
  const data = useMemo(() => computeStairSteps(stair), [stair])
  const color = stair.color || '#C9A876'
  const finish = stair.finish || 'wood'
  const matProps = getMaterialProps(finish)
  const texEntry = stair.materialCode ? textureMap[stair.materialCode] : null
  const mat = texEntry
    ? <meshPhysicalMaterial color={color} roughness={matProps.roughness} metalness={matProps.metalness}
        clearcoat={matProps.clearcoat} clearcoatRoughness={matProps.clearcoatRoughness} envMapIntensity={1.0} />
    : isWoodMaterial(finish)
      ? <WoodPanelMaterial color={color} matProps={matProps} envMapIntensity={1.0} />
      : <meshPhysicalMaterial color={color} roughness={matProps.roughness} metalness={matProps.metalness}
          clearcoat={matProps.clearcoat} clearcoatRoughness={matProps.clearcoatRoughness} envMapIntensity={1.0} />

  return (
    <>
      {data.steps.map((step, i) => {
        const geometry = footprintPrismGeometry(step.footprint, step.topHeight - step.bottomHeight)
        return (
          <mesh key={i} geometry={geometry} position={[0, step.bottomHeight / 1000, 0]} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
            {mat}
          </mesh>
        )
      })}
    </>
  )
})

const Stair3D = React.memo(function Stair3D({ stair, textureMap = {} }) {
  const data = useMemo(() => computeStairSteps(stair), [stair])
  const x = stair.x / 1000, z = stair.y / 1000
  const rot = (stair.rotation || 0) * Math.PI / 180
  const widthM = data.width / 1000
  const goingM = data.going / 1000
  const runLenM = data.runLength / 1000
  const nosingM = (stair.nosing || 0) / 1000
  const color = stair.color || '#C9A876'
  const finish = stair.finish || 'wood'
  const matProps = getMaterialProps(finish)
  const texEntry = stair.materialCode ? textureMap[stair.materialCode] : null
  const side = data.flip ? -1 : 1
  const constructionStyle = data.constructionStyle || 'closed'
  const supportIsNear = (data.supportSide || 'left') === 'left'

  const renderBox = (key, args, position) => {
    if (texEntry) {
      const physW = (texEntry.texture_physical_width_mm || 600) / 1000
      const physH = (texEntry.texture_physical_height_mm || 600) / 1000
      return (
        <PhotoTexturedBox key={key} args={args} position={position} castShadow receiveShadow
          imageUrl={texEntry.texture_image} color={color} matProps={matProps}
          envMapIntensity={1.0} repeatU={args[0] / physW} repeatV={args[2] / physH} />
      )
    }
    return (
      <SmartBox key={key} args={args} position={position} castShadow receiveShadow
        color={color} materialName={finish} matProps={matProps} envMapIntensity={1.0} />
    )
  }

  const treadZ = side * widthM / 2
  const treads = data.steps.map((step, i) => {
    const top = step.topHeight / 1000, bottom = step.bottomHeight / 1000
    const h = top - bottom
    return renderBox(`t${i}`, [goingM, h, widthM], [(i + 0.5) * goingM, bottom + h / 2, treadZ])
  })

  const nosings = nosingM > 0 ? data.steps.map((step, i) => {
    const h = step.topHeight / 1000
    const noseT = 0.02
    return renderBox(`n${i}`, [nosingM, noseT, widthM], [i * goingM - nosingM / 2, h - noseT / 2, treadZ])
  }) : null

  const stringerShape = useMemo(() => {
    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    data.steps.forEach((step, i) => {
      shape.lineTo(i * goingM, step.topHeight / 1000)
      shape.lineTo((i + 1) * goingM, step.topHeight / 1000)
    })
    shape.lineTo(runLenM, 0)
    shape.closePath()
    return shape
  }, [data.steps, goingM, runLenM])
  const stringerT = 0.04
  const stringerGeometry = useMemo(
    () => new THREE.ExtrudeGeometry(stringerShape, { depth: stringerT, bevelEnabled: false }),
    [stringerShape]
  )
  const zMin = Math.min(0, side * widthM), zMax = Math.max(0, side * widthM)
  const stringerMat = isWoodMaterial(finish)
    ? <WoodPanelMaterial color={color} matProps={matProps} envMapIntensity={1.0} />
    : <meshPhysicalMaterial color={color} roughness={matProps.roughness} metalness={matProps.metalness}
        clearcoat={matProps.clearcoat} clearcoatRoughness={matProps.clearcoatRoughness} envMapIntensity={1.0} />

  const isFloating = constructionStyle === 'floating'
  const plateT = 0.006
  const plateGeometry = useMemo(
    () => (isFloating && stair.showSupportPlate ? new THREE.ExtrudeGeometry(stringerShape, { depth: plateT, bevelEnabled: false }) : null),
    [isFloating, stair.showSupportPlate, stringerShape]
  )
  const isZMinSide = supportIsNear === (side === 1)

  return (
    <group position={[x, 0, z]} rotation={[0, -rot, 0]}>
      {treads}
      {nosings}
      {!isFloating && (
        <>
          <mesh geometry={stringerGeometry} position={[0, 0, zMin - stringerT]} castShadow receiveShadow>
            {stringerMat}
          </mesh>
          <mesh geometry={stringerGeometry} position={[0, 0, zMax]} castShadow receiveShadow>
            {stringerMat}
          </mesh>
        </>
      )}
      {plateGeometry && (
        <mesh geometry={plateGeometry} position={[0, 0, isZMinSide ? zMin - plateT : zMax]} castShadow receiveShadow>
          <meshPhysicalMaterial color="#B0B4B8" roughness={0.3} metalness={0.85} envMapIntensity={1.0} />
        </mesh>
      )}
    </group>
  )
})




// With frameloop="demand", R3F draws a new WebGL frame (full postprocessing
// pass: SSAO, tone mapping, MSAA) any time a prop change touches the scene
// graph -- including a dragged cabinet's position updating every rAF tick.
// Since this component stays mounted even when its tab isn't visible (see the
// comment on its wrapper in KitchenPlannerModule), that meant every cabinet
// drag was paying for a full GPU-heavy 3D render on a canvas nobody could see,
// on top of the 2D canvas doing its own work -- a second, invisible, likely
// bigger cost competing for the same frame budget and producing exactly the
// "lags then catches up" stutter frame drops look like. `active` switches the
// hidden canvas's frameloop to 'never' so prop updates still keep the Three.js
// scene graph correct (the reconciler applies them regardless of frameloop),
// but no actual frame gets drawn until the tab is visible again.
function PrecompileWhileHidden({ active, cabinets }) {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    if (active || !gl.compileAsync || !gl.extensions.has('KHR_parallel_shader_compile')) return
    let timer = null
    let attempts = 0
    let runs = 0
    const tick = () => {
      attempts++
      if (scene.environment) {
        const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType })
        const previous = gl.getRenderTarget()
        gl.setRenderTarget(target)
        gl.compileAsync(scene, camera).catch(() => {})
        gl.setRenderTarget(previous)
        target.dispose()
        runs++
      }
      if (runs < 3 && attempts < 30) timer = setTimeout(tick, scene.environment ? 3000 : 1000)
    }
    timer = setTimeout(tick, 1500)
    return () => clearTimeout(timer)
  }, [active, cabinets, gl, scene, camera])
  return null
}

function useSettled(value, ms = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    if (value === settled) return
    const id = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(id)
  }, [value, settled, ms])
  return settled
}

function StaticBatch({ enabled, version, children }) {
  const root = useRef(null)
  const batch = useRef(null)
  const invalidate = useThree(state => state.invalidate)
  const settled = useSettled(version)
  const [rebuild, setRebuild] = useState(0)
  useEffect(() => {
    clearStaticBatch(batch.current)
    batch.current = null
    invalidate()
  }, [version, enabled, invalidate])
  useEffect(() => {
    if (!enabled || settled !== version) return
    const id = setTimeout(() => {
      if (!root.current) return
      clearStaticBatch(batch.current)
      batch.current = buildStaticBatch(root.current)
      invalidate()
    }, 0)
    return () => clearTimeout(id)
  }, [enabled, settled, version, rebuild, invalidate])
  useEffect(() => () => clearStaticBatch(batch.current), [])
  useFrame(() => {
    if (batch.current && !staticBatchValid(batch.current)) {
      clearStaticBatch(batch.current)
      batch.current = null
      setRebuild(n => n + 1)
    }
  })
  return <group ref={root}>{children}</group>
}

const ENV_GAINMAP = ['/env/lebombo_1k/sdr.webp', '/env/lebombo_1k/gainmap.webp', '/env/lebombo_1k/metadata.json']

function EnvReadyRedraw() {
  const scene = useThree(state => state.scene)
  const gl = useThree(state => state.gl)
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => {
    let tries = 0
    let later = null
    const id = setInterval(() => {
      tries++
      if (scene.environment) {
        clearInterval(id)
        invalidate()
        later = setTimeout(() => { gl.shadowMap.needsUpdate = true; invalidate() }, 300)
      } else if (tries > 150) {
        clearInterval(id)
      }
    }, 100)
    return () => { clearInterval(id); clearTimeout(later) }
  }, [scene, gl, invalidate])
  return null
}

class EnvFallback extends React.Component {
  constructor(props) { super(props); this.state = { failed: false } }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

function WorkingMode({ aoPass, aoWanted }) {
  const controls = useThree(state => state.controls)
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => {
    if (!controls) return
    let timer = null
    const start = () => {
      clearTimeout(timer)
      if (aoPass.current) aoPass.current.enabled = false
    }
    const end = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (aoPass.current) aoPass.current.enabled = aoWanted
        invalidate()
      }, 250)
    }
    controls.addEventListener('start', start)
    controls.addEventListener('end', end)
    return () => {
      clearTimeout(timer)
      controls.removeEventListener('start', start)
      controls.removeEventListener('end', end)
    }
  }, [controls, aoPass, aoWanted, invalidate])
  return null
}

function perfProbeEnabled() {
  if (typeof window === 'undefined') return false
  const param = new URLSearchParams(window.location.search).get('perf3d')
  if (param !== null) return param !== '0'
  try {
    return localStorage.getItem('perf3d') === '1'
  } catch {
    return false
  }
}

const PERF_PROBE = perfProbeEnabled()

function PerfProbe({ active }) {
  const gl = useThree(state => state.gl)
  const scene = useThree(state => state.scene)
  const activatedAt = useRef(0)
  useEffect(() => {
    if (!PERF_PROBE) return
    gl.info.autoReset = false
    const probe = window.__kp3d || (window.__kp3d = { switches: [] })
    probe.stats = () => {
      let meshes = 0
      scene.traverseVisible(o => { if (o.isMesh) meshes++ })
      return { meshes, calls: gl.info.render.calls, triangles: gl.info.render.triangles, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, programs: gl.info.programs?.length, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null }
    }
    return () => { gl.info.autoReset = true }
  }, [gl, scene])
  useEffect(() => {
    if (PERF_PROBE && active) activatedAt.current = performance.now()
  }, [active])
  useFrame(() => {
    if (!PERF_PROBE) return
    gl.info.reset()
    if (activatedAt.current) {
      const t0 = activatedAt.current
      activatedAt.current = 0
      requestAnimationFrame(() => window.__kp3d.switches.push(Math.round(performance.now() - t0)))
    }
  }, -1)
  return null
}

const VIEW_FOV = 35

function initialView(cx, cz, roomW, roomD, viewDir) {
  // Seen from a side wall, the room's depth is what fills the picture.
  const sideways = Math.abs(viewDir[0]) > Math.abs(viewDir[1])
  const width = sideways ? roomD : roomW, depth = sideways ? roomW : roomD
  const aspect = typeof window !== 'undefined' ? Math.max(1, Math.min(2.2, window.innerWidth / Math.max(1, window.innerHeight - 180))) : 1.6
  const halfV = THREE.MathUtils.degToRad(VIEW_FOV / 2)
  const halfH = Math.atan(Math.tan(halfV) * aspect)
  const fitW = (width / 2) / Math.tan(halfH)
  const fitH = 1.4 / Math.tan(halfV)
  const dist = Math.max(3, Math.max(fitW, fitH) + depth * 0.3)
  const dir = new THREE.Vector3(viewDir[0], 0.32, viewDir[1]).normalize()
  const target = new THREE.Vector3(cx, 0.9, cz)
  return { position: target.clone().addScaledVector(dir, dist), target }
}

function InitialView({ active, cx, cz, width, depth, walls, cabinets }) {
  const camera = useThree(state => state.camera)
  const controls = useThree(state => state.controls)
  const invalidate = useThree(state => state.invalidate)
  const done = useRef(false)
  useEffect(() => {
    if (!active || done.current || !controls) return
    done.current = true
    const segments = walls.map(w => [[w.x1 / SCALE, w.y1 / SCALE], [w.x2 / SCALE, w.y2 / SCALE]])
    const viewDir = chooseViewDirection(segments, cabinets, [cx * 1000, cz * 1000], (width + depth) * 1000)
    const { position, target } = initialView(cx, cz, width, depth, viewDir)
    camera.fov = VIEW_FOV
    camera.position.copy(position)
    camera.updateProjectionMatrix()
    controls.target.copy(target)
    controls.update()
    invalidate()
  }, [active, controls, camera, cx, cz, width, depth, walls, cabinets, invalidate])
  return null
}

function RedrawOnActivate({ active }) {
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => {
    if (active) invalidate()
  }, [active, invalidate])
  return null
}

// This scene has 4 point-light ceiling lamps plus the main directional key
// light all casting shadows -- a point light's shadow map means rendering
// the whole scene 6 times (once per cube face), so that's ~25 full shadow
// render passes in total. Three.js's default (shadowMap.autoUpdate = true)
// redoes every one of those passes on every single frame, including frames
// where the camera is the only thing that moved and nothing shadow-relevant
// (cabinet/wall positions, room size) actually changed -- which is exactly
// what happens while orbiting/zooming. Disabling autoUpdate and only
// flagging needsUpdate when the shadow-casting geometry itself changes cuts
// that from "every frame" down to "once, when it actually needs to."
function ShadowMapOnDemand({ cabinets, walls, stairs, room, quality }) {
  const gl = useThree(state => state.gl)
  const invalidate = useThree(state => state.invalidate)
  const settled = useSettled(useMemo(() => ({ cabinets, walls, stairs, room }), [cabinets, walls, stairs, room]))
  useEffect(() => {
    gl.shadowMap.autoUpdate = false
  }, [gl])
  useEffect(() => {
    gl.shadowMap.needsUpdate = true
    invalidate()
  }, [gl, settled, quality, invalidate])
  return null
}

// Rendering this scene reconciles geometry/materials for every cabinet, so it's
// not cheap. The planner keeps this component permanently mounted (see the
// comment on its wrapper in KitchenPlannerModule) so the 3D view stays in sync
// while another tab is active — but that means it would otherwise re-render on
// every unrelated state change in the parent (selecting a cabinet, switching
// tool mode, etc.), not just when its own props actually change. Memoizing
// keeps it inert unless cabinets/room/walls/elements/materials really changed.
function KitchenPlanner3D({ cabinets, room, walls = NO_ITEMS, stairs = NO_ITEMS, elements = NO_ITEMS, floorTile = 'white_large', countertopId = 'sil_white_storm', countertopMat: countertopMatProp = null, countertopThickness = 30, backsplashSegments = NO_ITEMS, backsplashHeight = 50, backsplashThickness = 20, companySlug = null, active = true, placedModels = NO_ITEMS, selectedModelId = null, onSelectModel = null, onMoveModel = null, share = false }) {
  const countertopMat = countertopMatProp || ALL_CT_MATS.find(m => m.id === countertopId) || COUNTERTOP_MATERIALS[0]
  const ROOM_H = (room?.ceilingHeight || 2800) / 1000
  const wallBodies = useMemo(() => computeWallBodies(walls, SCALE), [walls])
  const wallEls  = elements.filter(e => e.type==='window'||e.type==='door')
  const otherEls = elements.filter(e => e.type!=='window'&&e.type!=='door')

  const allX = walls.flatMap(w=>[px2m(w.x1),px2m(w.x2)])
  const allZ = walls.flatMap(w=>[px2m(w.y1),px2m(w.y2)])
  const minX = allX.length?Math.min(...allX):0
  const maxX = allX.length?Math.max(...allX):(room?.width||4000)/1000
  const minZ = allZ.length?Math.min(...allZ):0
  const maxZ = allZ.length?Math.max(...allZ):(room?.depth||3000)/1000
  const cx=(minX+maxX)/2, cz=(minZ+maxZ)/2
  const span=Math.max(maxX-minX,maxZ-minZ,2)
  const shadowHalf=span*0.8+1.2
  const keyTarget=useMemo(()=>new THREE.Object3D(),[])
  const keyLight=useRef(null)
  useEffect(()=>{
    const cam=keyLight.current?.shadow?.camera
    if(cam) cam.updateProjectionMatrix()
  },[shadowHalf,span])

  const lightPositions=[
    [cx-span*0.2,cz-span*0.2],[cx+span*0.2,cz-span*0.2],
    [cx-span*0.2,cz+span*0.2],[cx+span*0.2,cz+span*0.2],
  ]

  // Without a logged-in user, /api/inventory/materials/ needs ?company=<slug>
  // to return anything (see PublicOrTenantScopedMixin) — callers with no
  // session (the public share view, the public catalog browser) must pass
  // their manufacturer's slug or every front falls back to a flat color.
  const textureMap = useMaterialTextureMap(companySlug)

  // drei's <ContactShadows> defaults to re-rendering its own blurred shadow
  // pass every single frame forever (frames=Infinity), even though the
  // cabinets casting it aren't moving while you just orbit the camera. This
  // fingerprint changes only when something that actually affects the
  // ground shadow's shape changes (a cabinet's position/size/rotation, or
  // one being added/removed) -- used as the component's `key` below so it
  // renders once to pick up the change (frames=1) and otherwise stays a
  // static, cached texture while the camera moves.
  const shadowFingerprint = useMemo(
    () => cabinets.map(c => `${c.id}:${c.x}:${c.y}:${c.width}:${c.depth}:${c.height}:${c.rotation||0}:${c.elevation||0}`).join('|'),
    [cabinets]
  )

  const settledShadowFingerprint = useSettled(shadowFingerprint)
  const batchVersion = useMemo(() => ({ cabinets, countertopMat, countertopThickness, textureMap, backsplashSegments, backsplashHeight, backsplashThickness }),
    [cabinets, countertopMat, countertopThickness, textureMap, backsplashSegments, backsplashHeight, backsplashThickness])

  const { t } = useTranslation()
  // The browser can drop the WebGL context (most often iOS Safari under memory
  // pressure); without this the canvas just goes blank with no explanation.
  const [contextLost, setContextLost] = useState(false)

  // Open fronts mode: [{ id, keys }] per open cabinet, oldest first. Opening a
  // front on a 4th cabinet closes the one opened first.
  const [openMode, setOpenMode] = useState(false)
  const [openCabs, setOpenCabs] = useState([])
  const [doorsSettled, setDoorsSettled] = useState(true)
  useEffect(() => {
    if (openMode) { setDoorsSettled(false); return undefined }
    const id = setTimeout(() => setDoorsSettled(true), FRONT_CLOSE_MS + 200)
    return () => clearTimeout(id)
  }, [openMode])
  const toggleFront = useCallback((cabId, key) => {
    setOpenCabs(prev => {
      const entry = prev.find(e => e.id === cabId)
      if (!entry) return [...prev, { id: cabId, keys: [key] }].slice(-MAX_OPEN_CABINETS)
      const keys = entry.keys.includes(key) ? entry.keys.filter(k => k !== key) : [...entry.keys, key]
      return keys.length === 0
        ? prev.filter(e => e.id !== cabId)
        : prev.map(e => (e.id === cabId ? { ...e, keys } : e))
    })
  }, [])
  const toggleOpenMode = () => {
    setOpenMode(on => !on)
    setOpenCabs([])
    document.body.style.cursor = ''
  }
  const userQuality = useRef(storedQuality())
  const [quality, setQualityState] = useState(() => userQuality.current || defaultQuality())
  const wrapRef = useRef(null)
  const [fitH, setFitH] = useState(null)
  useEffect(() => {
    if (!active) return undefined
    const fit = () => {
      const el = wrapRef.current
      if (!el) return
      const top = el.getBoundingClientRect().top
      if (top < 0 || top > window.innerHeight * 0.6) return
      setFitH(Math.max(360, Math.round(window.innerHeight - top - 12)))
    }
    fit()
    const t1 = setTimeout(fit, 120)
    const t2 = setTimeout(fit, 600)
    window.addEventListener('resize', fit)
    return () => { clearTimeout(t1); clearTimeout(t2); window.removeEventListener('resize', fit) }
  }, [active])
  const setQuality = useCallback((q) => {
    userQuality.current = q
    setQualityState(q)
    try { localStorage.setItem(QUALITY_KEY, q) } catch { void 0 }
  }, [])
  const qs = QUALITY_SETTINGS[quality]
  // Open fronts mode renders without ambient occlusion, so the
  // extra panels of opened cabinets don't slow the view down.
  const aoWanted = qs.ao && !openMode
  const aoPass = useRef(null)
  const aoWantedRef = useRef(aoWanted)
  aoWantedRef.current = aoWanted
  useEffect(() => {
    if (aoPass.current) aoPass.current.enabled = aoWanted
  }, [aoWanted])
  const setAoPass = useCallback((pass) => {
    aoPass.current = pass
    if (pass) pass.enabled = aoWantedRef.current
  }, [])
  const effects = useMemo(() => (
    <EffectComposer multisampling={qs.msaa}>
      <N8AO ref={setAoPass} aoRadius={0.35} distanceFalloff={1.0} intensity={2.2} aoSamples={qs.aoSamples} denoiseSamples={qs.denoiseSamples} denoiseRadius={12} color="#0a0603" halfRes={qs.halfRes} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  ), [qs, setAoPass])
  const contactShadows = useMemo(() => (
    <ContactShadows
      name={settledShadowFingerprint}
      frames={1}
      position={[cx, 0.004, cz]}
      width={maxX - minX + 1} height={maxZ - minZ + 1}
      far={0.9} blur={1.6} opacity={0.62}
      resolution={512} color="#150800"
    />
  ), [settledShadowFingerprint, cx, cz, maxX, minX, maxZ, minZ])

  return (
    <div ref={wrapRef} style={{width:'100%',height:fitH ? fitH + 'px' : 'calc(100vh - 180px)',borderRadius:12,overflow:'hidden',border:'1px solid #ddd',position:'relative'}}>
      {contextLost && (
        <div style={{position:'absolute',inset:0,zIndex:1,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:8,background:'#ddd9d3',textAlign:'center',padding:24,fontFamily:'Inter, sans-serif'}}>
          <div style={{fontWeight:700,color:'#1A1A1A'}}>{t('kitchenPlannerModule.view3dFailed')}</div>
          <div style={{fontSize:13,color:'#555'}}>{t('kitchenPlannerModule.view3dLostHint')}</div>
          <button onClick={() => window.location.reload()} style={{marginTop:8,padding:'8px 18px',borderRadius:8,border:'none',background:'#C8902A',color:'#fff',fontWeight:700,cursor:'pointer'}}>
            {t('kitchenPlannerModule.view3dReload')}
          </button>
        </div>
      )}
      <button type="button" onClick={toggleOpenMode} aria-pressed={openMode}
        style={{position:'absolute',top:12,right:12,zIndex:2,padding:'8px 14px',borderRadius:8,
          border: openMode ? '1px solid #C8902A' : '1px solid #ccc',
          background: openMode ? '#C8902A' : 'rgba(255,255,255,0.92)', color: openMode ? '#fff' : '#1A1A1A',
          fontWeight:600,fontSize:13,cursor:'pointer',fontFamily:'Inter, sans-serif'}}>
        {openMode ? t('kitchenPlannerModule.openFrontsOn') : t('kitchenPlannerModule.openFronts')}
      </button>
      <div role="group" aria-label={t('kitchenPlannerModule.quality3d')}
        style={{position:'absolute',top:12,left:12,zIndex:2,display:'flex',borderRadius:8,overflow:'hidden',border:'1px solid #ccc',
          background:'rgba(255,255,255,0.92)',fontFamily:'Inter, sans-serif'}}>
        {QUALITIES.map(q => (
          <button key={q} type="button" onClick={() => setQuality(q)} aria-pressed={quality === q}
            style={{padding:'8px 12px',border:'none',fontSize:13,fontWeight:600,cursor:'pointer',
              background: quality === q ? '#C8902A' : 'transparent', color: quality === q ? '#fff' : '#1A1A1A'}}>
            {t(`kitchenPlannerModule.quality${q[0].toUpperCase()}${q.slice(1)}`)}
          </button>
        ))}
      </div>
      {openMode && (
        <div style={{position:'absolute',top:54,right:12,zIndex:2,padding:'6px 10px',borderRadius:8,
          background:'rgba(255,255,255,0.92)',color:'#555',fontSize:12,maxWidth:240,fontFamily:'Inter, sans-serif'}}>
          {t('kitchenPlannerModule.openFrontsHint', { count: MAX_OPEN_CABINETS })}
        </div>
      )}
      <Canvas shadows="percentage"
        dpr={qs.dpr}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); setContextLost(true) })
          if (!userQuality.current && weakGpu(gl)) setQualityState('low')
        }}
        frameloop={active ? 'demand' : 'never'}
        camera={{position:[cx+span*0.8,span*1.2,cz+span*1.8],fov:VIEW_FOV}}
        // The postprocessing pipeline below (EffectComposer with
        // multisampling={4}) renders to its own off-screen target and does
        // its own antialiasing there -- the WebGL context's native
        // antialias only affects a direct-to-canvas draw, so with
        // postprocessing active it was pure wasted GPU work on every frame.
        gl={{antialias:false,outputColorSpace:THREE.SRGBColorSpace}}
        // Lets AdaptiveDpr/AdaptiveEvents below automatically render at a
        // lower resolution while orbiting/zooming (when sustained frame
        // time drops below this threshold) and snap back to full
        // resolution once the camera settles -- this scene's ambient
        // occlusion + shadows + contact shadows are GPU-heavy enough that
        // rendering them at full res on every single frame of a drag-to-
        // orbit gesture was the "lags then catches up" stutter here; this
        // is the standard react-three-fiber pattern for that, not a
        // one-off hack.
        performance={{ min: 0.5, debounce: 250 }}>
        <RedrawOnActivate active={active} />
        <InitialView active={active} cx={cx} cz={cz} width={maxX - minX} depth={maxZ - minZ} walls={walls} cabinets={cabinets} />
        {PERF_PROBE && <PerfProbe active={active} />}
        <PrecompileWhileHidden active={active} cabinets={cabinets} />
        <ShadowMapOnDemand cabinets={cabinets} walls={walls} stairs={stairs} room={room} quality={quality} />
        <WorkingMode aoPass={aoPass} aoWanted={aoWanted} />
        <AdaptiveDpr pixelated />
        <AdaptiveEvents />
        <color attach="background" args={['#ddd9d3']} />
        <fog attach="fog" args={['#ddd9d3',14,30]} />

        {/* --- Lighting --- */}
        <ambientLight intensity={0.2} color="#fff8f0" />
        {/* Key light from upper-right */}
        <primitive object={keyTarget} position={[cx,0,cz]} />
        <directionalLight ref={keyLight} position={[cx+span,span*2,cz+span]} target={keyTarget} intensity={1.1} color="#fffaf0" castShadow={qs.shadows}
          shadow-mapSize={[1024,1024]} shadow-camera-left={-shadowHalf} shadow-camera-right={shadowHalf}
          shadow-camera-top={shadowHalf} shadow-camera-bottom={-shadowHalf} shadow-camera-near={0.1} shadow-camera-far={span*5}
          shadow-bias={-0.0002} shadow-normalBias={0.01} />
        {/* Cool fill from opposite side */}
        <directionalLight position={[cx-span,span*0.8,cz-span]} intensity={0.25} color="#dce8ff" />
        {/* Hemisphere for sky/ground gradient */}
        <hemisphereLight skyColor="#fff5e0" groundColor="#b8966a" intensity={0.3} />
        {/* Ceiling spot lights */}
        {lightPositions.map(([lx,lz],i)=><CeilingLight key={i} x={lx} z={lz} roomH={ROOM_H} />)}

        {/* --- Scene geometry --- */}
        <Floor cx={cx} cz={cz} width={room?.width||4000} depth={room?.depth||3000} floorTile={floorTile} />
        {walls.map((w,i)=><Wall3D key={w.id || i} wall={w} body={wallBodies[i]} roomH={ROOM_H} elements={elements} wallIndex={i} />)}
        {stairs.map(st=>(st.shape==='L-winder'||st.shape==='U-winder')
          ? <WinderStair3D key={st.id} stair={st} textureMap={textureMap} />
          : <Stair3D key={st.id} stair={st} textureMap={textureMap} />)}
        {wallEls.map(el=>el.type==='window'
          ?<WindowElement key={el.id} el={el}/>
          :<DoorElement key={el.id} el={el}/>)}
        {otherEls.map(el=><OtherElement key={el.id} el={el} roomH={ROOM_H}/>)}
        <TextureLimitContext.Provider value={qs.texturePx}>
        <StaticBatch enabled={!openMode && doorsSettled} version={batchVersion}>
        {cabinets.map(cab=>{
          return <Cabinet key={cab.id} cab={cab} countertopMat={countertopMat} countertopThickness={countertopThickness} textureMap={textureMap} roomHeightMm={ROOM_H * 1000}
            openMode={openMode} openKeys={openCabs.find(e => e.id === cab.id)?.keys || NO_OPEN_KEYS} onToggleFront={toggleFront}/>
        })}
        {backsplashSegments.map(seg => (
          <Backsplash3D key={seg.id} seg={seg} cabinets={cabinets} countertopMat={countertopMat}
            countertopThickness={countertopThickness} backsplashHeightDefault={backsplashHeight}
            backsplashThicknessMm={backsplashThickness} textureMap={textureMap} />
        ))}
        <SkirtingCornerJoins cabinets={cabinets} countertopMat={countertopMat} />
        </StaticBatch>
        </TextureLimitContext.Provider>
        {placedModels.length > 0 && (
          <PlacedModels3D items={placedModels} cabinets={cabinets} countertopThickness={countertopThickness} quality={quality} share={share}
            selectedId={selectedModelId} onSelect={onSelectModel} onMove={onMoveModel} />
        )}

        {/* --- Contact shadows: soft ground shadow under all cabinets ---
            key+frames={1}: render once per actual layout change, not every frame. */}
        {contactShadows}

        {/* Self-hosted apartment HDRI (warm indoor reflections) — drei's preset="apartment"
            fetches this same file from raw.githubusercontent.com at runtime, which is prone
            to intermittent 503s and crashes the whole page when it fails. */}
        <EnvFallback fallback={<Environment files="/lebombo_1k.hdr" intensity={0.6} />}>
          <Environment files={ENV_GAINMAP} intensity={0.6} />
        </EnvFallback>
        <EnvReadyRedraw />

        <OrbitControls target={[cx,0.9,cz]} minPolarAngle={0.05} maxPolarAngle={Math.PI/1.8} minDistance={0.5} maxDistance={35} enableDamping dampingFactor={0.05} makeDefault regress />
        {effects}

      </Canvas>
    </div>
  )
}

export default React.memo(KitchenPlanner3D)
// bust Tue Jun 30 00:58:27 PDT 2026
// bust Tue Jun 30 02:22:58 PDT 2026
