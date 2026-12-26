// formulaEngine.js
// Cabinet formula engine for WoodCalc
// Units: mm

import { MACHINING_CONFIG } from './machining/config';
import { accessoriesReplaceShelves, accessoriesReplaceHinges, liftEntry, liftIsBiFold, liftSplit, biFoldHeights, pullOutEntry, pullOutMount } from './accessories';
import { legHeightFor, cabinetBaseHeight, cabinetDrawerSizes } from './heights';
import { BLIND_PANEL_WIDTH, BLIND_FILLER_WIDTH, blindPanelWidth, blindSideOf } from './blindCorner';
import { isLShape, lShapeLeg, lShapeDoorWidths } from './lShape'

const T = 18; // panel thickness mm
// Standard HDF back panel thickness (mm). The company sets its back panel on
// the Settings page -- a stock material (back_panel_material_sku, whose board
// thickness is used) or a plain thickness -- and it applies to every room's cut
// list. Base and tall bottom, top and shelf depths do not depend on it, so a
// thicker back narrows the gap behind it; wall cabinets keep a fixed gap behind
// the back, so their depths follow the back thickness.
const BACK_T = 8;
export const BOTTOM_SETBACK_MM = 33;
export const WALL_BACK_GAP_MM = 18;
export const BACK_PANEL_THICKNESS_OPTIONS = [3, 4, 5, 6, 8];

const positiveOr = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// How the HDF back is fixed (company setting back_construction):
//  'surface' (default) -- the back stands behind the bottom/top, which stop
//    BOTTOM_SETBACK_MM short of the sides' depth (WALL_BACK_GAP_MM + back thickness on wall cabinets);
//  'groove' -- the back sits in a groove (MACHINING_CONFIG.backGroove) in the
//    sides, top and bottom, which run the full depth.
export const BACK_CONSTRUCTIONS = ['surface', 'groove'];
let companyBack = { thickness: BACK_T, materialCode: null, construction: 'surface' };
export function getCompanyBackPanel() {
  return companyBack;
}
export function setCompanyBackPanel({ thickness, materialCode, construction } = {}) {
  companyBack = {
    thickness: positiveOr(thickness, BACK_T),
    materialCode: materialCode || null,
    construction: construction === 'groove' ? 'groove' : 'surface',
  };
}

// Drawer boxes: the company's board for drawer box sides/fronts/backs and its
// drawer bottom material (Settings page, drawer_box_material_sku /
// drawer_bottom_material_sku), so the cutting optimizer knows what to cut them
// from. Without one the optimizer groups them by thickness for a manual pick.
const DRAWER_BOX_T = 12;
const DRAWER_BOTTOM_T = 8;
let companyDrawer = {
  box: { materialCode: null, thickness: DRAWER_BOX_T },
  bottom: { materialCode: null, thickness: DRAWER_BOTTOM_T },
};
export function getCompanyDrawerMaterials() {
  return companyDrawer;
}
export function setCompanyDrawerMaterials({ boxMaterialCode, boxThickness, bottomMaterialCode, bottomThickness } = {}) {
  companyDrawer = {
    box: { materialCode: boxMaterialCode || null, thickness: positiveOr(boxThickness, DRAWER_BOX_T) },
    bottom: { materialCode: bottomMaterialCode || null, thickness: positiveOr(bottomThickness, DRAWER_BOTTOM_T) },
  };
}

// The company's drawer system catalog (inventory DrawerSystem), loaded by the
// planner and the production views. A metal-sided system's shop-cut bottom is
// sized from its catalog entry; the defaults are the formula used before those
// fields existed (W - 2T - 25 x D - 80, 8mm).
export const DRAWER_BOTTOM_DEFAULTS = { widthDeduction: 25, depthDeduction: 80, thickness: 8 };
export const DEFAULT_RUNNER_SIDE_CLEARANCE = 12.5;
let drawerSystemCatalog = [];
export function setDrawerSystemCatalog(list) {
  drawerSystemCatalog = Array.isArray(list) ? list : [];
}
// The drawer system entry a cabinet's metal-sided bottom/back are sized from:
// a confirmed room's saved sizes for it (construction_settings.drawer_systems,
// frozen at confirmation; saved as null = it had no catalog entry, so the
// defaults), else the live catalog -- `live` when given, else the one the
// views loaded. null when there's none.
export function drawerSystemFor(name, live = null) {
  const frozen = roomBack?.drawerSystems;
  if (frozen && Object.prototype.hasOwnProperty.call(frozen, name)) return { name, ...(frozen[name] || {}) };
  return (live || drawerSystemCatalog).find(s => s.name === name) || null;
}

// A metal-sided bottom's deductions/thickness for one cabinet config: from
// drawerSystemFor (its own drawerSystemSpec standing in for the catalog when
// given), else the defaults.
export function drawerBottomSpec(config) {
  const sys = drawerSystemFor(config.drawerSystem, config.drawerSystemSpec ? [config.drawerSystemSpec] : null);
  const pick = (v, d) => { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : d; };
  return {
    widthDeduction: pick(sys?.bottom_width_deduction, DRAWER_BOTTOM_DEFAULTS.widthDeduction),
    depthDeduction: pick(sys?.bottom_depth_deduction, DRAWER_BOTTOM_DEFAULTS.depthDeduction),
    thickness: pick(sys?.bottom_thickness, DRAWER_BOTTOM_DEFAULTS.thickness) || DRAWER_BOTTOM_DEFAULTS.thickness,
  };
}

export function drawerRunnerClearance(config) {
  const sys = drawerSystemFor(config.drawerSystem, config.drawerSystemSpec ? [config.drawerSystemSpec] : null);
  const v = sys?.runner_side_clearance;
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : DEFAULT_RUNNER_SIDE_CLEARANCE;
}

// Glass shelves: the company's glass material (Settings page, glass_shelf_material_sku)
// sets their thickness and price; without one they're 8mm tempered at the generic rate.
const GLASS_T = 8;
let companyGlass = { thickness: GLASS_T, materialCode: null };
export function getCompanyGlass() {
  return companyGlass;
}
export function setCompanyGlass({ thickness, materialCode } = {}) {
  companyGlass = { thickness: positiveOr(thickness, GLASS_T), materialCode: materialCode || null };
}
export function isGlassMaterial(m) {
  return m?.material_type === 'glass';
}

// Aluminium-framed glass doors (Glass Door cabinets): the company's door material
// (Settings page, glass_door_material_sku) prices them per m² of outer size.
let companyGlassDoor = { materialCode: null };
export function getCompanyGlassDoor() {
  return companyGlassDoor;
}
export function setCompanyGlassDoor({ materialCode } = {}) {
  companyGlassDoor = { materialCode: materialCode || null };
}
export function isGlassDoorMaterial(m) {
  return m?.material_type === 'glass_door';
}
export const isGlassDoorCabinet = (c) => c?.subtype === 'Glass Door';

// An open box's shelves are glass unless its Shelves option is set to wood
// (shelfMaterial: 'wood'): then they're 18mm boards cut from the box's own
// material (carcass, or front when its Box Color is front).
export const hasWoodShelfOpenBox = (c) => isOpenBox(c) && c?.shelfMaterial === 'wood';
export const hasDoubleShelves = (c) => hasWoodShelfOpenBox(c) && !!c?.shelfDouble;
export const shelfThicknessFor = (c) => (hasDoubleShelves(c) ? 2 * T : T);
export const WIDE_EDGE_BAND_MM = 42;
export const SHELF_LAYER = 'Shelf layer (18mm)';

// Cabinets whose shelves are glass (glass open boxes and glass-door cabinets);
// every other shelf-eligible cabinet gets 18mm wood shelves cut by calculateCabinet.
export const hasGlassShelves = (c) => (isOpenBox(c) && !hasWoodShelfOpenBox(c)) || isGlassDoorCabinet(c);

// All of a cabinet's LED strip (profile + diffuser + strip), in meters: the
// interior option runs up both sides, the under-cabinet one across the width,
// plus any shelf LEDs. Single source for the BOM and the proposal.
export const ledStripMetersFor = (c) => (c?.ledStripInterior ? 2 * (Number(c.height) || 0) / 1000 : 0)
  + (c?.ledStripUnder ? (Number(c.width) || 0) / 1000 : 0)
  + shelfLedMeters(c);

// Shelf LED: an aluminium profile under the front edge of every shelf, as long
// as the shelf is wide. Only open boxes offer it (ledStripShelves).
export const shelfLedMeters = (c) => (isOpenBox(c) && c?.ledStripShelves
  ? (shelfCountFor(c) + 1) * Math.max(0, (Number(c.width) || 0) - 40) / 1000 : 0);

// Shelf spacing standard: shelves start ~300mm apart and can't be added closer
// than 250mm (clear gap between 18mm shelves, inside the 36mm of top + bottom).
const SHELF_STD_GAP = 300;
const SHELF_MIN_GAP = 250;
const shelvesForGap = (c, gap, t = T) => Math.max(0, Math.floor((c.height - 36 - gap) / (gap + t)));
export const maxShelvesFor = (c) => {
  if (!isShelfEligible(c)) return 0;
  if (isOvenMicroTower(c)) return shelvesForGap({ height: ovenMicroTowerSpec(c).upperClearH + 36 }, SHELF_MIN_GAP);
  if (c.subtype !== APPLIANCE_NICHE) return shelvesForGap(c, SHELF_MIN_GAP, shelfThicknessFor(c));
  // An Appliance Niche's shelves only go behind its doors, never across the
  // opening, so each section takes its own share; never below the standard.
  const fit = nicheSectionsClearH(c).reduce((n, h) => n + shelvesForGap({ height: h + 36 }, SHELF_MIN_GAP), 0);
  return Math.max(fit, nicheStandardShelves(c));
};

// An Appliance Niche gets 3 shelves at 2400 tall, one fewer for every 300mm shorter.
function nicheStandardShelves(c) {
  const H = Number(c.height) || 0;
  return Math.max(0, 3 - Math.max(0, Math.ceil((2400 - H) / SHELF_STD_GAP)));
}

// Height (mm) of an Appliance Niche's lower and upper sections behind the doors:
// from the bottom panel up to the lower door's top edge, and from the upper
// door's bottom edge up to the top panel. The opening between them has no
// fixed panels; its shelves are the movable ones.
function nicheSectionsClearH(c) {
  const { lower, upper } = nicheDoorHeights(c);
  return [Math.max(0, lower - T), Math.max(0, upper + 3 - T)];
}

// How an Appliance Niche's shelves split between its lower and upper sections:
// each shelf goes to whichever section then keeps the bigger gap between shelves.
export function nicheShelfSplit(c) {
  const clear = nicheSectionsClearH(c);
  const counts = [0, 0];
  const gapWith = (i, n) => (clear[i] - n * T) / (n + 1);
  for (let k = 0; k < shelfCountFor(c); k++) {
    const i = gapWith(0, counts[0] + 1) >= gapWith(1, counts[1] + 1) ? 0 : 1;
    counts[i]++;
  }
  return { lower: counts[0], upper: counts[1], clearLower: clear[0], clearUpper: clear[1] };
}

