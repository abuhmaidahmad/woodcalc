import { OutlineError, TOL } from './outline'
import { V_ANGLES, cleanFeatures, cutWidth, fmt, grooveLength, resolveFeatures } from './features'
import { evaluate, rectangleSource } from './editorOps'

export const CLADDING_KEY = 'cladding'
export const CLADDING_VERSION = 1
export const MODES = ['strips', 'sheet']
export const TREATMENTS = ['open', 'insert', 'vgroove']
export const SIDES = ['convex', 'concave']
export const CURVE_BY = ['depth', 'radius']
export const MAX_SIZE = 20000
export const MAX_PATTERN = 20
export const MAX_STRIPS = 300
export const MAX_GAP = 200
export const DEFAULT_MIN_STRIP_MM = 40
export const DEFAULT_GAP_COLOR = '#1c1917'
const MAX_BIT_NAME = 60
const BACKING_MM = 2
const INSERT_RECESS_MM = 2
const COLOR = /^#[0-9a-fA-F]{6}$/

export const r2 = (v) => Math.floor(v * 100 + 0.5) / 100
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const isInt = (v) => typeof v === 'number' && Number.isInteger(v)
const deg = (rad) => (rad * 180) / Math.PI

function fail(message, field) {
  throw new OutlineError('bad_value', message, field ? { field } : {})
}

function number(raw, key, where, { positive = true, maximum = MAX_SIZE, required = true, fallback = null, minimum = null } = {}) {
  const v = raw && typeof raw === 'object' ? raw[key] : undefined
  if (v == null || v === '') {
    if (required) fail(`${where}: ${key} is required.`, key)
    return fallback
  }
  if (!isNum(v)) fail(`${where}: ${key} must be a number.`, key)
  if (positive && v <= 0) fail(`${where}: ${key} must be greater than 0.`, key)
  if (minimum != null && v < minimum) fail(`${where}: ${key} must be at least ${fmt(minimum)}.`, key)
  if (maximum != null && v > maximum) fail(`${where}: ${key} must be at most ${fmt(maximum)}.`, key)
  return v
}

function text(raw, key, where) {
  const v = raw[key] || ''
  if (typeof v !== 'string' || v.length > MAX_BIT_NAME) fail(`${where}: ${key} must be a text of at most ${MAX_BIT_NAME} characters.`, key)
  return v.trim()
}

function obj(raw, key) {
  const v = raw[key]
  if (v == null) return null
  if (typeof v !== 'object' || Array.isArray(v)) fail(`${key} must be an object.`, key)
  return v
}

function cleanLayout(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('layout must be an object with widths or count.', 'layout')
  if (raw.count != null && raw.count !== '') {
    if (!isInt(raw.count) || raw.count < 1 || raw.count > MAX_STRIPS) fail(`Layout: count must be a whole number from 1 to ${MAX_STRIPS}.`, 'layout')
    return { count: raw.count }
  }
  const { widths } = raw
  if (!Array.isArray(widths) || !widths.length) fail('Layout: enter at least one strip width, or a count.', 'layout')
  if (widths.length > MAX_PATTERN) fail(`Layout: at most ${MAX_PATTERN} widths in the pattern.`, 'layout')
  widths.forEach((w, i) => { if (!isNum(w) || w <= 0 || w > 5000) fail(`Layout: width ${i + 1} must be a number from 1 to 5000 mm.`, 'layout') })
  return { widths: [...widths] }
}

function cleanCurve(raw, width) {
  if (raw == null) return null
  const by = raw.by || 'depth'
  if (!CURVE_BY.includes(by)) fail('Curve: enter the arc depth or the radius.', 'curve')
  const side = raw.side || 'convex'
  if (!SIDES.includes(side)) fail(`Curve: side must be one of ${SIDES.join(', ')}.`, 'curve')
  if (by === 'depth') {
    const depth = number(raw, 'depth', 'Curve')
    if (depth > width / 2 + TOL) fail(`Curve: the arc depth can be at most half the width (${fmt(width / 2)} mm).`, 'curve')
    return { by: 'depth', depth: Math.min(depth, width / 2), side }
  }
  const radius = number(raw, 'radius', 'Curve', { maximum: null })
  if (radius < width / 2 - TOL) fail(`Curve: the radius must be at least half the width (${fmt(width / 2)} mm).`, 'curve')
  return { by: 'radius', radius: Math.max(radius, width / 2), side }
}

