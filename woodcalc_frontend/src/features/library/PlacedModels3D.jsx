import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { loadModel } from './modelLoader'
import { cabinetSurfaces, itemSize, mountOf, visiblePlaced } from './placement'
import { centroid, groupByFile, instanceMatrix, itemMatrix, sceneBounds, sceneMeshes, wantsLod, INSTANCE_FROM } from './instancing'
import { GLOW_COLOR, glowMode, glowsFor, lightSlots, looksKey, materialFor } from './materials'

const boundsCache = new WeakMap()
const boundsOf = (gltf) => {
  if (!boundsCache.has(gltf)) boundsCache.set(gltf, { bbox: sceneBounds(gltf.scene), meshes: sceneMeshes(gltf.scene, gltf.parser?.associations) })
  return boundsCache.get(gltf)
}

function useGltf(url, keepPrevious = false) {
  const [state, setState] = useState({ url: null, gltf: null, failed: false })
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    let live = true
    loadModel(url).then(
      (gltf) => { if (live) { setState({ url, gltf, failed: false }); invalidate() } },
      () => { if (live) { setState({ url, gltf: null, failed: true }); invalidate() } },
    )
    return () => { live = false }
  }, [url, invalidate])
  if (state.url === url) return state
  return keepPrevious && state.gltf ? { gltf: state.gltf, failed: false } : { gltf: null, failed: false }
}

function Placeholder({ item, failed, onPointerDown }) {
  const { w, h, d } = itemSize(item)
  const m = useMemo(() => itemMatrix(item), [item])
  return (
    <group matrix={m} matrixAutoUpdate={false} onPointerDown={(e) => onPointerDown(e, item.id)}>
      <mesh position={[0, h / 2000, 0]}>
        <boxGeometry args={[w / 1000, h / 1000, d / 1000]} />
        <meshStandardMaterial color={failed ? '#c0392b' : '#b9ad9c'} transparent opacity={0.35} />
      </mesh>
    </group>
  )
}

function SingleModel({ item, gltf, shadows, quality, onPointerDown }) {
  const { bbox, meshes } = boundsOf(gltf)
  const glow = glowMode(meshes, glowsFor(item))
  const mats = meshes.map(({ mesh, matIndex }) => materialFor(mesh.material, matIndex, item, quality, glow))
  const root = useMemo(() => {
    const g = new THREE.Group()
    for (const { mesh } of meshes) {
      const c = new THREE.Mesh(mesh.geometry, mesh.material)
      c.matrixAutoUpdate = false
      g.add(c)
    }
    return g
  }, [meshes])
  useLayoutEffect(() => {
    root.children.forEach((c, i) => {
      c.material = mats[i]
      c.matrix.copy(instanceMatrix(item, bbox, meshes[i].local))
      c.castShadow = shadows
      c.receiveShadow = shadows
      c.userData.placedId = item.id
    })
  }, [root, item, bbox, meshes, shadows, mats])
  return <primitive object={root} onPointerDown={(e) => onPointerDown(e, item.id)} />
}

function InstancedModel({ items, gltf, shadows, quality, onPointerDown }) {
  const { bbox, meshes } = boundsOf(gltf)
  const glow = glowMode(meshes, glowsFor(items[0]))
  const refs = useRef([])
  const invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => {
    refs.current.forEach((im, k) => {
      if (!im) return
      items.forEach((it, i) => im.setMatrixAt(i, instanceMatrix(it, bbox, meshes[k].local)))
      im.count = items.length
      im.instanceMatrix.needsUpdate = true
      im.computeBoundingSphere()
    })
    invalidate()
  }, [items, bbox, meshes, invalidate])
  return (
    <group>
      {meshes.map(({ mesh, matIndex }, k) => (
        <instancedMesh key={`${k}-${items.length}`} ref={(el) => { refs.current[k] = el }}
          args={[mesh.geometry, materialFor(mesh.material, matIndex, items[0], quality, glow), items.length]} castShadow={shadows} receiveShadow={shadows}
          onPointerDown={(e) => { if (e.instanceId != null) onPointerDown(e, items[e.instanceId].id) }} />
      ))}
    </group>
  )
}

function ModelSet({ items, shadows, quality, onPointerDown }) {
  const file = items[0].snapshot.file
  const lod = items[0].snapshot.lod_file || null
  const [far, setFar] = useState(() => !!lod && quality === 'low')
  const center = useMemo(() => new THREE.Vector3(...centroid(items)), [items])
  useFrame(({ camera }) => {
    if (!lod) return
    const next = wantsLod(camera.position.distanceTo(center), far, quality)
    if (next !== far) setFar(next)
  })
  const { gltf, failed } = useGltf(far && lod ? lod : file, true)
  if (!gltf) return items.map((it) => <Placeholder key={it.id} item={it} failed={failed} onPointerDown={onPointerDown} />)
  if (items.length >= INSTANCE_FROM) return <InstancedModel items={items} gltf={gltf} shadows={shadows} quality={quality} onPointerDown={onPointerDown} />
  return <SingleModel item={items[0]} gltf={gltf} shadows={shadows} quality={quality} onPointerDown={onPointerDown} />
}