// Where an oven tower's fixed boards start (from the carcass bottom): one under
// each oven, its top level with the oven's lower edge, and one over the top oven.
export function ovenTowerFixedPanelZs(c) {
  const isDouble = c.subtype === 'Double Oven';
  const bottom = isDouble ? DOUBLE_OVEN_BOTTOM : (Number(c.baseHeight) || 800);
  const top = bottom + OVEN_HEIGHT * (isDouble ? 2 : 1);
  return [
    round2(bottom - T),
    ...(isDouble ? [round2(bottom + OVEN_HEIGHT - T)] : []),
    ...(Number(c.height) - top >= 3 * T ? [round2(top)] : []),
  ];
}

// The front under the oven of a Hob + Oven unit: what the 595mm oven, right under
// the worktop (or its Gola channel), leaves of the front. 0 = nothing to cut.
export function hobOvenFrontH(c) {
  const h = round2(Number(c.height) - OVEN_HEIGHT - (c.doorStyle === 'Gola' ? GOLA_FRONT_REDUCTION_MM : 3));
  return h >= 40 ? h : 0;
}

// Shelves a cabinet gets: its own count, else the standard (4 in a tall cabinet,
// otherwise as many as the 300mm gap allows), never more than fit at 250mm.
export const OVEN_TOWER_SHELVES = { 'Oven Tower': { lower: 1, upper: 2 }, 'Double Oven': { lower: 0, upper: 1 } };
const OVEN_HEIGHT = 595;
const OVEN_TOWER_MIN_SHELF_GAP = 200;
// The standard count, less any shelf a short section has no room for.
export function ovenTowerShelves(c) {
  const std = OVEN_TOWER_SHELVES[c?.subtype];
  if (!std) return { lower: 0, upper: 0 };
  const isDouble = c.subtype === 'Double Oven';
  const bottom = isDouble ? DOUBLE_OVEN_BOTTOM : (Number(c.baseHeight) || 800);
  const fits = (sectionH) => Math.max(0, Math.floor((sectionH - 2 * T + T) / (OVEN_TOWER_MIN_SHELF_GAP + T)) - 1);
  const upperH = Number(c.height) > 0 ? Number(c.height) - bottom - OVEN_HEIGHT * (isDouble ? 2 : 1) : Infinity;
  return { lower: Math.min(std.lower, fits(bottom)), upper: Math.min(std.upper, fits(upperH)) };
}
const ovenTowerShelfTotal = (c) => { const s = ovenTowerShelves(c); return s.lower + s.upper; };

export function shelfCountFor(c) {
  if (OVEN_TOWER_SHELVES[c?.subtype]) return ovenTowerShelfTotal(c);
  // A half-moon, wire basket or other pull-out takes the shelves' place.
  if (accessoriesReplaceShelves(c)) return 0;
  if (!isShelfEligible(c)) return 0;
  const standard = c.subtype === APPLIANCE_NICHE ? nicheStandardShelves(c)
    : isOvenMicroTower(c) ? shelvesForGap({ height: ovenMicroTowerSpec(c).upperClearH + 36 }, SHELF_STD_GAP)
    : c.category === 'tall' ? 4 : shelvesForGap(c, SHELF_STD_GAP);
  return Math.min(c.shelfCount ?? c.glassShelfCount ?? standard, maxShelvesFor(c));
}

// The glass shelves one cabinet needs (open boxes and glass-door cabinets), or null.
// Single source for the master cut list, the proposal and the cutting optimizer.
export function glassShelfSpec(c) {
  if (!hasGlassShelves(c)) return null;
  const qty = shelfCountFor(c);
  if (qty <= 0) return null;
  const back = resolveBackPanel();
  const g = MACHINING_CONFIG.backGroove;
  return {
    qty,
    width: Math.round(c.width - 40),
    // Shelves are 10mm shallower than the space in front of the back: an open
    // box's (or front-material glass-door cabinet's) full-depth bottom less the
    // gap and its 18mm board back; a grooved back's groove front wall; else the
    // glass-door cabinet's top/bottom depth.
    depth: Math.round(hasBoxBoardBack(c) ? c.depth - OPEN_BOX_BACK_GAP - T - 10
      : back.construction === 'groove' ? c.depth - g.setback - (back.thickness + g.widthClearance) - g.shelfClearance
      : c.category === 'wall' ? c.depth - WALL_BACK_GAP_MM - back.thickness - 10
      : c.depth - BOTTOM_SETBACK_MM - 10),
    thickness: companyGlass.thickness,
    materialCode: companyGlass.materialCode,
  };
}

// Everything made to size by the glass suppliers for these cabinets: glass
// shelves and aluminium glass doors, merged by material + size + finish. Each
// item: { kind: 'shelf'|'door', materialCode, width, height, thickness?, qty,
// description }. Doors are sent at their outer size -- the supplier works out
// the glass inside the profile.
export function glassOrderItems(cabinets) {
  const merged = new Map();
  const add = (item) => {
    const key = [item.kind, item.materialCode, item.width, item.height, item.description].join('|');
    if (merged.has(key)) merged.get(key).qty += item.qty;
    else merged.set(key, { ...item });
  };
  cabinets.forEach(c => {
    if (!isCarcassCabinet(c)) return;
    const shelf = glassShelfSpec(c);
    if (shelf) {
      add({ kind: 'shelf', materialCode: shelf.materialCode, width: shelf.width, height: shelf.depth,
        thickness: shelf.thickness, qty: shelf.qty, description: `Glass shelf ${shelf.thickness}mm tempered` });
    }
    if (isGlassDoorCabinet(c)) {
      let result;
      try { result = calculateCabinet(cabinetConfig(c)); } catch { return; }
      const finish = `${c.frameColor || 'black'} frame, ${c.glassType || 'clear'} glass`;
      result.doors.filter(d => d.glassDoor).forEach(d => add({
        kind: 'door', materialCode: companyGlassDoor.materialCode, width: d.width, height: d.height,
        qty: 1, description: `Aluminium glass door, ${finish}`,
      }));
    }
  });
  return Array.from(merged.values());
}

// Materials that can be a back panel: the catalog's 'back' type, or any HDF board.
export function isBackPanelMaterial(m) {
  return m?.material_type === 'back' || m?.core_material === 'hdf';
}

// Each cabinet's position-badge number (Map id -> n). A cabinet confirmed in a
// room carries its number as `badge` (frozen by the backend on lock, so later
// revisions can't renumber it); any other cabinet takes the next numbers after
// the highest, in list order -- so an unconfirmed room is simply 1, 2, 3...
// Same rule as crm/numbering.py.
export function cabinetBadges(cabinets) {
  const isNum = (b) => Number.isInteger(b) && b > 0;
  let next = cabinets.reduce((m, c) => (isNum(c?.badge) ? Math.max(m, c.badge) : m), 0) + 1;
  return new Map(cabinets.map(c => [c.id, isNum(c?.badge) ? c.badge : next++]));
}

// A confirmed room's own back panel settings (Room.construction_settings,
// frozen when it was locked) -- used instead of the company's while a view of
// that room is computing, so a confirmed kitchen's cut list doesn't move when
// the company changes its settings. null = follow the company.
let roomBack = null;
export function roomBackPanel(settings) {
  if (!settings || typeof settings !== 'object') return null;
  // Drawer box board and bottom: frozen with the room since they set drawer box
  // sizes. A room confirmed before they were saved keeps the 12mm / 8mm its
  // drawers were sized with (materialCode: undefined = the company's material
  // when its thickness matches).
  const frozenDrawers = 'drawer_box_thickness_mm' in settings;
  const drawerSystems = settings.drawer_systems && typeof settings.drawer_systems === 'object' ? settings.drawer_systems : null;
  return {
    drawerSystems,
    thickness: positiveOr(settings.back_panel_thickness_mm, BACK_T),
    materialCode: settings.back_panel_material_sku || null,
    construction: settings.back_construction === 'groove' ? 'groove' : 'surface',
    drawer: frozenDrawers ? {
      box: { materialCode: settings.drawer_box_material_sku || null, thickness: positiveOr(settings.drawer_box_thickness_mm, DRAWER_BOX_T) },
      bottom: { materialCode: settings.drawer_bottom_material_sku || null, thickness: positiveOr(settings.drawer_bottom_thickness_mm, DRAWER_BOTTOM_T) },
    } : {
      box: { materialCode: undefined, thickness: DRAWER_BOX_T },
      bottom: { materialCode: undefined, thickness: DRAWER_BOTTOM_T },
    },
  };
}

// The drawer box board and bottom drawers are sized and cut with: the
// confirmed room's frozen ones while a room view is computing, else the
// company's (getCompanyDrawerMaterials).
export function resolveDrawerMaterials() {
  if (!roomBack) return companyDrawer;
  const pick = (frozen, company) => ({
    thickness: frozen.thickness,
    materialCode: frozen.materialCode !== undefined ? frozen.materialCode
      : (company.thickness === frozen.thickness ? company.materialCode : null),
  });
  return { box: pick(roomBack.drawer.box, companyDrawer.box), bottom: pick(roomBack.drawer.bottom, companyDrawer.bottom) };
}
// For views showing one room (the planner): set on open, cleared on close.
export function setRoomBackPanel(settings) {
  roomBack = roomBackPanel(settings);
}
// For code computing one room among many (cutting optimizer, CNC export):
// fn() runs with the room's settings, the previous ones are restored after.
export function withRoomBackPanel(settings, fn) {
  const prev = roomBack;
  roomBack = roomBackPanel(settings);
  try { return fn(); } finally { roomBack = prev; }
}

// The back panel every cabinet is cut with: the confirmed room's frozen
// settings when there are any, else the company standard set on the
// Settings page -- there's no per-cabinet choice. materialCode is the stock SKU
// it's priced at and cut from (null = generic HDF rate). Open boxes (board back)
// and sink cabinets (no back) have their own fixed rules in calculateCabinet.
export function resolveBackPanel() {
  return { ...(roomBack || companyBack) };
}

// The HDF back -- tagged by kind, not
// matched by thickness, since the thickness is configurable. An open box's board
// back and the 'Back rail' are 18mm carcass board, so they don't match.
export function isBackPanel(p) {
  return p.kind === 'hdf_back';
}
const CONFIRMAT = '7x50mm';
const EDGE_BANDING = '1mm ABS';
// Gola milled channel/reveal height (mm) -- matches GOLA_CH in KitchenPlanner3D.jsx.
const GOLA_CHANNEL_MM = 25;
// A Gola front sitting under a channel is cut this much short in total (the 25mm
// channel plus clearance) -- same 30mm for doors and drawer fronts.
const GOLA_FRONT_REDUCTION_MM = 30;
// Blind corner: a 650mm hidden section by default (a cabinet's blindWidth sets
// its own), and a 150mm front-material fascia beside the door (blindCorner.js).
export { BLIND_PANEL_WIDTH, BLIND_FILLER_WIDTH } from './blindCorner';
const BLIND_STILE_DEPTH = 75;

// Adjustable-shelf feature: base/wall/tall/corner cabinets get it, EXCEPT drawer-based fronts,
// sink cabinets, and anything in vanity/specialty/accessories (those aren't real shelf-and-door boxes).
export function isShelfEligible(cab) {
  if (['vanity', 'specialty', 'accessories'].includes(cab.category)) return false;
  if (['Drawers', '2Drw+Door', 'Sink', 'Double Sink', 'Hob + Oven'].includes(cab.subtype)) return false;
  if (['Filler', 'Panel', 'Toe Kick', 'Side Panel', 'Top Panel'].includes(cab.subtype)) return false;
  // The oven(s) occupy the cavity — no room for adjustable shelves.
  if (['Oven Tower', 'Double Oven'].includes(cab.subtype)) return false;
  if (cab.subtype === HOOD_CABINET) return false;
  return ['base', 'wall', 'tall', 'corner'].includes(cab.category);
}