export function cleanCladding(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('The cladding settings must be an object.')
  const width = number(raw, 'width', 'Cladding')
  const height = number(raw, 'height', 'Cladding')
  const mode = raw.mode || 'strips'
  if (!MODES.includes(mode)) fail(`Cladding: mode must be one of ${MODES.join(', ')}.`, 'mode')
  const material = raw.material ?? null
  if (material !== null && !isInt(material)) fail('Cladding: material must be a material id.', 'material')
  const gapRaw = obj(raw, 'gap') || {}
  const treatment = gapRaw.treatment || (mode === 'sheet' ? 'vgroove' : 'open')
  if (!TREATMENTS.includes(treatment)) fail(`Gap: treatment must be one of ${TREATMENTS.join(', ')}.`, 'gap')
  if (mode === 'sheet' && treatment !== 'vgroove') fail('Gap: one sheet shows its strips with V-grooves. Choose separate strips for open gaps or inserts.', 'gap')
  if (mode === 'strips' && treatment === 'vgroove') fail('Gap: V-grooves need the one-sheet build mode.', 'gap')
  const out = {
    version: CLADDING_VERSION,
    width,
    height,
    material,
    thickness: number(raw, 'thickness', 'Cladding', { maximum: 200, required: false }),
    mode,
    layout: cleanLayout(raw.layout),
    gap: {
      width: mode === 'sheet' ? 0 : number(gapRaw, 'width', 'Gap', { positive: false, minimum: 0, maximum: MAX_GAP, required: false, fallback: 0 }),
      treatment,
    },
    vgroove: null,
    curve: cleanCurve(obj(raw, 'curve'), width),
    flutes: null,
    trim: { top: null, bottom: null, returns: null },
    gap_color: null,
  }
  if (mode === 'sheet') {
    const v = obj(raw, 'vgroove') || {}
    const angle = v.angle ?? 90
    if (!V_ANGLES.includes(angle)) fail(`V-groove: angle must be one of ${V_ANGLES.join(', ')}.`, 'vgroove')
    out.vgroove = { angle, depth: number(v, 'depth', 'V-groove', { maximum: 200 }), bit: text(v, 'bit', 'V-groove') }
  }
  const flutes = obj(raw, 'flutes')
  if (flutes) {
    const f = {
      pitch: number(flutes, 'pitch', 'Fluted band'),
      width: number(flutes, 'width', 'Fluted band', { maximum: 500 }),
      depth: number(flutes, 'depth', 'Fluted band', { maximum: 200 }),
      bit: text(flutes, 'bit', 'Fluted band'),
      start: number(flutes, 'start', 'Fluted band', { positive: false, minimum: 0, maximum: null, required: false, fallback: 0 }),
      end: number(flutes, 'end', 'Fluted band', { maximum: null, required: false }),
    }
    if (f.width > f.pitch + TOL) fail('Fluted band: the flute width cannot be more than the pitch.', 'flutes')
    if (f.end != null && f.end <= f.start + TOL) fail('Fluted band: the end must be after the start.', 'flutes')
    out.flutes = f
  }
  const trim = obj(raw, 'trim') || {}
  ;['top', 'bottom', 'returns'].forEach((k) => { out.trim[k] = number(trim, k, 'Trim', { maximum: 2000, required: false }) })
  const color = raw.gap_color
  if (color != null && color !== '') {
    if (typeof color !== 'string' || !COLOR.test(color)) fail('Gap colour must be a colour like #1c1917.', 'gap_color')
    out.gap_color = color.toLowerCase()
  }
  return out
}

