import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { evaluate, rectangleSource } from './editorOps'
import { evaluateFeatures } from './features'
import {
  addSegment, hasCurve, newFeature, nextFeatureId, pathPoints, removeSegment, setField, setPathPoint, setSegmentArc, setSegmentKind,
  shiftFeatures,
} from './grooveOps'
import { outlinePatch } from './builderOps'
import GroovesEditor from './GroovesEditor'

const rect = (w, h) => evaluate(rectangleSource(w, h)).outline
const render = (el) => renderToString(<LanguageProvider>{el}</LanguageProvider>).replace(/<!-- -->/g, '')

describe('groove editing ops', () => {
  const outline = rect(600, 800)

  it('adds a fill array with the default 90 degree V and 30 mm spacing that validates', () => {
    const f = newFeature('flute_array', [], outline)
    expect(f).toMatchObject({ id: 'g1', profile: 'v', angle: 90, spacing: 30, count: null, direction: 'vertical', depth: 3 })
    const r = evaluateFeatures([f], outline, 18)
    expect(r.error).toBeNull()
    expect(r.resolved[0].grooves).toHaveLength(19)
  })

  it('adds a V-groove across the middle of the part and picks a free id', () => {
    const first = newFeature('flute_array', [], outline)
    const f = newFeature('v_groove', [first], outline)
    expect(f.id).toBe('g2')
    expect(pathPoints(f)).toEqual([[0, 400], [600, 400]])
    expect(nextFeatureId([{ id: 'g1' }, { id: 'g3' }])).toBe('g2')
  })

  it('switches profile and direction fields cleanly', () => {
    const f = newFeature('flute_array', [], outline)
    const flat = setField(f, 'profile', 'flat')
    expect(flat.width).toBe(6)
    expect('angle' in flat).toBe(false)
    expect(setField(flat, 'profile', 'v').angle).toBe(90)
    const angled = setField(f, 'direction', 'angle')
    expect(angled.direction_angle).toBe(45)
    expect('direction_angle' in setField(angled, 'direction', 'vertical')).toBe(false)
    const g = setField(newFeature('v_groove', [], outline), 'type', 'groove')
    expect(g).toMatchObject({ type: 'groove', profile: 'flat', width: 6 })
    expect(evaluateFeatures([g], outline, 18).error).toBeNull()
  })

  it('edits path points and segments with typed values', () => {
    let f = newFeature('v_groove', [], outline)
    f = setPathPoint(f, 1, [300.004, 400])
    expect(pathPoints(f)[1]).toEqual([300, 400])
    f = addSegment(f)
    expect(pathPoints(f)).toHaveLength(3)
    f = setPathPoint(f, 2, [300, 700])
    f = setSegmentKind(f, 1, 'arc')
    expect(f.path.segments[1]).toMatchObject({ type: 'arc', radius: 300, large: false, clockwise: false })
    f = setSegmentArc(f, 1, { radius: 200 })
    expect(f.path.segments[1].radius).toBe(200)
    expect(evaluateFeatures([f], outline, 18).error).toBeNull()
    expect(removeSegment(f, 1).path.segments).toHaveLength(1)
  })

  it('reports a groove dragged outside the outline', () => {
    const f = setPathPoint(newFeature('v_groove', [], outline), 1, [700, 400])
    const r = evaluateFeatures([f], outline, 18)
    expect(r.error.code).toBe('outside')
    expect(r.error.message).toMatch(/^V-groove 1 runs outside the outline near/)
  })

  it('shifts explicit paths with the outline and leaves arrays alone', () => {
    const v = newFeature('v_groove', [], outline)
    const a = newFeature('flute_array', [v], outline)
    const [sv, sa] = shiftFeatures([v, a], [10, -5])
    expect(pathPoints(sv)).toEqual([[10, 395], [610, 395]])
    expect(sa).toEqual(a)
    expect(shiftFeatures([v], [0, 0])[0]).toBe(v)
  })

  it('outlinePatch shifts groove paths when an outline edit moves the shape', () => {
    const source = { ...rectangleSource(600, 800), contour: rectangleSource(600, 800).contour.map((s) => ({ ...s, to: [s.to[0] - 50, s.to[1]] })), start: [-50, 0] }
    const result = evaluate(source)
    const v = newFeature('v_groove', [], outline)
    const part = { id: 1, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, features: [v] }
    const patch = outlinePatch(part, result.source, result)
    if (result.shift[0] || result.shift[1]) {
      expect(patch.remote.features[0].path.from).toEqual([v.path.from[0] + result.shift[0], v.path.from[1] + result.shift[1]])
    } else {
      expect(patch.remote.features).toBeUndefined()
    }
    expect(hasCurve(outline)).toBe(false)
  })
})

describe('GroovesEditor', () => {
  const outline = rect(600, 800)
  const array = newFeature('flute_array', [], outline)
  const part = { id: 7, outline, thickness: 18, features: [array] }

  it('previews every groove of the array on the canvas and shows totals', () => {
    const html = render(<GroovesEditor part={part} />)
    expect(html).toContain('data-testid="grooves-editor"')
    expect(html.match(/stroke-width="6"/g)).toHaveLength(19)
    expect(html).toContain('19 grooves · 15200 mm')
    expect(html).toContain('19 grooves, total length 15200 mm, cut width 6 mm')
  })

  it('shows typed fields for depth, spacing and offset, and the undo buttons', () => {
    const html = render(<GroovesEditor part={part} />)
    ;['groove-depth', 'groove-spacing', 'groove-offset', 'groove-bit'].forEach((id) => expect(html).toContain(`data-testid="${id}"`))
    expect(html).toContain('Undo')
    expect(html).toContain('Redo')
    expect(html).toContain('Add groove array')
  })

  it('shows path handles with 44 px targets and typed point fields for a V-groove', () => {
    const v = newFeature('v_groove', [], outline)
    const html = render(<GroovesEditor part={{ ...part, features: [v] }} />)
    expect(html.match(/data-groove-point=/g)).toHaveLength(2)
    expect(html.match(/r="22"/g).length).toBeGreaterThanOrEqual(2)
    expect(html).toContain('data-testid="groove-point-1-x"')
  })

  it('shows the error for grooves deeper than the part', () => {
    const html = render(<GroovesEditor part={{ ...part, features: [{ ...array, depth: 18 }] }} />)
    expect(html).toContain('data-testid="groove-error"')
    expect(html).toContain('Groove array 1: depth 18 mm must be less than the part thickness 18 mm.')
  })

  it('hides editing in read-only mode', () => {
    const html = render(<GroovesEditor part={part} readOnly />)
    expect(html).not.toContain('add-groove-array')
    expect(html).not.toContain('remove-groove')
  })
})
