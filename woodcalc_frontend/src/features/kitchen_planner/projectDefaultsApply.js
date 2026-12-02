import { cabinetHeightStamp, roomHeightStandard, sameHeights, wallElevationFor } from './heights'

// Applying a changed Project Setup (the ⚙ H720mm modal) to cabinets that
// already exist in the room.
//
// Only the groups of fields the user actually changed in the modal are
// written, and a cabinet whose front/carcass was picked individually
// (frontOverridden / carcassOverridden, like drawerSystemOverridden) keeps it.
// Accessories (Side Panel, Filler, Top Panel, ...) live in the same cabinets
// array and follow the same rules.

// Fallbacks the planner uses when a default is missing, so an old
// projectDefaults without e.g. carcassMaterial doesn't read as "changed" to
// 'matt' just because the modal filled the gap.
const FALLBACKS = {
  doorStyle: null,
  golaColor: 'black',
  handlePos: 'bottom',
  carcassColor: '#F5F0E8',
  carcassMaterial: 'matt',
  carcassMaterialCode: null,
  carcassMaterialName: null,
  carcassTextureUrl: null,
  frontColor: '#FFFFFF',
  frontFinish: 'matt',
  frontMaterialCode: null,
  frontMaterialName: null,
  frontTextureUrl: null,
  frontMaterialThickness: 18,
  drawerSystem: 'Local Bearing',
  drawerBoxConstruction: 'wood_box',
  skirtingMaterial: 'match_countertop',
  baseHeight: null,
  skirtingHeight: null,
  tallHeight: null,
  wallTop: null,
  wallElevation: null,
  heightStandardId: null,
}

// The room's height standard beyond baseHeight (heights.js projectHeightFields).
const HEIGHT_FIELDS = ['skirtingHeight', 'tallHeight', 'wallTop', 'wallElevation', 'heightStandardId']

// projectDefaults key -> cabinet key(s)
export const CARCASS_FIELDS = {
  carcassColor: ['carcassColor'],
  carcassMaterial: ['carcassMaterial'],
  carcassMaterialCode: ['carcassMaterialCode'],
  carcassMaterialName: ['carcassMaterialName'],
  carcassTextureUrl: ['carcassTextureUrl'],
}
export const FRONT_FIELDS = {
  frontColor: ['frontColor'],
  frontFinish: ['frontMaterial'],
  frontMaterialCode: ['frontMaterialCode'],
  frontMaterialName: ['frontMaterialName'],
  frontTextureUrl: ['frontTextureUrl'],
  frontMaterialThickness: ['frontMaterialThickness'],
}
const SIMPLE_FIELDS = {
  doorStyle: ['doorStyle'],
  golaColor: ['golaColor'],
  // The 3D view reads handlePosition; older code stamped handlePos.
  handlePos: ['handlePos', 'handlePosition'],
  skirtingMaterial: ['skirtingMaterial'],
}
const DRAWER_FIELDS = {
  drawerSystem: ['drawerSystem'],
  drawerBoxConstruction: ['drawerBoxConstruction'],
}

const norm = (d, k) => {
  const v = d?.[k]
  return v === undefined || v === null || v === '' ? FALLBACKS[k] ?? null : v
}

const groupChanged = (prev, next, fields) =>
  !prev || Object.keys(fields).some(k => norm(prev, k) !== norm(next, k))

// Which groups of the modal changed. `prev` null (first-time setup) means
// everything counts as changed.
export function diffProjectDefaults(prev, next) {
  const simple = {}
  for (const k of Object.keys(SIMPLE_FIELDS)) simple[k] = !prev || norm(prev, k) !== norm(next, k)
  return {
    carcass: groupChanged(prev, next, CARCASS_FIELDS),
    front: groupChanged(prev, next, FRONT_FIELDS),
    drawer: groupChanged(prev, next, DRAWER_FIELDS),
    baseHeight: !prev || norm(prev, 'baseHeight') !== norm(next, 'baseHeight'),
    heights: !!next?.heightStandardId && (!prev || HEIGHT_FIELDS.some(k => norm(prev, k) !== norm(next, k))),
    ...simple,
  }
}

const writeFields = (out, next, fields) => {
  for (const [k, cabKeys] of Object.entries(fields)) {
    const v = norm(next, k)
    for (const ck of cabKeys) out[ck] = v
  }
}

// What applying `next` would do, without doing it (the modal's note uses it).
export function planProjectDefaultsApply(prev, next, cabinets = [], { resetFronts = false } = {}) {
  const diff = diffProjectDefaults(prev, next)
  const list = cabinets || []
  const frontTargets = list.filter(c => resetFronts || (diff.front && !c.frontOverridden))
  const carcassTargets = diff.carcass ? list.filter(c => !c.carcassOverridden) : []
  return {
    diff,
    resetFronts,
    total: list.length,
    frontCount: frontTargets.length,
    frontKeptCount: diff.front && !resetFronts ? list.length - frontTargets.length : 0,
    carcassCount: carcassTargets.length,
    carcassKeptCount: diff.carcass ? list.length - carcassTargets.length : 0,
  }
}