// Subtypes with no manufactured carcass at all: simple flat pieces (Filler/Panel/Toe
// Kick/Shelf/Open Shelf, one board cut at its own dimensions) or purchased appliances
// (Fridge/.../Freestanding *) that WoodCalc doesn't manufacture or sell — they're
// placed for design/space-planning only. `isCarcassCabinet()` is the single gate for
// "does this cabinet get panels/doors run through calculateCabinet()", used by both
// the cut list and the cost proposal so they never disagree on what's real.
// Oven Tower / Double Oven are NOT purchased whole units — they're a fabricated
// carcass (sides/bottom/top/back, priced and cut like any tall cabinet) that just
// houses a purchased oven, so they're excluded from this list but stay in
// APPLIANCE_SUBTYPES below (the oven unit itself still isn't a manufactured part).
// 'Open Shelf' (the open box) is NOT here: it's a real box cut by
// calculateCabinet's open-box branch (see openBoxPanels).
export const NON_CARCASS_SUBTYPES = ['Filler', 'Panel', 'Toe Kick', 'Shelf', 'Fridge', 'Appliance'];
// A Double Oven's lower oven sits this far off the cabinet bottom (not at countertop
// height like a single Oven Tower) so the stacked pair stays within reach and leaves
// a usable door above. Shared with OvenTowerAppliance in KitchenPlanner3D.jsx.
export const DOUBLE_OVEN_BOTTOM = 450;

export const OVEN_MICRO_TOWER = 'Oven + Microwave';
export const isOvenMicroTower = (c) => c?.subtype === OVEN_MICRO_TOWER;
const OVEN_FRONT_H = 595;
const OMT_DEFAULTS = { drawerH: 400, grillH: 50, microH: 420, microW: 500 };

export function ovenMicroTowerSpec(c) {
  const W = Number(c.width);
  const H = Number(c.height);
  const num = (v, d) => (Number(v) > 0 ? Number(v) : d);
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const drawerH = round2(clamp(num(c.ovenMicroDrawerH, OMT_DEFAULTS.drawerH), 150, 800));
  const grillH = round2(clamp(num(c.ovenMicroGrillH, OMT_DEFAULTS.grillH), T, 150));
  const microH = round2(clamp(num(c.ovenMicroH, OMT_DEFAULTS.microH), 250, 700));
  const microW = round2(clamp(num(c.ovenMicroW, OMT_DEFAULTS.microW), 300, W - 2 * T));
  const sideW = round2((W - microW) / 2);
  const hasSides = sideW >= 30;
  const sideMode = c.ovenMicroSides === 'doors' && sideW >= 100 ? 'doors' : 'filler';
  const ovenBottom = round2(drawerH + grillH);
  const microBottom = round2(ovenBottom + OVEN_FRONT_H);
  const microTop = round2(microBottom + microH);
  const upperH = round2(H - microTop);
  const upperClearH = round2(H - T - microTop);
  return {
    drawerH, grillH, microH, microW, sideW, hasSides, sideMode,
    ovenBottom, ovenH: OVEN_FRONT_H, microBottom, microTop, upperH, upperClearH,
    microClearH: round2(microH - 2 * T),
    fixedPanelTops: [ovenBottom, round2(microBottom + T), microTop],
  };
}

function confirmatCount(length) {
  const c = MACHINING_CONFIG.confirmat;
  if (length <= c.shortJointMax) return 2;
  let gaps = Math.max(1, Math.ceil((length - 2 * c.endDistance) / c.maxSpacing));
  if (length > c.middleOverLength) gaps = Math.max(gaps, 2);
  return gaps + 1;
}
// A tall unit with a door below and a door above an open niche for a free-standing
// appliance (e.g. a water dispenser). The user types both door heights; the
// opening is whatever is left between them (nicheDoorHeights).
export const APPLIANCE_NICHE = 'Appliance Niche';
const NICHE_DEFAULT_OPENING = 600;

// Door heights (mm) of an Appliance Niche and the opening left between them. The
// lower door sits on the carcass bottom, the upper door stops 3mm under the top
// (like a tall unit's upper door); the opening is the height between the two
// door edges. Unset, the
// lower door matches the base run's doors and the opening defaults to 600.
export function nicheDoorHeights(c) {
  const H = Number(c.height);
  const bh = Number(c.baseHeight) || 800;
  const lower = Number(c.nicheLowerDoorH) > 0
    ? Number(c.nicheLowerDoorH)
    : bh - (c.doorStyle === 'Gola' ? GOLA_FRONT_REDUCTION_MM : 3);
  const upper = Number(c.nicheUpperDoorH) > 0
    ? Number(c.nicheUpperDoorH)
    : Math.max(0, H - 3 - lower - NICHE_DEFAULT_OPENING);
  return { lower: round2(lower), upper: round2(upper), opening: round2(H - 3 - lower - upper) };
}

export const HOOD_CABINET = 'Hood Cabinet';
export const hasHob = (c) => c?.subtype === 'Hob + Oven' || c?.hob === true;
export const HOOD_FRONT_DEFAULT = 70;
export const HOOD_SHELF_DEFAULT = 300;
export const isHoodCabinet = (c) => c?.subtype === HOOD_CABINET;

export function hoodCabinetSpec(c) {
  const H = Number(c.height);
  const frontRaw = Number(c.hoodFrontH) > 0 ? Number(c.hoodFrontH) : HOOD_FRONT_DEFAULT;
  const frontH = round2(Math.min(Math.max(frontRaw, 20), Math.max(20, H - 100)));
  const shelfRaw = Number(c.hoodShelfH) > 0 ? Number(c.hoodShelfH) : HOOD_SHELF_DEFAULT;
  const shelfZ = round2(Math.min(Math.max(shelfRaw, frontH), Math.max(frontH, H - 2 * T - 50)));
  return { frontH, shelfZ, doorH: round2(H - frontH - 3) };
}

export const APPLIANCE_SUBTYPES = ['Fridge', 'Oven Tower', 'Double Oven', OVEN_MICRO_TOWER, 'Appliance', 'Freestanding Oven', 'Freestanding Fridge', 'Freestanding Dishwasher', 'Freestanding Hood'];

export function isCarcassCabinet(c) {
  return !NON_CARCASS_SUBTYPES.includes(c.subtype) && c.category !== 'accessories';
}

// Dimensions for a non-carcass flat piece (Filler/Panel/Toe Kick/Shelf/Open Shelf) —
// one board cut at its own size, no box formula. Matches the master cut list's piece
// entry exactly, so the cost proposal never charges for a size it wouldn't actually cut.
// Side Panel is depth-oriented (a vertical infill against a wall); Top Panel is the
// same board laid flat (length x depth, its Height being the board thickness);
// everything else in this bucket is width-oriented (a horizontal strip/board).
export function nonCarcassPieceDims(c) {
  if (c.subtype === 'Top Panel') {
    return { width: c.width, depth: c.depth || 321, thickness: c.panelThickness || c.height || 18 };
  }
  const isPanel = c.subtype === 'Side Panel';
  return {
    width: fillerHeightMm(c),
    depth: isPanel ? (c.depth || 581) : c.width,
    thickness: isPanel ? (c.panelThickness || c.frontMaterialThickness || 18) : 18,
  };
}

// A Filler is just an 18mm board with nothing solid behind it to screw into, so
// it's backed by an L-shaped cleat cut from carcass material: one leg screws to
// the adjoining cabinet's side, the filler face then screws to the other. 3mm
// short of the filler's own height so it never telegraphs past the filler's top
// or bottom edge. Shared by the master cut list and the cost proposal so they
// never disagree on what's actually cut.
export function fillerCleatDims(c) {
  return { width: Math.max(0, fillerHeightMm(c) - 3), depth: 100, thickness: 18 };
}

// A base-height Filler on a Gola kitchen sits under the countertop like a door
// front, so it's cut the same GOLA_FRONT_REDUCTION_MM short to leave the same
// gap under the countertop for the L-channel (isGolaFiller in KitchenPlanner3D.jsx).
export function isGolaBaseFiller(c) {
  return c.subtype === 'Filler' && c.doorStyle === 'Gola' && c.height === c.baseHeight && (c.elevation || 0) === 0;
}

function fillerHeightMm(c) {
  return isGolaBaseFiller(c) ? c.height - GOLA_FRONT_REDUCTION_MM : c.height;
}

// Builds the calculateCabinet() input from a saved cabinet object — shared by the
// cut list and the cost proposal so a subtype's door/drawer rules (Blind's narrow
// door, Hob + Oven's no-wood-door front, drawer counts, etc.) price the same way
// they get cut.
export const FLOATING_CATEGORIES = ['base', 'vanity', 'corner', 'tall'];
export const BRACKET_SPAN_MM = 600;

export function hangingHardware(width, category) {
  const W = Math.max(0, Number(width) || 0);
  const rails = category === 'tall' ? 2 : 1;
  const perRail = 2 + Math.max(0, Math.ceil((W - BRACKET_SPAN_MM) / BRACKET_SPAN_MM));
  return { rail_m: Math.round(rails * W) / 1000, brackets: rails * perRail };
}

export function cabinetConfig(c) {
  return {
    width: c.width, height: c.height, depth: c.depth,
    material: c.material, doorStyle: c.doorStyle,
    shelves: hasGlassShelves(c) ? 0 : shelfCountFor(c),
    cabinetType: c.category,
    doorCount: c.doorCount,
    subtype: c.subtype,
    zonePreset: resolveZonePreset(c),
    drawerType: c.drawerType,
    drawerSystem: c.drawerSystem,
    drawerBoxConstruction: c.drawerBoxConstruction,
    baseHeight: c.baseHeight,
    skirtingHeight: c.skirtingHeight,
    heightStandardId: c.heightStandardId,
    drawerSmall: c.drawerSmall,
    drawerBig: c.drawerBig,
    openBoxMaterialSource: c.openBoxMaterialSource,
    shelfMaterial: c.shelfMaterial,
    shelfDouble: hasDoubleShelves(c),
    nicheLowerDoorH: c.nicheLowerDoorH,
    nicheUpperDoorH: c.nicheUpperDoorH,
    hoodFrontH: c.hoodFrontH,
    hoodShelfH: c.hoodShelfH,
    ovenMicroDrawerH: c.ovenMicroDrawerH,
    ovenMicroGrillH: c.ovenMicroGrillH,
    ovenMicroH: c.ovenMicroH,
    ovenMicroW: c.ovenMicroW,
    ovenMicroSides: c.ovenMicroSides,
    accessories: c.accessories,
    legDepth: c.legDepth,
    blindSide: c.blindSide,
    blindWidth: c.blindWidth,
    ...(c.floating && FLOATING_CATEGORIES.includes(c.category) ? { floating: true } : {}),
  };
}