export function curveGeometry(spec) {
  const { width, curve } = spec
  if (!curve) return { chord: width, depth: 0, radius: null, angle: 0, developed: width, side: null }
  let depth
  let radius
  if (curve.by === 'depth') {
    depth = curve.depth
    radius = (width * width / 4 + depth * depth) / (2 * depth)
  } else {
    radius = curve.radius
    depth = radius - Math.sqrt(Math.max(radius * radius - width * width / 4, 0))
  }
  const angle = 2 * Math.asin(Math.min(width / (2 * radius), 1))
  return { chord: width, depth, radius, angle, developed: radius * angle, side: curve.side }
}

export function otherCurveValue(width, curve) {
  if (!curve || !isNum(width) || width <= 0) return null
  if (curve.by === 'depth') {
    const s = Number(curve.depth)
    if (!(s > 0) || s > width / 2 + TOL) return null
    return (width * width / 4 + s * s) / (2 * s)
  }
  const r = Number(curve.radius)
  if (!(r >= width / 2 - TOL)) return null
  return r - Math.sqrt(Math.max(r * r - width * width / 4, 0))
}

function stripRuns(spec, total) {
  const gap = spec.mode === 'strips' ? spec.gap.width : 0
  const { layout } = spec
  if (layout.count != null) {
    const n = layout.count
    const w = (total - (n - 1) * gap) / n
    if (w <= TOL) fail(`Layout: ${n} strips with ${fmt(gap)} mm gaps do not fit in ${fmt(total)} mm.`, 'layout')
    return Array.from({ length: n }, (_, i) => [i * (w + gap), w, w])
  }
  const { widths } = layout
  const runs = []
  let x = 0
  let i = 0
  while (x < total - TOL) {
    if (runs.length >= MAX_STRIPS) fail(`Layout: more than ${MAX_STRIPS} strips. Use wider strips.`, 'layout')
    const nominal = widths[i % widths.length]
    const w = Math.min(nominal, total - x)
    runs.push([x, w, nominal])
    x += w + gap
    i += 1
  }
  return runs
}

function arcFrame(geo, s, thickness) {
  const { radius } = geo
  const phi = (s - geo.developed / 2) / radius
  const half = geo.angle / 2
  if (geo.side === 'convex') {
    const point = [radius * Math.sin(half) + radius * Math.sin(phi), thickness + radius * Math.cos(phi) - radius * Math.cos(half)]
    return { point, t: [Math.cos(phi), -Math.sin(phi)], n: [Math.sin(phi), Math.cos(phi)], angle: deg(phi) }
  }
  const point = [radius * Math.sin(half) + radius * Math.sin(phi), thickness + radius * Math.cos(half) - radius * Math.cos(phi)]
  return { point, t: [Math.cos(phi), Math.sin(phi)], n: [-Math.sin(phi), Math.cos(phi)], angle: -deg(phi) }
}

const vec = (x, y, z) => ({ x: r2(x), y: r2(y), z: r2(z) })

function flatPlacement(geo, x0, w, y, thickness) {
  if (geo.radius == null) return [vec(x0, y, 0), vec(0, 0, 0)]
  const { point, t, n, angle } = arcFrame(geo, x0 + w / 2, thickness)
  const px = point[0] - t[0] * w / 2 - n[0] * thickness
  const pz = point[1] - t[1] * w / 2 - n[1] * thickness
  return [vec(px, y, pz), vec(0, angle, 0)]
}

function bendOf(geo, radius = null) {
  if (geo.radius == null) return {}
  return { radius: radius == null ? geo.radius : radius, side: geo.side }
}

function bentPosition(geo, radius, y, thickness) {
  const half = geo.angle / 2
  const shift = (radius - geo.radius) * Math.cos(half)
  const z = geo.side === 'convex' ? thickness + shift : thickness - shift
  return vec(geo.chord / 2 - radius * Math.sin(half), y, z)
}

function array(id, positions, spacing, groove) {
  return { id, type: 'flute_array', face: 'front', direction: 'vertical', spacing_along: 'straight', spacing, offset: positions[0], count: positions.length, ...groove }
}

function progressions(positions, spacing) {
  const runs = []
  positions.forEach((p) => {
    const last = runs[runs.length - 1]
    if (last && Math.abs(p - last[last.length - 1] - spacing) <= TOL) last.push(p)
    else runs.push([p])
  })
  return runs
}

