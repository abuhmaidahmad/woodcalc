// Cabinet height standards -- the one place the planner, 3D view, elevations,
// BOM and formula engine read cabinet heights from. A company's presets come
// from CompanySettings.flags.height_standards (see
// docs/cabinet-height-standards-spec.md); heights are carcass heights, without
// the skirting.

// Skirting / leg height under a floor cabinet (mm). Cabinets placed since height
// standards carry their own skirtingHeight; older saved rooms only have
// baseHeight, so they keep today's rule (720 -> 150 mm legs, anything else 80).
export function legHeightFor(cab) {
  const own = cab?.skirtingHeight;
  if (own !== undefined && own !== null && own !== '' && Number.isFinite(Number(own))) return Number(own);
  return cab?.baseHeight === 720 ? 150 : 80;
}

// Height of the room's skirting strip in the BOM: the legs under the first
// skirted cabinet, falling back to the room's own setup.
export function roomSkirtingHeight(cabinets, { baseHeight, projectDefaults } = {}) {
  const skirtingCab = (cabinets || []).find(c => c.skirtingSides && c.skirtingSides.length > 0);
  return legHeightFor({
    skirtingHeight: skirtingCab?.skirtingHeight ?? projectDefaults?.skirtingHeight,
    baseHeight: (skirtingCab && skirtingCab.baseHeight) || baseHeight,
  });
}

// ─── Height standards (presets) ─────────────────────────────────────────────
// Same as tenants/height_standards.py BUILTIN_HEIGHT_STANDARDS: what a company
// with no saved presets gets, and what a room saved before presets existed
// keeps (picked by its baseHeight, see standardForBaseHeight).
export const BUILTIN_HEIGHT_STANDARDS = [
  {
    id: 'h720', name: 'H720',
    base_height_mm: 720, skirting_height_mm: 150, tall_height_mm: 2220,
    wall_heights_mm: [180, 360, 540, 720, 900, 1080], default_wall_height_mm: 720,
    wall_mount: 'fixed_bottom', wall_elevation_mm: 1470,
    drawer_small_mm: 180, drawer_big_mm: 360,
  },
  {
    id: 'h800', name: 'H800',
    base_height_mm: 800, skirting_height_mm: 80, tall_height_mm: 2220,
    wall_heights_mm: [200, 400, 600, 800, 1000, 1200], default_wall_height_mm: 800,
    wall_mount: 'fixed_bottom', wall_elevation_mm: 1480,
    drawer_small_mm: 200, drawer_big_mm: 400,
  },
]
export const DEFAULT_HEIGHT_STANDARD_ID = 'h720'
export const MAX_HEIGHT_STANDARDS = 10

// Rooms saved before presets: 720 is H720, anything else was treated as H800.
export function standardForBaseHeight(baseHeight) {
  return BUILTIN_HEIGHT_STANDARDS[baseHeight === 720 ? 0 : 1]
}

// The preset a room was set up with: the snapshot stamped on its
// projectDefaults, else the built-in its baseHeight implies.
export function roomHeightStandard(projectDefaults, baseHeight) {
  const snap = projectDefaults?.heightStandard
  if (snap && snap.base_height_mm) return snap
  return standardForBaseHeight(baseHeight ?? projectDefaults?.baseHeight)
}

// Floor-to-bottom of a wall unit of height h under the preset's wall_mount:
// 'top_line' hangs every unit with its top on wall_top_mm, 'fixed_bottom'
// hangs them all from wall_elevation_mm.
export function wallElevationFor(standard, h) {
  if (standard?.wall_mount === 'top_line') return wallTopFor(standard) - (Number(h) || 0)
  return standard?.wall_elevation_mm ?? 1470
}

export function wallTopFor(standard) {
  return standard?.wall_top_mm ?? ((standard?.skirting_height_mm ?? 0) + (standard?.tall_height_mm ?? 2220))
}

// Fields stamped on every cabinet placed in a room with this preset.
export function cabinetHeightStamp(standard) {
  return {
    baseHeight: standard.base_height_mm,
    skirtingHeight: standard.skirting_height_mm,
    tallHeight: standard.tall_height_mm,
    heightStandardId: standard.id,
    drawerSmall: standard.drawer_small_mm,
    drawerBig: standard.drawer_big_mm,
  }
}

// Fields stamped on the room's projectDefaults: the cabinet stamp, the wall
// hanging rule and a snapshot of the whole preset, so the room keeps its
// heights if the company edits or deletes the preset later.
export function projectHeightFields(standard) {
  const out = { ...cabinetHeightStamp(standard), wallMount: standard.wall_mount || 'fixed_bottom', heightStandard: { ...standard } }
  if (out.wallMount === 'top_line') out.wallTop = wallTopFor(standard)
  else out.wallElevation = standard.wall_elevation_mm
  return out
}