// Detects where two floor-standing cabinets meet at a 90°/270° outer corner (e.g. an L-shaped
// run turning after a blind corner cabinet). hasNeighbor()-style same-row checks in the 3D
// renderer only cover straight runs (same rotation); this covers the perpendicular case so both
// the BOM elbow count and the 3D skirting render agree on where corner joints actually are.
export function detectCornerJoins(cabinets) {
  const TOL = 15; // mm tolerance for "touching" corners
  const corners = (cab) => {
    const x = cab.x, y = cab.y, w = cab.width, h = cab.depth;
    const cx = x + w / 2, cy = y + h / 2;
    const rad = ((cab.rotation || 0) * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => [
      cx + (px - cx) * cos - (py - cy) * sin,
      cy + (px - cx) * sin + (py - cy) * cos,
    ]);
  };
  const joins = [];
  for (let i = 0; i < cabinets.length; i++) {
    for (let j = i + 1; j < cabinets.length; j++) {
      const a = cabinets[i], b = cabinets[j];
      const rotDiff = (((a.rotation || 0) - (b.rotation || 0)) % 360 + 360) % 360;
      if (rotDiff !== 90 && rotDiff !== 270) continue;
      const cornersA = corners(a), cornersB = corners(b);
      let touch = null;
      outer: for (const pa of cornersA) {
        for (const pb of cornersB) {
          if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) <= TOL) { touch = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]; break outer; }
        }
      }
      if (touch) joins.push({ aId: a.id, bId: b.id, x: touch[0], y: touch[1] });
    }
  }
  return joins;
}