const fluteGroove = (f) => ({ profile: 'round', width: f.width, depth: f.depth, bit: f.bit })

function bandOf(spec, total) {
  const f = spec.flutes
  if (!f) return null
  const end = f.end == null ? total : Math.min(f.end, total)
  if (end <= f.start + TOL) return null
  return [f.start, end]
}

function flutePositions(spec, total, lo, hi) {
  const f = spec.flutes
  const band = bandOf(spec, total)
  if (!band) return []
  const [start, end] = band
  const out = []
  for (let k = 0; k <= 20000; k++) {
    const x = start + f.pitch / 2 + k * f.pitch
    if (x + f.width / 2 > end + TOL) break
    if (x - f.width / 2 >= lo - TOL && x + f.width / 2 <= hi + TOL) out.push(x - lo)
  }
  return out
}

function sheetFeatures(spec, total) {
  const v = spec.vgroove
  const groove = { profile: 'v', angle: v.angle, depth: v.depth, bit: v.bit }
  const cw = cutWidth({ profile: 'v', angle: v.angle, depth: v.depth })
  const band = bandOf(spec, total)
  const { layout } = spec
  let classes
  let spacing
  if (layout.count != null) {
    const pitch = total / layout.count
    classes = [Array.from({ length: layout.count - 1 }, (_, i) => pitch * (i + 1))]
    spacing = pitch
  } else {
    const { widths } = layout
    spacing = widths.reduce((a, b) => a + b, 0)
    classes = widths.map((_, j) => {
      const first = widths.slice(0, j + 1).reduce((a, b) => a + b, 0)
      return Array.from({ length: Math.floor((total - first) / spacing + 1e-9) + 1 }, (_, k) => first + k * spacing)
    })
  }
  const features = []
  classes.forEach((positions) => {
    const keep = positions.filter((x) => x - cw / 2 >= -TOL && x + cw / 2 <= total + TOL && x < total - TOL
      && !(band && band[0] - cw / 2 - TOL <= x && x <= band[1] + cw / 2 + TOL))
    progressions(keep, spacing).forEach((run) => features.push(array(`v${features.length + 1}`, run, spacing, groove)))
  })
  const flutes = flutePositions(spec, total, 0, total)
  progressions(flutes, flutes.length ? spec.flutes.pitch : 0)
    .forEach((run) => features.push(array(`f${features.length + 1}`, run, spec.flutes.pitch, fluteGroove(spec.flutes))))
  return features
}

function stripFeatures(spec, total, x0, w) {
  const flutes = flutePositions(spec, total, x0, x0 + w)
  return progressions(flutes, flutes.length ? spec.flutes.pitch : 0)
    .map((run, i) => array(`f${i + 1}`, run, spec.flutes.pitch, fluteGroove(spec.flutes)))
}

function makePart(kind, label, role, w, h, t, grain, position, rotation, bend = null, features = null) {
  return {
    kind, label, part_role: role,
    width: r2(w), height: r2(h), thickness: r2(t),
    grain_direction: grain, features: cleanFeatures(features || []),
    position, rotation, bend: bend || {},
  }
}

function boardFits(w, h, material) {
  const bw = material.board_width
  const bh = material.board_height
  if (!bw || !bh) return true
  return (w <= bw + TOL && h <= bh + TOL) || (w <= bh + TOL && h <= bw + TOL)
}

export function rectangleOutline(w, h) {
  return evaluate(rectangleSource(w, h)).outline
}