// A new preset's derived fields from its heights (Settings pre-fills these).
export function derivedHeightFields({ base_height_mm, skirting_height_mm, tall_height_mm }) {
  const base = Number(base_height_mm) || 0
  return {
    wall_top_mm: (Number(skirting_height_mm) || 0) + (Number(tall_height_mm) || 0),
    drawer_small_mm: Math.floor(base / 4),
    drawer_big_mm: Math.floor(base / 2),
  }
}

// Client-side mirror of the backend validation (tenants/height_standards.py),
// so Settings can point at the problem before saving. Returns a message or null.
export function heightStandardError(s) {
  const whole = v => Number.isInteger(Number(v)) && v !== '' && v !== null && v !== undefined
  const inRange = (v, lo, hi) => whole(v) && Number(v) >= lo && Number(v) <= hi
  if (!String(s.name || '').trim()) return 'name'
  if (!inRange(s.base_height_mm, 500, 1000)) return 'base'
  if (!inRange(s.skirting_height_mm, 0, 250)) return 'skirting'
  if (!inRange(s.tall_height_mm, 1500, 3000)) return 'tall'
  const walls = s.wall_heights_mm || []
  if (!walls.length || walls.some(w => !inRange(w, 150, 1500))) return 'walls'
  if (!walls.includes(Number(s.default_wall_height_mm))) return 'defaultWall'
  const baseTop = Number(s.skirting_height_mm) + Number(s.base_height_mm)
  if (s.wall_mount === 'top_line') {
    if (!inRange(s.wall_top_mm, 500, 3500)) return 'wallTop'
    if (Number(s.wall_top_mm) - Math.max(...walls) < baseTop) return 'wallBelowBase'
  } else if (!whole(s.wall_elevation_mm) || Number(s.wall_elevation_mm) < baseTop) return 'wallBelowBase'
  if (!whole(s.drawer_small_mm) || Number(s.drawer_small_mm) * 2 > Number(s.base_height_mm)) return 'drawerSmall'
  if (!whole(s.drawer_big_mm) || Number(s.drawer_big_mm) > Number(s.base_height_mm)) return 'drawerBig'
  return null
}

const HEIGHT_KEYS = ['base_height_mm', 'skirting_height_mm', 'tall_height_mm', 'wall_heights_mm', 'default_wall_height_mm', 'wall_mount', 'wall_top_mm', 'wall_elevation_mm', 'drawer_small_mm', 'drawer_big_mm']
export function sameHeights(a, b) {
  if (!a || !b) return false
  return HEIGHT_KEYS.every(k => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null))
}

// Project Setup's height cards: the company's presets, plus the room's own
// preset when the company no longer has it as-is (deleted, edited since, or a
// room saved before presets existed). Returns { options: [{ key, standard,
// roomOnly }], selectedKey } -- a new room preselects the company default, a
// room being re-set-up preselects its own preset.
export function setupHeightOptions(companyStandards, defaultId, initial) {
  const list = companyStandards && companyStandards.length ? companyStandards : BUILTIN_HEIGHT_STANDARDS
  const options = list.map(s => ({ key: s.id, standard: s, roomOnly: false }))
  if (!initial || !initial.baseHeight) {
    const def = options.find(o => o.key === defaultId) || options[0]
    return { options, selectedKey: def.key }
  }
  const own = roomHeightStandard(initial, initial.baseHeight)
  const match = options.find(o => o.key === own.id && sameHeights(o.standard, own))
  if (match) return { options, selectedKey: match.key }
  const key = `room:${own.id}`
  return { options: [{ key, standard: own, roomOnly: true }, ...options], selectedKey: key }
}

// The base height a cabinet's fronts line up with (tall split doors, Gola
// carcass channel). Every cabinet is stamped with it; 800 was the old default.
export function cabinetBaseHeight(cab) {
  return Number(cab?.baseHeight) || 800
}

// Drawer zone sizes for a drawer cabinet: the sizes stamped from its height
// standard, or null for cabinets placed before presets (formulaEngine's
// buildZonePresets then keeps the old 720/800 snap).
export function cabinetDrawerSizes(cab) {
  const small = Number(cab?.drawerSmall), big = Number(cab?.drawerBig)
  return small > 0 && big > 0 ? { drawerSmall: small, drawerBig: big } : null
}

// Wall-hung pieces whose top follows the room's wall line.
export function isWallHung(cab) {
  return cab?.category === 'wall' || cab?.subtype === 'Diagonal'
    || (cab?.category === 'accessories' && !!cab?.wallHeight)
}

// Resizing a wall unit in a top-line room keeps its top on the line: the new
// elevation, or null to leave it (fixed-bottom rooms, units hung or moved by
// hand, anything not wall-hung).
export function wallResizeElevation(cab, newHeight, projectDefaults) {
  if (!isWallHung(cab) || cab.elevationEdited || projectDefaults?.wallMount !== 'top_line') return null
  const top = Number(projectDefaults.wallTop)
  if (!top || (Number(cab.elevation) || 0) + (Number(cab.height) || 0) !== top) return null
  return top - (Number(newHeight) || 0)
}
