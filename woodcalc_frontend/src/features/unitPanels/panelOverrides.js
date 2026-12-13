import { OutlineError, applyCorners, bbox, parseLoop, parseTreatments, resolveSource } from '../furniture/outline'
import { fmt, validateFeatures } from '../furniture/features'

export const OVERRIDE_VERSION = 1
export const ROLE = /^[A-Za-z0-9][A-Za-z0-9_/-]{0,39}$/
export const MAX_ROLES = 80
export const MAX_SIZE = 6000
export const MAX_THICKNESS = 100
export const FIT_TOL = 0.05

const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
export const r2 = (v) => Math.floor(v * 100 + 0.5) / 100

function fail(message, role, field = null) {
  throw new OutlineError('bad_override', message, field ? { role, field } : { role })
}

function sizeValue(raw, key, where, role, maximum) {
  const v = raw && typeof raw === 'object' ? raw[key] : undefined
  if (!isNum(v) || v <= 0 || v > maximum) fail(`${where}: ${key} must be a number above 0 and at most ${maximum} mm.`, role, key)
  return r2(v)
}

function cleanSize(raw, where, role) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(`${where}: size must be an object with width and height.`, role, 'size')
  return { width: sizeValue(raw, 'width', where, role, MAX_SIZE), height: sizeValue(raw, 'height', where, role, MAX_SIZE) }
}

export function sourceBox(source) {
  const base = parseLoop(source.contour, 'Outline')
  return bbox(applyCorners(base, parseTreatments(source.corner_treatments, base.length)))
}

function checkFit(source, size, where, role) {
  const [x0, y0, x1, y1] = sourceBox(source)
  const { width: w, height: h } = size
  if (Math.abs(x0) > FIT_TOL || Math.abs(y0) > FIT_TOL || Math.abs(x1 - w) > FIT_TOL || Math.abs(y1 - h) > FIT_TOL) {
    fail(`${where}: the outline must keep the full panel size of ${fmt(w)} x ${fmt(h)} mm (it measures ${fmt(x1 - x0)} x ${fmt(y1 - y0)} mm from ${fmt(x0)}, ${fmt(y0)}).`, role, 'source')
  }
}

function wrap(error, where, role) {
  return new OutlineError(error.code, `${where}: ${error.message}`, { role, ...error.detail })
}

export function cleanOverride(raw, role) {
  const where = `Panel ${role}`
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(`${where}: the edit must be an object.`, role)
  const version = raw.version ?? OVERRIDE_VERSION
  if (version !== OVERRIDE_VERSION) fail(`${where}: unknown version ${version}.`, role, 'version')
  const size = cleanSize(raw.size, where, role)
  const thickness = sizeValue(raw, 'thickness', where, role, MAX_THICKNESS)
  if (!raw.source || typeof raw.source !== 'object' || Array.isArray(raw.source)) fail(`${where}: source must be an outline source.`, role, 'source')
  let outline
  let source
  try {
    checkFit(raw.source, size, where, role)
    ;({ outline, source } = resolveSource(raw.source))
  } catch (e) {
    if (!(e instanceof OutlineError) || e.code === 'bad_override') throw e
    throw wrap(e, where, role)
  }
  let features
  try {
    ;({ features } = validateFeatures(raw.features || [], outline, thickness))
  } catch (e) {
    if (!(e instanceof OutlineError)) throw e
    throw wrap(e, where, role)
  }
  const out = { version: OVERRIDE_VERSION, size, thickness, source, outline, features }
  if (raw.follows != null) {
    if (typeof raw.follows !== 'string' || !ROLE.test(raw.follows)) fail(`${where}: follows must name another panel.`, role, 'follows')
    out.follows = raw.follows
  }
  if (raw.stale != null) out.stale = cleanSize(raw.stale, `${where} stale size`, role)
  return out
}

export function cleanPanelOverrides(raw) {
  if (raw == null) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new OutlineError('bad_override', 'panelOverrides must be an object keyed by panel.')
  const roles = Object.keys(raw)
  if (roles.length > MAX_ROLES) throw new OutlineError('bad_override', `At most ${MAX_ROLES} edited panels on one unit.`)
  const out = {}
  roles.sort().forEach((role) => {
    if (!ROLE.test(role)) throw new OutlineError('bad_override', `"${role}" is not a panel name.`, { role })
    out[role] = cleanOverride(raw[role], role)
  })
  return out
}

export function evaluateOverride(raw, role) {
  try {
    return { override: cleanOverride(raw, role), error: null }
  } catch (e) {
    if (e instanceof OutlineError) return { override: null, error: e.asDict() }
    throw e
  }
}

export const hasOverrides = (unit) => !!unit?.panelOverrides && Object.keys(unit.panelOverrides).length > 0