export function buildCladding(spec, material = null, minStrip = DEFAULT_MIN_STRIP_MM) {
  const m = material || {}
  const thickness = spec.thickness || (m.board_thickness ? Number(m.board_thickness) : null)
  if (!thickness) fail('Cladding: enter a thickness, or pick a material with a board thickness.', 'thickness')
  const grain = m.has_grain ? 'height' : 'none'
  const railGrain = m.has_grain ? 'width' : 'none'
  const geo = curveGeometry(spec)
  const total = r2(geo.developed)
  const { trim } = spec
  const gap = spec.gap.width
  const bodyY = trim.bottom ? trim.bottom + gap : 0
  const bodyH = spec.height - bodyY - (trim.top ? trim.top + gap : 0)
  if (bodyH <= TOL) fail('Trim: the rails leave no height for the cladding.', 'trim')
  const warnings = []
  const parts = []
  const extras = []
  const bend = bendOf(geo)
  const flat = vec(0, 0, 0)
  const longPosition = (y) => (geo.radius == null ? vec(0, y, 0) : bentPosition(geo, geo.radius, y, thickness))
  let runs = []
  if (spec.mode === 'sheet') {
    parts.push(makePart('sheet', 'Sheet', 'decor', total, bodyH, thickness, grain, longPosition(bodyY), flat, bend, sheetFeatures(spec, total)))
  } else {
    runs = stripRuns(spec, total)
    const bit = spec.flutes ? spec.flutes.width : null
    runs.forEach(([x0, w, nominal], i) => {
      const [position, rotation] = flatPlacement(geo, x0, w, bodyY, thickness)
      const label = `Strip ${i + 1}`
      parts.push(makePart('strip', label, 'decor', w, bodyH, thickness, grain, position, rotation, null, stripFeatures(spec, total, x0, w)))
      if (w < nominal - TOL) warnings.push({ code: 'remainder', part: label, message: `${label} is cut down to ${fmt(w)} mm to finish the width.` })
      if (w < minStrip - TOL) warnings.push({ code: 'narrow_strip', part: label, message: `${label} is ${fmt(w)} mm wide, under the ${fmt(minStrip)} mm minimum strip.` })
      if (bit != null && w < bit - TOL) warnings.push({ code: 'narrower_than_bit', part: label, message: `${label} is ${fmt(w)} mm wide, narrower than the ${fmt(bit)} mm flute bit.` })
    })
  }
  if (spec.mode === 'sheet') {
    const cw = cutWidth({ profile: 'v', ...spec.vgroove })
    const { layout } = spec
    const narrow = layout.widths ? Math.min(...layout.widths) : total / layout.count
    if (narrow < cw - TOL) warnings.push({ code: 'narrower_than_bit', part: 'Sheet', message: `Strips of ${fmt(narrow)} mm are narrower than the ${fmt(cw)} mm V-groove cut.` })
  }
  if (trim.bottom) parts.push(makePart('bottom_rail', 'Bottom rail', 'trim', total, trim.bottom, thickness, railGrain, longPosition(0), flat, bend))
  if (trim.top) parts.push(makePart('top_rail', 'Top rail', 'trim', total, trim.top, thickness, railGrain, longPosition(spec.height - trim.top), flat, bend))
  if (trim.returns) {
    parts.push(makePart('left_return', 'Left return', 'trim', trim.returns, spec.height, thickness, grain, vec(0, 0, 0), vec(0, -90, 0)))
    parts.push(makePart('right_return', 'Right return', 'trim', trim.returns, spec.height, thickness, grain, vec(spec.width, 0, trim.returns), vec(0, 90, 0)))
  }
  const oversize = new Map()
  parts.forEach((p) => {
    if (boardFits(p.width, p.height, m)) return
    const key = `${p.width}x${p.height}`
    if (!oversize.has(key)) oversize.set(key, { w: p.width, h: p.height, labels: [] })
    oversize.get(key).labels.push(p.label)
  })
  oversize.forEach(({ w, h, labels }) => {
    const who = labels.length === 1 ? `${labels[0]} is` : `${labels.length} parts (${labels[0]} and others) are`
    warnings.push({ code: 'board_limit', part: labels[0], message: `${who} ${fmt(w)} x ${fmt(h)} mm, larger than the board ${fmt(m.board_width)} x ${fmt(m.board_height)} mm.` })
  })
  const resolved = []
  parts.forEach((p) => {
    if (!p.features.length) return
    try {
      resolved.push([p, resolveFeatures(p.features, rectangleOutline(p.width, p.height), p.thickness)])
    } catch (e) {
      if (!(e instanceof OutlineError)) throw e
      throw new OutlineError(e.code, `${p.label}: ${e.message}`, { field: 'grooves' })
    }
  })
  if (spec.mode === 'strips' && spec.gap.treatment === 'insert' && gap > TOL) {
    runs.slice(0, -1).forEach(([x0, w]) => {
      const [position, rotation] = flatPlacement(geo, x0 + w, gap, bodyY, thickness - INSERT_RECESS_MM)
      extras.push({ kind: 'insert', size: vec(gap, bodyH, thickness - INSERT_RECESS_MM), position, rotation, bend: {} })
    })
  }
  if (spec.gap_color && spec.mode === 'strips') {
    if (geo.radius == null) {
      extras.unshift({ kind: 'backing', size: vec(total, bodyH, BACKING_MM), position: vec(0, bodyY, -BACKING_MM), rotation: flat, bend: {} })
    } else {
      const radius = geo.side === 'convex' ? geo.radius - thickness : geo.radius + thickness
      extras.unshift({ kind: 'backing', size: vec(radius * geo.angle, bodyH, BACKING_MM), position: bentPosition(geo, radius, bodyY, thickness), rotation: flat, bend: bendOf(geo, radius) })
    }
  }
  return {
    geometry: {
      chord: r2(geo.chord), depth: r2(geo.depth), radius: geo.radius == null ? null : r2(geo.radius),
      angle: r2(deg(geo.angle)), developed: total, side: geo.side,
      thickness: r2(thickness), body_y: r2(bodyY), body_height: r2(bodyH),
    },
    strips: runs.map(([x0, w]) => ({ x: r2(x0), width: r2(w) })),
    parts,
    extras,
    warnings,
    bom: bom(spec, parts, resolved, runs, bodyH),
  }
}

