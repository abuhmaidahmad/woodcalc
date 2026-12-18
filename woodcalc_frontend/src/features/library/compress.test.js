import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { Document, WebIO } from '@gltf-transform/core'
import { compressGlb, LOD_MIN_TRIANGLES } from './compress'
import { inspectGlb } from './glbCheck'

const fixture = (name) => {
  const b = readFileSync(new URL(`../../../../woodcalc_backend/library/test_models/${name}`, import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
}

async function denseGrid(cols, rows, materials = ['Seat fabric', 'Legs']) {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const pos = []
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) pos.push(i / cols * 0.5, Math.sin(i / 3) * 0.02 + j / rows * 0.9, Math.cos(j / 4) * 0.02)
  const idx = []
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1
    idx.push(a, b, d, a, d, c)
  }
  const position = doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer)
  const indices = doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buffer)
  const mesh = doc.createMesh()
  materials.forEach((name, k) => {
    const prim = doc.createPrimitive().setAttribute('POSITION', position).setIndices(k === 0 ? indices : doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx.slice(0, 6))).setBuffer(buffer))
    prim.setMaterial(doc.createMaterial(name))
    mesh.addPrimitive(prim)
  })
  doc.createScene().addChild(doc.createNode().setMesh(mesh))
  const out = await new WebIO().writeBinary(doc)
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength)
}

describe('browser compression', () => {
  it('packs a dense model with Meshopt, keeps its size and makes a low-detail copy', async () => {
    const src = await denseGrid(100, 50)
    const before = inspectGlb(src)
    expect(before.triangles).toBeGreaterThanOrEqual(LOD_MIN_TRIANGLES)
    expect(before.materials).toEqual(['Seat fabric', 'Legs'])
    const r = await compressGlb(src)
    expect(r.compressed).toBe(true)
    expect(r.check.compression).toEqual(['EXT_meshopt_compression'])
    expect(r.check.file_size).toBeLessThan(before.file_size)
    expect(r.check.triangles).toBe(before.triangles)
    r.check.bbox_m.forEach((v, k) => expect(Math.abs(v - before.bbox_m[k])).toBeLessThan(0.002))
    expect(r.check.materials).toEqual(['Seat fabric', 'Legs'])
    expect(r.lod.check.triangles).toBeLessThan(before.triangles * 0.5)
    expect(r.lod.check.compression).toEqual(['EXT_meshopt_compression'])
    r.lod.check.bbox_m.forEach((v, k) => expect(Math.abs(v - before.bbox_m[k])).toBeLessThan(0.02))
  }, 30000)

  it('makes no low-detail copy of a simple model and keeps a file that would grow', async () => {
    const src = fixture('fridge.glb')
    const r = await compressGlb(src)
    expect(r.lod).toBeNull()
    expect(r.buffer.byteLength).toBeLessThanOrEqual(src.byteLength)
    expect(r.check.bbox_m.map((v) => Math.round(v * 1000))).toEqual([600, 850, 600])
  }, 30000)

  it('reads the size of a Meshopt file the same way as the server', () => {
    const r = inspectGlb(fixture('fridge_meshopt.glb'))
    expect(r.compression).toEqual(['EXT_meshopt_compression'])
    expect(r.bbox_m.map((v) => Math.round(v * 1000))).toEqual([600, 850, 600])
  })
})