function PendantLights({ items, quality }) {
  return lightSlots(items, quality).map((it) => (
    <pointLight key={it.id} position={[(Number(it.x) || 0) / 1000, (Number(it.z) || 0) / 1000 - 0.05, (Number(it.y) || 0) / 1000]}
      color={GLOW_COLOR} intensity={1.6} distance={3.5} decay={2} castShadow={false} />
  ))
}

function SelectionBox({ item }) {
  const { w, h, d } = itemSize(item)
  const m = useMemo(() => itemMatrix(item), [item])
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(w / 1000 + 0.01, h / 1000 + 0.01, d / 1000 + 0.01)), [w, h, d])
  return (
    <group matrix={m} matrixAutoUpdate={false}>
      <lineSegments geometry={geo} position={[0, h / 2000, 0]}>
        <lineBasicMaterial color="#C8902A" />
      </lineSegments>
    </group>
  )
}

const ray = new THREE.Raycaster()
const ndc = new THREE.Vector2()
const hit = new THREE.Vector3()

function planeHit(camera, height) {
  ray.setFromCamera(ndc, camera)
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -height)
  return ray.ray.intersectPlane(plane, hit) ? { x: hit.x * 1000, y: hit.z * 1000, t: ray.ray.origin.distanceTo(hit) } : null
}

function surfaceHit(camera, cabinets, countertopThickness) {
  let best = null
  for (const cab of cabinets) {
    for (const s of cabinetSurfaces(cab, countertopThickness)) {
      const p = planeHit(camera, s.z / 1000)
      if (!p) continue
      const c = { x: Number(cab.x) + Number(cab.width) / 2, y: Number(cab.y) + Number(cab.depth) / 2 }
      const a = ((Number(cab.rotation) || 0) * Math.PI) / 180
      const dx = p.x - c.x, dy = p.y - c.y
      const lx = dx * Math.cos(a) + dy * Math.sin(a), ly = -dx * Math.sin(a) + dy * Math.cos(a)
      if (lx < s.x0 || lx > s.x1 || ly < s.y0 || ly > s.y1) continue
      if (!best || p.t < best.t) best = { ...p, z: s.z }
    }
  }
  return best
}

export default function PlacedModels3D({ items, cabinets, countertopThickness = 30, quality = 'standard', share = false, selectedId = null, onSelect = null, onMove = null }) {
  const shown = useMemo(() => visiblePlaced(items, { quality, share, view: '3d' }), [items, quality, share])
  const groups = useMemo(() => [...groupByFile(shown, (it) => looksKey(it, { glow: glowsFor(it) })).entries()], [shown])
  const shadows = quality !== 'low'
  const { camera, gl, controls, invalidate } = useThree()
  const drag = useRef(null)
  const live = useRef({ items: shown, cabinets, countertopThickness, onMove })
  live.current = { items: shown, cabinets, countertopThickness, onMove }

  useEffect(() => {
    const el = gl.domElement
    const move = (ev) => {
      const d = drag.current
      if (!d) return
      const r = el.getBoundingClientRect()
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
      const { items: cur, cabinets: cabs, countertopThickness: ct, onMove: mv } = live.current
      const it = cur.find((m) => m.id === d.id)
      if (!it || !mv) return
      const mount = mountOf(it)
      const s = mount === 'surface' && !it.fitted ? surfaceHit(camera, cabs, ct) : null
      const p = s || planeHit(camera, (mount === 'wall' || mount === 'ceiling') && !it.fitted ? (Number(it.z) || 0) / 1000 : 0)
      if (!p) return
      mv(d.id, { x: p.x, y: p.y }, s ? s.z : null)
      invalidate()
    }
    const up = () => {
      if (!drag.current) return
      drag.current = null
      if (controls) controls.enabled = true
    }
    el.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { el.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [gl, camera, controls, invalidate])

  const onPointerDown = (e, id) => {
    if (!onSelect) return
    e.stopPropagation()
    onSelect(id)
    if (!onMove || shown.find((m) => m.id === id)?.locked) return
    drag.current = { id }
    if (controls) controls.enabled = false
  }

  const selected = shown.find((m) => m.id === selectedId)
  return (
    <group name="placed-models">
      {groups.map(([key, list]) => <ModelSet key={key} items={list} shadows={shadows} quality={quality} onPointerDown={onPointerDown} />)}
      <PendantLights items={shown} quality={quality} />
      {selected && <SelectionBox item={selected} />}
    </group>
  )
}