function round2(v) {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function getDefaultDoorCount(width) {
  if (width < 600) return 1;
  if (width === 600) return 1;
  return 2;
}

// One door across the cabinet's width (a tall unit's stacked lower + upper pair
// counts as one) -- these get a Hinge Left/Right choice (cab.hingeSide, default
// left). Two-wide doors always open from the middle, so they don't.
export function hasSingleDoorWidth(c) {
  if (!isCarcassCabinet(c) || isOpenBox(c) || APPLIANCE_SUBTYPES.includes(c.subtype)) return false;
  if (['Blind', 'Hob + Oven'].includes(c.subtype)) return false;
  const zonePreset = resolveZonePreset(c);
  if (zonePreset) return zonePreset.zones.some(z => z.type === 'door') && zonePreset.doorCount !== 2;
  const n = c.doorCount ?? getDefaultDoorCount(c.width);
  const columns = c.category === 'tall' && n > 1 ? Math.round(n / 2) : n;
  return columns === 1;
}

// Hinges per door by height, following Blum's chart for standard-weight doors;
// heavy or extra-wide doors aren't accounted for yet.
export function getHingeCount(doorHeight) {
  if (doorHeight <= 900) return 2;
  if (doorHeight <= 1400) return 3;
  if (doorHeight <= 2000) return 4;
  return 5;
}

// Interior-layout presets for Drawers/2Drw+Door cabinets -- single source of truth
// shared by the picker UI, the 3D render, and the BOM/cost engine so they never
// disagree on what a given layout actually looks like. Zones are listed TOP-to-
// BOTTOM (zones[0] is the topmost front) -- e.g. '2_small_1_door' puts 2 drawers
// above 1 door, matching the "2Drw+Door" subtype's own name/real cabinet convention.
//
// buildZonePresets({ height, drawerSmall, drawerBig }) uses the room's height
// standard: drawers at its small/big sizes, the full-height drawer and the door
// zones filling the rest of the real height (Demadera 740: 4 x 185, 2 x 370,
// 185 + 555, 2 x 185 + 370). A plain number is a cabinet placed before height
// standards and keeps the old snap to H720 (180/360) or H800 (200/400).
export function buildZonePresets(spec) {
  let h, small, big;
  if (spec && typeof spec === 'object' && spec.drawerSmall > 0 && spec.drawerBig > 0) {
    h = Number(spec.height) || 0;
    small = Number(spec.drawerSmall);
    big = Number(spec.drawerBig);
  } else {
    const height = spec && typeof spec === 'object' ? spec.height : spec;
    h = height >= 780 ? 800 : 720;
    small = h === 800 ? 200 : 180;
    big = h === 800 ? 400 : 360;
  }
  const huge = h;
  const doorBig = h - small;
  const doorSmall = h - 2 * small;

  return [
    { id: '1_big_drawer', labelKey: 'zonePresetPicker.preset1BigDrawer', zones: [{ type: 'drawer', h: huge }] },
    { id: '2_drawers', labelKey: 'zonePresetPicker.preset2Drawers', zones: [{ type: 'drawer', h: big }, { type: 'drawer', h: big }] },
    { id: '4_drawers', labelKey: 'zonePresetPicker.preset4Drawers', zones: [{ type: 'drawer', h: small }, { type: 'drawer', h: small }, { type: 'drawer', h: small }, { type: 'drawer', h: small }] },
    { id: '2_small_1_big_drawer', labelKey: 'zonePresetPicker.preset2Small1BigDrawer', zones: [{ type: 'drawer', h: small }, { type: 'drawer', h: small }, { type: 'drawer', h: big }] },
    { id: '1_small_drawer_1_door', labelKey: 'zonePresetPicker.preset1SmallDrawer1Door', zones: [{ type: 'drawer', h: small }, { type: 'door', h: doorBig }], doorCount: 1 },
    { id: '1_small_drawer_2_doors', labelKey: 'zonePresetPicker.preset1SmallDrawer2Doors', zones: [{ type: 'drawer', h: small }, { type: 'door', h: doorBig }], doorCount: 2 },
    { id: '2_small_1_door', labelKey: 'zonePresetPicker.preset2Small1Door', zones: [{ type: 'drawer', h: small }, { type: 'drawer', h: small }, { type: 'door', h: doorSmall }], doorCount: 1 },
  ];
}

// Small drawer zones (180 at H720, 200 at H800) stacked in a run pair up two by
// two with no channel inside a pair: the upper one pulls from the channel above
// it, the lower one from the channel below it. True when zone i is the lower
// drawer of such a pair.
const GOLA_SMALL_DRAWER_MAX_MM = 200;
function isLowerOfSmallPair(zones, i) {
  const cur = zones[i];
  if (!cur || cur.type !== 'drawer' || cur.h > GOLA_SMALL_DRAWER_MAX_MM) return false;
  let runIndex = 0;
  for (let j = i - 1; j >= 0 && zones[j].type === 'drawer' && zones[j].h === cur.h; j--) runIndex++;
  return runIndex % 2 === 1;
}

// A Gola C-channel sits between two adjacent zones so you can hook a finger under
// the front below it and pull it open (the topmost zone instead opens via the
// carcass's own shared L-channel, so index 0 never gets one here). The lower
// drawer of a small pair gets none (isLowerOfSmallPair): '4_drawers' has a single
// C between the 2nd and 3rd drawer, '2_small_1_big_drawer' one above the big one.
export function golaNeedsChannelAbove(zones, i) {
  if (i <= 0) return false;
  return !isLowerOfSmallPair(zones, i);
}

// A Gola drawer with no channel directly above or below it has nothing to pull
// from -- e.g. the 4th drawer of '4_drawers' -- so it opens push-to-open (TIP-ON).
export function golaDrawerHasNoPull(zones, i) {
  if (i === 0) return false;
  const channelBelow = i + 1 < zones.length && golaNeedsChannelAbove(zones, i + 1);
  return !golaNeedsChannelAbove(zones, i) && !channelBelow;
}

// mm eaten from the top of zone i's slot by whatever sits directly above it: the
// topmost zone always sits below the carcass's shared L-channel (25mm); every
// other zone gets the same 25mm C-channel gap only when golaNeedsChannelAbove
// says it needs its own pull point -- otherwise there's no milled channel there
// at all, so the fronts stack on a normal reveal instead (handled by the generic
// +3mm edge clearance applied at every call site, same as a non-Gola front).
export function golaChannelGapMm(zones, i) {
  if (i === 0) return GOLA_CHANNEL_MM;
  return golaNeedsChannelAbove(zones, i) ? GOLA_CHANNEL_MM : 0;
}

// A Gola small drawer front is always cut 15mm short of its zone (180 -> 165 at
// H720, 200 -> 185 at H800). A pair shares the 30 a channel costs; a lone small
// drawer hands the other 15 to the front below its channel, so '1_small_drawer_1_door'
// is 165 + 495 at H720 -- every layout's fronts add up to the same total.
const GOLA_SMALL_DRAWER_REDUCTION_MM = 15;
const isSmallDrawer = (z) => z?.type === 'drawer' && z.h <= GOLA_SMALL_DRAWER_MAX_MM;

// How much shorter than its zone a Gola front is cut.
export function golaFrontReductionMm(zones, i) {
  if (isSmallDrawer(zones[i])) return GOLA_SMALL_DRAWER_REDUCTION_MM;
  const base = golaChannelGapMm(zones, i) > 0 ? GOLA_FRONT_REDUCTION_MM : 3;
  const prevIsLoneSmall = i > 0 && isSmallDrawer(zones[i - 1])
    && !isLowerOfSmallPair(zones, i - 1) && golaNeedsChannelAbove(zones, i);
  return prevIsLoneSmall ? base + GOLA_SMALL_DRAWER_REDUCTION_MM : base;
}

const DEFAULT_ZONE_PRESET_ID = { Drawers: '4_drawers', '2Drw+Door': '2_small_1_door' };

// Resolves a cabinet's actual interior layout: whatever the user picked, or a
// sensible per-subtype default for cabinets placed before this feature existed
// (or that were never touched in the picker). Returns null for non-drawer subtypes.
// What buildZonePresets needs for a cabinet: its own height and, when it was
// placed under a height standard, that standard's drawer sizes.
export function zonePresetSpec(c) {
  const sizes = cabinetDrawerSizes(c);
  return sizes ? { height: c.height, ...sizes } : c.height;
}

export function resolveZonePreset(c) {
  if (!['Drawers', '2Drw+Door'].includes(c.subtype)) return null;
  if (c.zonePreset && Array.isArray(c.zonePreset.zones) && c.zonePreset.zones.length > 0) return c.zonePreset;
  const presets = buildZonePresets(zonePresetSpec(c));
  return presets.find(p => p.id === DEFAULT_ZONE_PRESET_ID[c.subtype]) || presets[0];
}

// The cabinet's own skirting/leg height (heights.js) -- no snapping to the
// nearest preset, so a 740 base gets the same legs here as in the 3D view.
function chooseToeKickAndLegs(config, height) {
  const legH = legHeightFor({ skirtingHeight: config.skirtingHeight, baseHeight: config.baseHeight ?? height });
  const preset = config.heightStandardId || (legH === 150 ? 'H720' : 'H800');
  return { toeKickH: legH, legH, preset };
}

export const isOpenBox = (c) => c?.subtype === 'Open Shelf';

// A glass-door cabinet whose Box Color is the front material (gloss, laminate...)
// has no matching 3mm back, so it's built like an open box -- full-depth top and
// bottom, 18mm box-board back -- just with its glass doors on.
export const hasBoxBoardBack = (c) => isOpenBox(c)
  || (isGlassDoorCabinet(c) && c.openBoxMaterialSource === 'front');

// Which board a carcass panel is cut from: 'back' (the HDF back, its own stock
// material), 'front' (fixed front panels, or an open box whose Box Color is the
// front material) or 'carcass'.
export function panelFace(p) {
  if (isBackPanel(p)) return 'back';
  if (p.faceMaterial === 'front' || p.name.includes('Front panel')) return 'front';
  return 'carcass';
}

// An open box is on show inside and out, so every piece -- back included -- is
// the same board as the box (carcass, or the front material when the cabinet's
// Box Color is set to front). No grooves: the top and bottom run the full depth
// between the sides, and the back sits between the sides and between the top and
// bottom, set OPEN_BOX_BACK_GAP in from their rear edge. Front edges of
// sides/top/bottom are banded.
export const OPEN_BOX_BACK_GAP = 18;
export function openBoxPanels(W, H, D, faceMaterial) {
  const innerW = round2(W - 2 * T);
  const piece = (p) => ({ thickness: T, faceMaterial, ...p });
  return [
    piece({ name: 'Side panel', qty: 2, width: H, depth: D, edgeFront: true, notes: 'Open box side' }),
    piece({ name: 'Top panel', qty: 1, width: innerW, depth: D, edgeFront: true, notes: '(W - 2T) × D, between sides' }),
    piece({ name: 'Bottom panel', qty: 1, width: innerW, depth: D, edgeFront: true, notes: '(W - 2T) × D, between sides' }),
    piece({ name: 'Back panel (box board)', qty: 1, width: innerW, depth: round2(H - 2 * T), notes: `(W - 2T) × (H - 2T), between sides and top/bottom, ${OPEN_BOX_BACK_GAP}mm in from the rear, no groove` }),
  ];
}

// Edge banding per part side, R being the part's front edge. Any carcass edge
// that sits directly behind a door/drawer front when the cabinet is closed is
// banded in the front's own color, so opening the front shows a carcass edge
// that matches it. Push cabinets additionally band the sides' top/bottom
// edges in carcass color.
export function getEdgeBanding(partName, carcassColor, frontColor, carcassMat, frontMat, doorStyle) {
  const cc = carcassMat || carcassColor || 'Carcass'
  const fc = frontMat || frontColor || 'Front'
  const none = { T: 'None', B: 'None', L: 'None', R: 'None' }
  if (partName.includes('Back') || partName.includes('HDF')) return none
  if (partName.includes('Door') || partName.includes('Front panel') || partName.includes('Drawer front') || partName === 'Blind filler') {
    return { T: fc, B: fc, L: fc, R: fc }
  }
  if (partName === 'Side panel') {
    return doorStyle === 'Push' ? { T: cc, B: cc, L: 'None', R: fc } : { ...none, R: fc }
  }
  if (['Top panel', 'Bottom panel', 'Fixed panel', 'Front rail'].includes(partName)) return { ...none, R: fc }
  // A sink's bottom rail has its exposed long edge banded in carcass color.
  if (partName === 'Bottom rail') return { ...none, R: cc }
  // A blind stile's front edge shows beside the door; its back edge is carcass.
  if (partName === 'Blind stile') return { ...none, R: fc, L: cc }
  // Loose wood shelves are banded all round in carcass color.
  if (partName === 'Shelf (18mm)') return { T: cc, B: cc, L: cc, R: cc }
  if (partName.includes('Shelf') || partName.includes('Bottom')) {
    return { ...none, R: cc }
  }
  if (partName.includes('Toe')) return { ...none, T: cc }
  return none
}

// Edge banding for one calculateCabinet() panel. An open box has no fronts to
// match, so its sides/top/bottom (edgeFront) are banded in the box board itself.
// Carcass edges behind a bought-in glass door (behindGlass) have no front board to
// match, so they take the carcass color. A wall cabinet's side (endsBanded) also
// has its top and bottom edges banded in carcass color (an open box's in its box
// board), whatever the door style.
export function panelEdgeBanding(p, carcassColor, frontColor, carcassMat, frontMat, doorStyle) {
  const cc = carcassMat || carcassColor || 'Carcass'
  if (p.shelfLayer) return { T: 'None', B: 'None', L: 'None', R: 'None' }
  if (p.name === 'Shelf (18mm)' && p.doubleShelf) {
    const band = `${p.faceMaterial === 'front' ? (frontMat || frontColor || 'Front') : cc} · ${WIDE_EDGE_BAND_MM}mm`
    return { T: band, B: band, L: band, R: band }
  }
  if (p.edgeFront) {
    const box = p.faceMaterial === 'front' ? (frontMat || frontColor || 'Front') : cc
    const ends = p.endsBanded ? box : 'None'
    return { T: ends, B: ends, L: 'None', R: box }
  }
  // An open box's wood shelf in the front material is banded all round in it.
  if (p.name === 'Shelf (18mm)' && p.faceMaterial === 'front') {
    const fc = frontMat || frontColor || 'Front'
    return { T: fc, B: fc, L: fc, R: fc }
  }
  const eb = p.behindGlass
    ? getEdgeBanding(p.name, carcassColor, carcassColor, carcassMat, carcassMat, doorStyle)
    : getEdgeBanding(p.name, carcassColor, frontColor, carcassMat, frontMat, doorStyle)
  return p.endsBanded ? { ...eb, T: cc, B: cc } : eb
}

// Fillers, Side Panels and Panels are front-material pieces on show, banded all
// round in the front color. Other flat pieces aren't banded.
export function flatPieceEdgeBanding(c, frontMat) {
  if (!['Filler', 'Side Panel', 'Panel'].includes(c.subtype)) return {}
  const fc = frontMat || 'Front'
  return { T: fc, B: fc, L: fc, R: fc }
}

// Banded length (mm) of a calculateCabinet() result per edge band, keyed by the
// carcass/front material names passed in. L/R run along a panel's width, T/B
// along its depth; doors/drawer fronts are banded all round in the front
// material (bought-in aluminium glass doors aren't banded).
export function edgeBandingByMaterialMm(result, doorStyle, carcassMat = 'Carcass', frontMat = 'Front') {
  const totals = {}
  const add = (mat, mm) => { if (mat !== 'None' && mm > 0) totals[mat] = (totals[mat] || 0) + mm }
  result.panels.forEach(p => {
    const eb = panelEdgeBanding(p, null, null, carcassMat, frontMat, doorStyle)
    add(eb.L, p.width * p.qty); add(eb.R, p.width * p.qty)
    add(eb.T, p.depth * p.qty); add(eb.B, p.depth * p.qty)
  })
  ;[...result.doors.filter(d => !d.glassDoor), ...result.drawerFronts].forEach(d => add(frontMat, 2 * (d.width + d.height)))
  return totals
}

// Banded length (mm) per edge band of a non-carcass piece: a Filler/Side Panel/
// Panel all round, plus a Filler's fixing cleat front edge, all in the front material.
export function flatPieceEdgeBandingByMaterialMm(c, frontMat = 'Front') {
  if (Object.keys(flatPieceEdgeBanding(c, frontMat)).length === 0) return {}
  const { width, depth } = nonCarcassPieceDims(c)
  return { [frontMat]: 2 * (width + depth) + (c.subtype === 'Filler' ? fillerCleatDims(c).width : 0) }
}

export function calculateCabinet(config) {
  const W = Number(config.width);
  const H = Number(config.height);
  const D = Number(config.depth);
  const material = (config.material || 'particleboard').toLowerCase();
  const isHoodCab = isHoodCabinet(config);
  const hoodSpec = isHoodCab ? hoodCabinetSpec(config) : null;
  const doorStyle = isHoodCab && config.doorStyle === 'Gola' ? 'Push' : (config.doorStyle || 'Handle');
  const requestedDoorCount = Number(config.doorCount || getDefaultDoorCount(W));
  const isOvenTower = config.subtype === 'Oven Tower' || config.subtype === 'Double Oven';
  const isNiche = config.subtype === APPLIANCE_NICHE;
  const isOvenMicro = isOvenMicroTower(config);
  const omt = isOvenMicro ? ovenMicroTowerSpec(config) : null;
  // The oven(s) occupy the cavity — no adjustable shelves default for these.
  const openBox = isOpenBox(config);
  const boxBoardBack = hasBoxBoardBack(config);
  // Glass open boxes and glass-door cabinets get glass shelves instead
  // (glassShelfSpec); a wood-shelf open box cuts them from its box board below.
  const woodShelfOpenBox = openBox && config.shelfMaterial === 'wood';
  const shelves = ((openBox && !woodShelfOpenBox) || isGlassDoorCabinet(config)) ? 0 : Number(config.shelves ?? (isOvenMicro ? 1 : isOvenTower ? ovenTowerShelfTotal(config) : isLShape(config) ? 1 : config.cabinetType === 'tall' && !isOvenTower ? 4 : 0));
  const drawerType = (config.drawerType || 'Wood Box');
  // Drawer runner system: 'LEGRABOX' (integrated box), 'Tandem' (runner + wood box),
  // 'Local Bearing' (runner + wood box), or any custom system name from the catalog.
  const drawerSystem = (config.drawerSystem || 'Local Bearing');
  // box_construction from DrawerSystem API drives the branch; regex only for legacy saved data
  const systemHasIntegratedBox = config.drawerBoxConstruction
    ? config.drawerBoxConstruction === 'metal_sided'
    : /legrabox|tandembox|integrated/i.test(drawerSystem);
  const isDrawerCab = config.subtype === 'Drawers' || config.subtype === '2Drw+Door';
  const cabinetType = config.cabinetType || config.category || 'base';
  const { thickness: backT, materialCode: backMaterialCode, construction: companyConstruction } = resolveBackPanel();
  const backConstruction = (config.backConstruction ?? companyConstruction) === 'groove' ? 'groove' : 'surface';

  // Wall and tall cabinets don't sit on the floor with a toe kick + legs
  const hasFloorBase = cabinetType === 'base';
  const floorBase = hasFloorBase
    ? chooseToeKickAndLegs(config, H)
    : { toeKickH: 0, legH: 0, preset: cabinetType === 'wall' ? 'WALL' : 'TALL' };
  const floating = !!config.floating && FLOATING_CATEGORIES.includes(cabinetType);
  const { toeKickH, legH, preset } = floating ? { ...floorBase, toeKickH: 0, legH: 0 } : floorBase;

  const bottomW = round2(W - 2 * T);
  // A Gola wall cabinet's finger pull is the door itself overhanging the carcass:
  // the door stays full height (H - 3) and the carcass is cut 25mm short instead.
  const isWallGola = cabinetType === 'wall' && doorStyle === 'Gola' && !openBox;
  const carcassH = isWallGola ? round2(H - GOLA_CHANNEL_MM) : H;
  const isSink = ['Sink', 'Single Sink', 'Double Sink'].includes(config.subtype);
  const isHobOvenNoBack = config.subtype === 'Hob + Oven';
  const hasBlindPanel = config.subtype === 'Blind' && cabinetType !== 'wall';
  const hasPantryFixedPanel = config.subtype === 'Pantry' && cabinetType === 'tall'
    && Number.isFinite(requestedDoorCount) && requestedDoorCount > 1;
  // Wall cabinets (incl. glass-door ones): top and bottom are 20mm short of the
  // sides and the back sits right behind them, leaving (20 - back thickness) of
  // side free at the back. Other cabinets keep 30mm behind the back.
  const isWallCab = cabinetType === 'wall';
  // A grooved back: the sides, top and bottom all run the full depth D with the
  // groove setback from their back edge; the back is let into the grooves.
  // Open boxes (their own board back) and sinks (no back) aren't grooved.
  const grooveCfg = config.backGroove || MACHINING_CONFIG.backGroove;
  const grooved = backConstruction === 'groove' && !boxBoardBack && !isSink && !isHobOvenNoBack;
  // backInto: how far the back reaches into each groove.
  const backGroove = grooved ? {
    width: round2(backT + grooveCfg.widthClearance), depth: grooveCfg.depth, setback: grooveCfg.setback,
    backInto: grooveCfg.depth - grooveCfg.backClearance,
  } : null;
  const backInto = grooved ? backGroove.backInto : 0;
  // The groove's front wall: whatever stands in front of the back stops here.
  const grooveFrontD = grooved ? round2(D - backGroove.setback - backGroove.width) : null;
  const bottomD = grooved ? D : round2(D - (isWallCab ? WALL_BACK_GAP_MM + backT : BOTTOM_SETBACK_MM));
  const bottomFormula = grooved ? 'D, grooved for the back' : `(D - ${isWallCab ? WALL_BACK_GAP_MM + backT : BOTTOM_SETBACK_MM})`;
  const lLeg = isLShape(config) ? lShapeLeg({ width: W, depth: D, legDepth: config.legDepth }) : null;
  const lNotchNote = lLeg != null
    ? ` — L-SHAPE: cut as a full rectangle, then CUT OUT the front corner notch ${round2(W - lLeg)} × ${round2(D - lLeg)}mm`
    : '';
  const panels = [];
  if (boxBoardBack) {
    panels.push(...openBoxPanels(W, carcassH, D, config.openBoxMaterialSource === 'front' ? 'front' : 'carcass'));
  } else {
  panels.push({
    name: 'Side panel',
    qty: 2,
    width: carcassH,
    depth: lLeg != null ? lLeg : D,
    thickness: T,
    notes: isWallGola ? `Vertical sides (H - ${GOLA_CHANNEL_MM}, Gola finger pull)` : (lLeg != null ? `End panels of each arm (H × legDepth)` : 'Vertical sides'),
  });

  if (isHoodCab) {
    panels.push({
      name: 'Fixed panel',
      qty: 1,
      width: bottomW,
      depth: grooved ? grooveFrontD : bottomD,
      thickness: T,
      notes: `(W - 2T) × ${grooved ? `(D - ${backGroove.setback} - ${backGroove.width})` : bottomFormula}, hood shelf ${hoodSpec.shelfZ}mm up: the hood mounts under it, duct hole cut to the hood`,
    });
  } else {
  panels.push({
    name: 'Bottom panel',
    qty: 1,
    width: bottomW,
    depth: bottomD,
    thickness: T,
    notes: `(W - 2T) × ${bottomFormula}${lNotchNote}`,
  });
  }

  // Wall and tall cabinets (incl. pantry) don't get front/back rails —
  // they get a top panel matching the bottom panel instead. Base cabinets
  // keep rails (no top panel; countertop sits on top).
  const usesTopPanel = cabinetType === 'wall' || cabinetType === 'tall';
  if (usesTopPanel) {
    panels.push({
      name: 'Top panel',
      qty: 1,
      width: bottomW,
      depth: bottomD,
      thickness: T,
      notes: `(W - 2T) × ${bottomFormula}, same as bottom panel`,
    });
    // A pantry with more than one door splits into lower + upper doors; a fixed
    // panel sits behind that joint (the door clearance), cut like the top panel.
    if (hasPantryFixedPanel) {
      // With a grooved back it stops at the groove's front wall, the back
      // running past it.
      panels.push({
        name: 'Fixed panel',
        qty: 1,
        width: bottomW,
        depth: grooved ? grooveFrontD : bottomD,
        thickness: T,
        notes: grooved
          ? `(W - 2T) × (D - ${backGroove.setback} - ${backGroove.width}), behind the door joint, stops at the back groove`
          : `(W - 2T) × ${bottomFormula}, behind the door joint`,
      });
    }
  } else {
    const railW = bottomW;
    panels.push({
      name: 'Front rail',
      qty: 1,
      width: railW,
      depth: 100,
      thickness: T,
      notes: lLeg != null ? 'Front rail (arm 1)' : 'Front rail',
    });
    panels.push({
      name: 'Back rail',
      qty: 1,
      width: railW,
      depth: 100,
      thickness: T,
      notes: lLeg != null ? 'Back rail (arm 1)' : 'Back rail',
    });
    if (lLeg != null) {
      const railWArm2 = round2(D - 2 * T);
      panels.push({ name: 'Front rail', qty: 1, width: railWArm2, depth: 100, thickness: T, notes: 'Front rail (arm 2)' });
      panels.push({ name: 'Back rail',  qty: 1, width: railWArm2, depth: 100, thickness: T, notes: 'Back rail (arm 2)' });
    }
  }

  if (isSink) {
    // Sink cabinets are left open at the back for the plumbing -- no back at all,
    // just a rail standing at the back end of the bottom panel.
    panels.push({
      name: 'Bottom rail',
      qty: 1,
      width: bottomW,
      depth: 100,
      thickness: T,
      notes: 'Sink rail at back of bottom panel',
    });
  } else if (!isHobOvenNoBack) {
    // Surface: 8mm past the inner width each side, the carcass height less 2mm.
    // Grooved: into each groove less the clearance; height between the top and
    // bottom grooves, or with rails (no top) from the bottom groove to the top edge.
    const backW = grooved ? round2(bottomW + 2 * backInto) : round2(bottomW + 16);
    const backH = !grooved ? round2(carcassH - 2)
      : isHoodCab ? round2(carcassH - T + backInto)
      : usesTopPanel ? round2(carcassH - 2 * T + 2 * backInto)
      : round2(carcassH - T + backInto);
    panels.push({
      name: 'Back panel (HDF)',
      qty: 1,
      width: backW,
      depth: backH,
      thickness: backT,
      kind: 'hdf_back',
      materialCode: backMaterialCode,
      notes: grooved
        ? `${backT}mm HDF, in a ${backGroove.width}×${backGroove.depth} groove`
        : lLeg != null ? `${backT}mm HDF (arm 1, against wall 1)` : `${backT}mm HDF`,
    });
    if (lLeg != null) {
      const backWArm2 = grooved ? round2(D - 2 * T + 2 * backInto) : round2(D - 2 * T + 16);
      panels.push({
        name: 'Back panel (HDF)',
        qty: 1,
        width: backWArm2,
        depth: backH,
        thickness: backT,
        kind: 'hdf_back',
        materialCode: backMaterialCode,
        notes: `${backT}mm HDF (arm 2, against wall 2)`,
      });
    }
  }

  // A blind corner (base or tall) closes off its blind section with a board panel
  // across the front, backed at its door-side end by a doubled vertical stile the
  // door hinges mount on. The panel spans the blind section less the side and the
  // stile; both run H - 2T between the bottom and the rails/top panel, or H - 85
  // under a base unit's Gola channel (tall units have no top channel).
  if (hasBlindPanel) {
    const blindH = doorStyle === 'Gola' && cabinetType !== 'tall' ? round2(H - 85) : round2(H - 2 * T);
    panels.push({
      name: 'Blind panel',
      qty: 1,
      width: round2(blindPanelWidth(config) - 2 * T),
      depth: blindH,
      thickness: T,
      notes: `Closes the blind section on the ${blindSideOf(config).toUpperCase()}, no edge banding`,
    });
    panels.push({
      name: 'Blind stile',
      qty: 2,
      width: blindH,
      depth: BLIND_STILE_DEPTH,
      thickness: T,
      notes: 'Doubled, at the door end of the blind panel; door hinges mount on it',
    });
  }

  }

  if (isOvenMicro) {
    const fixedD = grooved ? grooveFrontD : bottomD;
    panels.push({
      name: 'Fixed panel',
      qty: 3,
      width: bottomW,
      depth: fixedD,
      thickness: T,
      notes: `(W - 2T) × ${grooved ? `(D - ${backGroove.setback} - ${backGroove.width})` : bottomFormula}, tops at ${omt.fixedPanelTops.join(' / ')}mm: under the oven, under and over the microwave`,
    });
    if (omt.hasSides && omt.sideMode === 'doors') {
      panels.push({
        name: 'Partition',
        qty: 2,
        width: omt.microClearH,
        depth: round2(fixedD - 10),
        thickness: T,
        notes: `Between the microwave fixed panels, ${omt.microW}mm apart inside, screwed through the fixed panels above and below`,
      });
    } else if (omt.hasSides) {
      panels.push({
        name: 'Front panel (microwave filler)',
        qty: 2,
        width: round2(omt.sideW - 3),
        depth: round2(omt.microH - 3),
        thickness: T,
        faceMaterial: 'front',
        notes: `Fixed filler each side of the ${omt.microW}mm microwave`,
      });
    }
  }

  if (isOvenTower) {
    const zs = ovenTowerFixedPanelZs(config);
    panels.push({
      name: 'Fixed panel',
      qty: zs.length,
      width: bottomW,
      depth: grooved ? grooveFrontD : bottomD,
      thickness: T,
      notes: `(W - 2T) × ${grooved ? `(D - ${backGroove.setback} - ${backGroove.width})` : bottomFormula}, under and over the oven${zs.length > 2 ? 's' : ''}, undersides at ${zs.join(' / ')}mm`,
    });
  }

  if (config.subtype === 'Hob + Oven' && hobOvenFrontH({ height: H, doorStyle }) > 0) {
    panels.push({
      name: 'Front panel (under oven)',
      qty: 1,
      width: round2(W - 3),
      depth: hobOvenFrontH({ height: H, doorStyle }),
      thickness: T,
      faceMaterial: 'front',
      notes: 'Fixed front under the 595mm oven',
    });
  }

  // 1mm narrower than the bottom panel so the shelf drops in between the sides.
  const shelfW = round2(bottomW - 1);
  // Shelves are 10mm shallower than the top/bottom panels; a blind corner's also
  // clear its 75mm blind stile.
  // With a grooved back they stop shelfClearance in front of the groove.
  const shelfD = round2((grooved ? grooveFrontD - grooveCfg.shelfClearance : bottomD - 10)
    - (hasBlindPanel ? BLIND_STILE_DEPTH : 0));
  if (shelves > 0 && woodShelfOpenBox) {
    // Open box: the box board itself, 10mm shallower than the space in front of
    // its 18mm board back (same depth as its glass shelves would be).
    const doubleShelf = !!config.shelfDouble;
    const shelfFace = config.openBoxMaterialSource === 'front' ? 'front' : 'carcass';
    const openShelfD = round2(D - OPEN_BOX_BACK_GAP - T - 10);
    panels.push({
      name: 'Shelf (18mm)',
      qty: shelves,
      width: shelfW,
      depth: openShelfD,
      thickness: T,
      faceMaterial: shelfFace,
      doubleShelf,
      notes: doubleShelf
        ? `Per shelf, top layer of a ${2 * T}mm double shelf, glued onto its ${SHELF_LAYER}, banded all round with ${WIDE_EDGE_BAND_MM}mm band`
        : 'Per shelf, open box board, banded all round',
    });
    if (doubleShelf) {
      panels.push({
        name: SHELF_LAYER,
        qty: shelves,
        width: shelfW,
        depth: openShelfD,
        thickness: T,
        faceMaterial: shelfFace,
        shelfLayer: true,
        notes: `Per shelf, bottom layer glued under the shelf (${2 * T}mm total), no banding`,
      });
    }
  } else if (shelves > 0) {
    panels.push({
      name: 'Shelf (18mm)',
      qty: shelves,
      width: shelfW,
      depth: shelfD,
      thickness: T,
      notes: `Per shelf${lNotchNote}`,
    });
  }

  // Gola doors sit under the 25mm milled channel plus clearance (30mm off the
  // height); Handle and Push doors cover the whole carcass front less a 3mm gap.
  // Wall Gola doors are full height too -- their carcass is the part cut short.
  const golaDoorHeight = isWallGola ? round2(H - 3) : round2(H - GOLA_FRONT_REDUCTION_MM);
  const fullDoorHeight = round2(H - 3);
  const isBlind = config.subtype === 'Blind';
  // The built-in oven's own fascia/door covers this cabinet's whole front —
  // there's no room left for a manufactured wood door.
  const isHobOven = config.subtype === 'Hob + Oven';
  const oneDoorWidth = isBlind ? round2(W - blindPanelWidth(config) - 3) : round2(W - 3);
  // Every door takes its own 3mm gap off its own slot (e.g. 800 wide x2 -> 397
  // each) instead of splitting a single 3mm gap between them.
  const splitDoorWidth = (n) => round2(W / n - 3);
  const twoDoorWidthEach = splitDoorWidth(2);

  const defaultDoorCount = getDefaultDoorCount(W);
  const doorCount = isLShape(config) ? 2 : isBlind ? 1 : (isHobOven || openBox) ? 0 : (Number.isFinite(requestedDoorCount) ? requestedDoorCount : defaultDoorCount);

  const isTallSplit = !isOvenTower && !isOvenMicro && !isNiche && config.cabinetType === 'tall' && doorCount > 1;
  const columnCount = isTallSplit ? Math.max(1, Math.round(doorCount / 2)) : doorCount;

  const doors = [];
  const doorWidths = [];
  // Lift-up on a plain wall cabinet (hoods, glass and open units never get one).
  const lift = (!isHoodCab && !isNiche && !openBox) ? liftEntry({ category: cabinetType, accessories: config.accessories }) : null;
  // A pull-out mounted on the front: the cabinet's front pulls out with it.
  const pullOut = (!isDrawerCab && !isHobOven && !openBox && !isBlind) ? pullOutEntry({ category: cabinetType, subtype: config.subtype, accessories: config.accessories }) : null;
  const pullFront = pullOut && pullOutMount(pullOut) === 'front';
  if (isLShape(config)) {
    // corner width - arm depth - side panel - gap (lShape.js), as the 3D view draws them.
    doorWidths.push(...lShapeDoorWidths({ width: W, depth: D, legDepth: config.legDepth }, T));
  } else if (columnCount === 1) {
    doorWidths.push(oneDoorWidth);
  } else if (columnCount === 2) {
    doorWidths.push(twoDoorWidthEach, twoDoorWidthEach);
  } else {
    const each = splitDoorWidth(columnCount);
    for (let i = 0; i < columnCount; i++) doorWidths.push(each);
  }

  if (isOvenTower) {
    // The oven(s) are a purchased appliance sitting in a cutout, flanked by a hinged
    // door below (storage under the oven) and a hinged door above. A single oven's
    // cavity bottom is anchored to the project's countertop height (baseHeight) so it
    // lines up with the worktop on neighboring base cabinets; a Double Oven's lower
    // oven drops to DOUBLE_OVEN_BOTTOM instead. Matches OvenTowerAppliance in
    // KitchenPlanner3D.jsx.
    const isDouble = config.subtype === 'Double Oven';
    const ovenCavityH = 595;
    const baseH = isDouble ? DOUBLE_OVEN_BOTTOM : (Number(config.baseHeight) || 800);
    const ovenTop = baseH + ovenCavityH * (isDouble ? 2 : 1);
    const label = isDouble ? 'ovens' : 'oven';
    const lowerH = round2(baseH - 3);
    const upperH = round2(H - ovenTop - 3);
    const ovenCols = Math.max(1, Math.round(doorCount / 2));
    const ovenDoorW = ovenCols === 1 ? round2(W - 3) : splitDoorWidth(ovenCols);
    [[lowerH, 'below'], [upperH, 'above']].forEach(([h, where]) => {
      for (let i = 0; i < ovenCols; i++) {
        doors.push({
          width: ovenDoorW, height: h, style: doorStyle,
          hinges: getHingeCount(h), handle: doorStyle === 'Handle', tipOn: doorStyle === 'Push',
          notes: `Door ${where} ${label}`,
        });
      }
    });
  } else if (isOvenMicro) {
    const upperDoorH = round2(omt.upperH - 3);
    [0, 1].forEach(() => {
      doors.push({
        width: splitDoorWidth(2), height: upperDoorH, style: doorStyle,
        hinges: getHingeCount(upperDoorH), handle: doorStyle === 'Handle', tipOn: doorStyle === 'Push',
        notes: 'Door above microwave',
      });
    });
    if (omt.hasSides && omt.sideMode === 'doors') {
      const sideDoorH = round2(omt.microH - 3);
      [0, 1].forEach(() => {
        doors.push({
          width: round2(omt.sideW - 3), height: sideDoorH, style: 'Push',
          hinges: getHingeCount(sideDoorH), handle: false, tipOn: true,
          notes: 'Small push-to-open door beside microwave',
        });
      });
    }
  } else if (isNiche) {
    // One door below and one above the appliance opening, both full width; the
    // opening itself is the finger pull, like an oven tower's.
    const { lower, upper, opening } = nicheDoorHeights(config);
    [[lower, 'Door below'], [upper, 'Door above']].forEach(([h, where]) => {
      doors.push({
        width: round2(W - 3), height: h, style: doorStyle,
        hinges: getHingeCount(h), handle: doorStyle === 'Handle', tipOn: doorStyle === 'Push',
        notes: `${where} ${opening}mm appliance opening`,
      });
    });
  } else if (isHoodCab) {
    doorWidths.forEach((dw) => {
      doors.push({
        width: round2(dw), height: hoodSpec.doorH, style: doorStyle,
        hinges: getHingeCount(hoodSpec.doorH), handle: doorStyle === 'Handle', tipOn: doorStyle === 'Push',
        notes: `Door above the built-in hood (${hoodSpec.frontH}mm hood front)`,
      });
    });
  } else if (isDrawerCab) {
    // Handled entirely below via the zone-driven layout — no generic full-height
    // door here (a Drawers/2Drw+Door cabinet's fronts all come from its zones).
  } else if (isTallSplit) {
    // Tall Gola: C-channel at base-cabinet-top level splits into lower + upper door.
    // Lower door is cut-identical to a base cabinet Gola door so fronts align.
    const bh = cabinetBaseHeight(config);
    const lowerH = round2(bh - GOLA_FRONT_REDUCTION_MM); // 770 (H800) / 690 (H720) — aligns with base run
    const upperH = round2(H - bh - 3);    // e.g. 2220 tall H800 -> 1417; 2000 -> 1197
    doorWidths.forEach((dw) => {
      doors.push({
        width: round2(dw), height: lowerH, style: doorStyle,
        hinges: getHingeCount(lowerH), handle: doorStyle === 'Handle', tipOn: doorStyle === 'Push',
        notes: 'Tall lower door (aligns with base run)',
      });
      doors.push({
        width: round2(dw), height: upperH, style: doorStyle,
        hinges: getHingeCount(upperH), handle: doorStyle === 'Handle', tipOn: doorStyle === 'Push',
        notes: 'Tall upper door',
      });
    });
  } else if (pullFront) {
    // One full-width front on the pull-out's runners instead of hinged doors.
    const frontH = doorStyle === 'Gola' ? golaDoorHeight : fullDoorHeight;
    doors.push({
      width: round2(W - 3), height: round2(frontH), style: doorStyle, hinges: 0,
      handle: doorStyle === 'Handle', tipOn: doorStyle === 'Push',
      notes: `Pull-out front (${pullOut.spec.name})`,
    });
  } else if (lift) {
    // A lift-up carries one full-width front whatever the door count; a bi-fold
    // splits it into two stacked fronts. Only the bottom one gets the pull.
    const frontH = doorStyle === 'Gola' ? golaDoorHeight : fullDoorHeight;
    const pull = { handle: doorStyle === 'Handle', tipOn: doorStyle === 'Push' };
    if (liftIsBiFold(lift)) {
      const { upper, lower } = biFoldHeights(frontH, liftSplit(lift));
      doors.push({ width: oneDoorWidth, height: upper, style: doorStyle, hinges: 0, handle: false, tipOn: false, notes: 'Bi-fold upper front' });
      doors.push({ width: oneDoorWidth, height: lower, style: doorStyle, hinges: 0, ...pull, notes: 'Bi-fold lower front' });
    } else {
      doors.push({ width: oneDoorWidth, height: round2(frontH), style: doorStyle, hinges: 0, ...pull, notes: `Lift-up front (${lift.spec.name})` });
    }
  } else {
  doorWidths.forEach((dw) => {
    const doorH = config.cabinetType === 'tall' ? round2(H - 3) : (doorStyle === 'Gola' ? golaDoorHeight : fullDoorHeight);
    const hinges = getHingeCount(doorH);
    doors.push({
      width: round2(dw),
      height: round2(doorH),
      style: doorStyle,
      hinges,
      handle: doorStyle === 'Handle',
      tipOn: doorStyle === 'Push',
      notes: doorStyle === 'Gola' ? 'Gola style' : '',
    });
  });
  }

  // ---- Interior layout (Drawers/2Drw+Door): one front per zone, top-to-bottom ----
  // Each zone becomes either a drawer front or a door, sized to the zone's own
  // height (matches the picker's chosen layout exactly, and the 3D render's
  // zone-driven CabinetDoors stacking). A door zone with doorCount:2 splits into
  // 2 side-by-side doors instead of 1 full-width door.
  const drawerFronts = [];
  if (isDrawerCab) {
    const zonePreset = config.zonePreset && Array.isArray(config.zonePreset.zones) && config.zonePreset.zones.length > 0
      ? config.zonePreset
      : { zones: [{ type: 'drawer', h: H }] }; // defensive fallback: a raw config with no zonePreset
    const zoneList = zonePreset.zones;
    // LEGRABOX-style height class is a fact of each drawer's own face height, not
    // of its position in the stack. 'small' is this cabinet's own height-tier
    // threshold (matches buildZonePresets' own small/big split).
    const smallZoneH = config.drawerSmall > 0 ? config.drawerSmall : (H >= 780 ? 200 : 180);
    zoneList.forEach((zone, zoneIdx) => {
      // Every front in a Gola stack sits behind whatever's milled above it (25mm
      // channel, or none at all when golaNeedsChannelAbove skips it) plus the
      // usual 3mm edge clearance every front gets; a small pair splits theirs
      // evenly (golaFrontReductionMm) — matching the 3D render's
      // computeGolaDrawerLayout, which shrinks each front by the same amount.
      const zoneReduction = doorStyle === 'Gola' ? golaFrontReductionMm(zoneList, zoneIdx) : 3;
      if (zone.type === 'door') {
        const widths = zonePreset.doorCount === 2 ? [twoDoorWidthEach, twoDoorWidthEach] : [oneDoorWidth];
        const dh = round2(zone.h - zoneReduction);
        widths.forEach((dw) => {
          doors.push({
            width: round2(dw), height: dh, style: doorStyle,
            hinges: getHingeCount(dh), handle: doorStyle === 'Handle', tipOn: doorStyle === 'Push',
            notes: 'Interior layout door',
          });
        });
      } else {
        // Gola drawers pull from the channel above or below them; only one with
        // neither (the 4th of '4_drawers') is push-to-open (TIP-ON).
        const tipOnGola = doorStyle === 'Gola' && golaDrawerHasNoPull(zoneList, zoneIdx);
        const runnerSize = systemHasIntegratedBox ? (zone.h <= smallZoneH ? 'M' : 'C') : undefined;
        drawerFronts.push({
          width: round2(W - 3),
          height: round2(zone.h - zoneReduction),
          style: doorStyle,
          runnerSize,
          opening: doorStyle === 'Gola' ? (tipOnGola ? 'TIP-ON' : 'channel') : doorStyle,
          tipOn: doorStyle === 'Push' ? true : (doorStyle === 'Gola' && tipOnGola),
          notes: doorStyle === 'Gola'
            ? (tipOnGola ? 'No channel to pull from: push-to-open (TIP-ON)' : 'Gola channel access')
            : (runnerSize ? `LEGRABOX ${runnerSize}` : ''),
        });
      }
    });
  }
  // A Glass Door cabinet's fronts are bought-in aluminium-framed glass doors
  // (priced per m² of the door's outer size, the supplier sizes the glass) --
  // not cut from the front board.
  if (isOvenMicro) {
    const frontH = round2(omt.drawerH - 3);
    const runnerSize = systemHasIntegratedBox ? (frontH <= 200 ? 'M' : 'C') : undefined;
    const tipOn = doorStyle === 'Push' || doorStyle === 'Gola';
    drawerFronts.push({
      width: round2(W - 3), height: frontH, style: doorStyle, runnerSize,
      opening: tipOn ? 'TIP-ON' : doorStyle, tipOn,
      notes: `Drawer under the oven grille${runnerSize ? `, LEGRABOX ${runnerSize}` : ''}`,
    });
  }
  if (isGlassDoorCabinet(config)) {
    doors.forEach(d => { d.glassDoor = true; d.notes = 'Aluminium glass door'; });
  }
  const drawerCount = drawerFronts.length;

  // ---- Gola aluminum profiles (aggregated to linear meters at room level) ----
  // Oven towers get no channel — the oven cutout itself gives both doors a finger pull.
  // A Drawers/2Drw+Door cabinet needs one C-channel above every zone that actually
  // needs its own pull point (golaNeedsChannelAbove) instead of the fixed single
  // channel other subtypes use.
  const zonesForGola = config.zonePreset?.zones || [];
  const numGolaChannels = isDrawerCab
    ? zonesForGola.reduce((n, _, i) => n + (golaNeedsChannelAbove(zonesForGola, i) ? 1 : 0), 0)
    : (config.cabinetType === 'tall' ? 1 : (drawerCount > 0 ? 1 : 0));
  const golaProfiles = (doorStyle === 'Gola' && !isOvenTower && !isOvenMicro && !isNiche && !openBox) ? {
    // Tall units have no top L-profile; their base-level channel is a C. Wall
    // units have none either -- the door overhanging the short carcass is the pull.
    L_meters: (config.cabinetType === 'tall' || isWallGola) ? 0 : round2(W / 1000 * 100) / 100,
    C_meters: round2(numGolaChannels * W / 1000 * 100) / 100,
  } : null;

  const hardware = {};
  hardware.legs = (floating || isWallCab || (hasFloorBase && (config.elevation ?? 0) > legH)) ? 0 : 4;
  if (floating) {
    const hang = hangingHardware(W, cabinetType);
    hardware.hanging_rail_m = hang.rail_m;
    hardware.hanging_brackets = hang.brackets;
  }
  // A sink's bottom rail takes two more confirmats.
  hardware.confirmats = isSink && !boxBoardBack ? 12 : 10;
  // The blind panel and its doubled stile take 16 x 30mm wood screws (12 + 4),
  // counted as confirmats for now.
  if (hasBlindPanel) hardware.confirmats += 16;
  // A pantry's fixed panel takes two confirmats per side.
  if (hasPantryFixedPanel) hardware.confirmats += 4;
  if (isOvenTower) {
    hardware.confirmats += ovenTowerFixedPanelZs(config).length * 2 * confirmatCount(grooved ? grooveFrontD : bottomD);
  }
  if (isOvenMicro) {
    const fixedD = grooved ? grooveFrontD : bottomD;
    hardware.confirmats += 3 * 2 * confirmatCount(fixedD)
      + (omt.hasSides && omt.sideMode === 'doors' ? 2 * 2 * confirmatCount(round2(fixedD - 10)) : 0);
    hardware.vent_grilles = 1;
    hardware.vent_grille_spec = `${round2(W - 3)} × ${omt.grillH}mm`;
  }
  // Wall cabinets hang on a pair of cabinet hangers instead of legs
  hardware.cabinet_hangers = cabinetType === 'wall' ? 2 : 0;
  hardware.dowels = 10;
  // No screwed-on HDF back: an open box's (or box-board glass-door cabinet's)
  // back is board fixed between the panels, and a sink cabinet has no back.
  hardware.back_screws = (boxBoardBack || isSink || isHobOvenNoBack) ? 0 : Math.ceil((W - 2 * T) / 100) * 2;
  hardware.shelf_pins = shelves * 4;
  const numHandles = doors.filter(d => d.handle).length + (doorStyle === 'Handle' ? drawerCount : 0);
  hardware.handles = numHandles;
  const numTipOn = doors.filter(d => d.tipOn).length + drawerFronts.filter(d => d.tipOn).length;
  if (drawerCount > 0) {
    hardware.drawer_runner_sets = drawerCount;
    hardware.drawer_system = drawerSystem;
    if (systemHasIntegratedBox) {
      hardware.runner_sizes = {
        M: drawerFronts.filter(d => d.runnerSize === 'M').length,
        C: drawerFronts.filter(d => d.runnerSize === 'C').length,
      };
    }
  }
  hardware.tip_on = numTipOn;
  // A lift-up system carries the front on its own mechanism: no hinges, no hinge
  // cups bored (machining reads d.hinges).
  if (accessoriesReplaceHinges(config)) doors.forEach(d => { d.hinges = 0; });
  hardware.hinges = doors.reduce((acc, d) => acc + d.hinges, 0);
  hardware.confirmat_spec = CONFIRMAT;
  hardware.edge_banding_spec = EDGE_BANDING;

  let drawerBox = null;
  if (drawerCount > 0) {
    if (!systemHasIntegratedBox && drawerType.toLowerCase().includes('wood')) {
      // The sides run the box's depth; the back and front sit between them, so
      // they're the box width less two board thicknesses; the base goes under
      // the whole box. Board and base thicknesses are the company's drawer box
      // board and bottom material (Settings), or the room's frozen ones.
      const { box: boxMat, bottom: bottomMat } = resolveDrawerMaterials();
      const t = boxMat.thickness, b = bottomMat.thickness;
      const boxW = round2(W - 2 * T - 2 * drawerRunnerClearance(config));
      const boxD = round2(D - 30 - 50);
      drawerBox = {
        type: 'Wood Box',
        system: drawerSystem,
        count: drawerCount,
        parts_per_drawer: [
          { name: `Drawer side (${t}mm)`, role: 'side', thickness: t, qty: 2, width: boxD, depth: 120 },
          { name: `Drawer back/front (${t}mm)`, role: 'frontback', thickness: t, qty: 2, width: round2(boxW - 2 * t), depth: 120 },
          { name: `Drawer base (${b}mm HDF)`, role: 'bottom', thickness: b, qty: 1, width: boxW, depth: boxD },
        ],
        side_thickness: t,
        back_thickness: t,
        base_thickness: b,
        false_front_thickness: 18,
        false_front_clearance_top: -3,
        false_front_clearance_bottom: -3,
      };
    } else {
      // Metal-sided systems (LEGRABOX etc.) supply the sides with the runner set
      // itself, but not the bottom -- that's a shop-cut board sized by the drawer
      // system's catalog entry (drawerBottomSpec: inner width and depth less its
      // deductions, its thickness).
      const bottom = drawerBottomSpec(config);
      const intBoxW = round2(W - 2 * T - bottom.widthDeduction);
      const intBoxD = round2(D - bottom.depthDeduction);
      drawerBox = {
        type: drawerType,
        system: drawerSystem,
        count: drawerCount,
        integrated_front: true,
        parts_per_drawer: [
          { name: 'Drawer bottom panel (8mm HDF)', role: 'bottom', thickness: bottom.thickness, qty: 1, width: intBoxW, depth: intBoxD },
        ],
        base_thickness: bottom.thickness,
        note: `Integrated box system (${drawerSystem}) — sides/back supplied by the runner set, bottom panel shop-cut`,
      };
    }
  }

  const edgeBanding = {
    specification: EDGE_BANDING,
    rules: {},
  };
  if (material.includes('plywood')) {
    edgeBanding.rules.carcass = 'front edges only';
  } else {
    edgeBanding.rules.carcass = 'all exposed edges';
  }
  edgeBanding.rules.door_front = 'banded in front color';
  edgeBanding.rules.carcass_exposed = 'banded in carcass color';

  const totalHinges = hardware.hinges;

  // A blind corner's door is flanked by a 150mm fascia in the front material, as
  // tall as the door and with its grain running the same way (the fascia drawn
  // in CabinetDoors, KitchenPlanner3D.jsx).
  if (isBlind && doors.length > 0) {
    panels.push({
      name: 'Blind filler',
      qty: 1,
      width: doors[0].height,
      depth: BLIND_FILLER_WIDTH,
      thickness: T,
      faceMaterial: 'front',
      notes: `${BLIND_FILLER_WIDTH}mm fascia on the ${blindSideOf(config).toUpperCase()} of the door (blind side), door height`,
    });
  }

  const summary = {
    width: W,
    height: H,
    depth: D,
    material,
    doorStyle,
    doorCount: doors.length,
    shelves,
    toeKickH,
    legH,
    totalPanels: panels.reduce((s, p) => s + (p.qty || 0), 0),
    totalDoors: doors.length,
    totalHinges,
    hardware,
  };

  // Wall cabinet sides get their top/bottom edges banded (panelEdgeBanding); a
  // glass-door cabinet's carcass edges are banded in carcass color.
  panels.forEach(p => {
    if (isWallCab && p.name === 'Side panel') p.endsBanded = true;
    if (isGlassDoorCabinet(config) && panelFace(p) === 'carcass') p.behindGlass = true;
  });

  const panelsDetailed = panels.map(p => ({
    ...p,
    width: round2(p.width),
    depth: round2(p.depth),
    thickness: p.thickness,
  }));

  return {
    constants: { T, BACK_T: backT, CONFIRMAT, EDGE_BANDING },
    backConstruction,
    backGroove,
    panels: panelsDetailed,
    hardware,
    edgeBanding,
    doors,
    drawerFronts,
    golaProfiles,
    drawerBox,
    summary,
  };
}