// Returns the new cabinets array.
export function applyProjectDefaults(prev, next, cabinets = [], { resetFronts = false } = {}) {
  const diff = diffProjectDefaults(prev, next)
  const baseHeight = next?.baseHeight
  // A changed height standard moves tall units still at the old tall height and
  // re-hangs wall units still where the old rule put them; anything sized or
  // hung by hand stays.
  const oldStd = diff.heights && prev ? roomHeightStandard(prev, prev.baseHeight) : null
  const newStd = diff.heights ? roomHeightStandard(next, baseHeight) : null
  const keepsHeights = !!prev && sameHeights(roomHeightStandard(prev, prev.baseHeight), roomHeightStandard(next, baseHeight))
  return (cabinets || []).map(c => {
    const out = { ...c }
    if (baseHeight) {
      // Stamped on every cabinet so the 3D view derives the right leg height.
      out.baseHeight = baseHeight
      if (diff.baseHeight && c.category === 'base') out.height = baseHeight
    }
    if (next?.heightStandardId) {
      const { drawerSmall, drawerBig, ...stamp } = cabinetHeightStamp(roomHeightStandard(next, baseHeight))
      Object.assign(out, stamp)
      // Drawer sizes change a drawer cabinet's default layout, so a room saved
      // before height standards and re-confirmed with the same heights keeps the
      // old 720/800 layouts on its cabinets.
      if (c.drawerSmall || !keepsHeights) Object.assign(out, { drawerSmall, drawerBig })
      if (oldStd && newStd) restampHeights(out, c, oldStd, newStd)
    }
    if (diff.carcass && !c.carcassOverridden) writeFields(out, next, CARCASS_FIELDS)
    if (resetFronts || (diff.front && !c.frontOverridden)) {
      writeFields(out, next, FRONT_FIELDS)
      if (resetFronts) out.frontOverridden = false
    }
    for (const [k, cabKeys] of Object.entries(SIMPLE_FIELDS)) {
      if (diff[k]) writeFields(out, next, { [k]: cabKeys })
    }
    if (diff.drawer && !c.drawerSystemOverridden) {
      if (next.drawerSystem) out.drawerSystem = next.drawerSystem
      if (next.drawerBoxConstruction) out.drawerBoxConstruction = next.drawerBoxConstruction
    }
    return out
  })
}

const TALL_ACCESSORIES = ['Side Panel', 'Filler']
function restampHeights(out, c, oldStd, newStd) {
  const oldTall = oldStd.tall_height_mm, newTall = newStd.tall_height_mm
  const elev = Number(c.elevation) || 0
  if (oldTall !== newTall && Number(c.height) === oldTall && elev === 0
      && (c.category === 'tall' || (c.category === 'accessories' && TALL_ACCESSORIES.includes(c.subtype)))) {
    out.height = newTall
  }
  if (c.subtype === 'Top Panel' && elev === oldTall + oldStd.skirting_height_mm) {
    out.elevation = newTall + newStd.skirting_height_mm
  }
  const isWallUnit = c.category === 'wall' || (c.wallHeight && c.category !== 'tall')
  if (isWallUnit && c.subtype !== 'Top Panel' && elev === wallElevationFor(oldStd, c.height)) {
    out.elevation = wallElevationFor(newStd, c.height)
  }
}

// Backfill for rooms saved before the override flags existed: a cabinet whose
// front/carcass differs from the project default was set individually.
// Explicit true/false flags are left alone.
export function backfillOverrideFlags(cabinets, projectDefaults) {
  if (!Array.isArray(cabinets) || !projectDefaults) return cabinets
  const differs = (c, pairs) => pairs.some(([dk, ck]) => {
    const cv = c[ck] === undefined || c[ck] === null || c[ck] === '' ? null : c[ck]
    const dv = norm(projectDefaults, dk)
    // A cabinet without the field just inherited the default.
    if (cv === null) return false
    return String(cv).toLowerCase() !== String(dv ?? '').toLowerCase()
  })
  return cabinets.map(c => {
    let out = c
    if (c.frontOverridden === undefined &&
        differs(c, [['frontMaterialCode', 'frontMaterialCode'], ['frontColor', 'frontColor']])) {
      out = { ...out, frontOverridden: true }
    }
    if (c.carcassOverridden === undefined &&
        differs(c, [['carcassMaterialCode', 'carcassMaterialCode'], ['carcassColor', 'carcassColor']])) {
      out = { ...out, carcassOverridden: true }
    }
    return out
  })
}