function bom(spec, parts, resolved, runs, bodyH) {
  const body = parts.filter((p) => p.part_role === 'decor')
  const area = body.reduce((s, p) => s + p.width * p.height, 0) / 1e6
  const grooves = new Map()
  resolved.forEach(([, rs]) => rs.forEach((r) => {
    const f = r.feature
    const size = f.profile === 'v' ? `V${f.angle}` : `R${fmt(f.width)}`
    const key = JSON.stringify([f.bit || size, f.profile, f.depth])
    if (!grooves.has(key)) grooves.set(key, { bit: f.bit || size, profile: f.profile, depth: r2(f.depth), count: 0, length: 0 })
    const row = grooves.get(key)
    row.count += r.grooves.length
    row.length += grooveLength(r)
  }))
  const trim = parts.filter((p) => p.part_role === 'trim').map((p) => ({
    label: p.label,
    length_m: r2((p.kind === 'top_rail' || p.kind === 'bottom_rail' ? p.width : p.height) / 1000),
  }))
  const inserts = spec.mode === 'strips' && spec.gap.treatment === 'insert' && spec.gap.width > TOL
    ? Math.max(runs.length - 1, 0) * bodyH / 1000 : 0
  return {
    pieces: body.length,
    area_m2: r2(area),
    grooves: [...grooves.values()].map(({ length, ...row }) => ({ ...row, length_m: r2(length / 1000) })),
    trim,
    trim_m: r2(trim.reduce((s, t) => s + t.length_m, 0)),
    insert_m: r2(inserts),
  }
}

export function evaluateCladding(raw, material = null, minStrip = DEFAULT_MIN_STRIP_MM) {
  try {
    const spec = cleanCladding(raw)
    return { spec, result: buildCladding(spec, material, minStrip), error: null }
  } catch (error) {
    if (!(error instanceof OutlineError)) throw error
    return { spec: null, result: null, error }
  }
}

export function defaultCladding(material = null) {
  return {
    version: CLADDING_VERSION,
    width: 2400,
    height: 2800,
    material: material?.id ?? null,
    thickness: material?.board_thickness ? null : 18,
    mode: 'strips',
    layout: { widths: [120, 60, 200] },
    gap: { width: 8, treatment: 'open' },
    vgroove: null,
    curve: null,
    flutes: null,
    trim: { top: null, bottom: null, returns: null },
    gap_color: DEFAULT_GAP_COLOR,
  }
}

export const isCladding = (design) => design?.template_key === CLADDING_KEY
