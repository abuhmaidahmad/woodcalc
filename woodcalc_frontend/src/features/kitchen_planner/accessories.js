// Cabinet accessories (lift-ups, corner fittings, pull-outs ...) from the company's
// Accessory catalog. Each cabinet keeps its own snapshot of the catalog entry
// (cab.accessories[i].spec), the same way sinks copy their catalog fields, so a
// saved kitchen keeps pricing and building the same even after the catalog changes.
//
// Pure helpers only: formulaEngine imports this module, so it must not import
// formulaEngine back.

export const ACCESSORY_CABINET_TYPES = ['base', 'wall', 'tall', 'blind_corner'];

// Cabinets whose interior or front is already spoken for: drawers, open/glass
// units, appliance housings, hoods, sinks with no shelf space to fit into.
const NON_ACCESSORY_SUBTYPES = new Set([
  'Drawers', '2Drw+Door', 'Open Shelf', 'Glass Door', 'Shelf',
  'Oven Tower', 'Double Oven', 'Oven + Microwave', 'Hob + Oven', 'Appliance Niche',
  'Hood Cabinet', 'Freestanding Hood', 'Freestanding Oven', 'Freestanding Fridge',
  'Freestanding Dishwasher', 'Fridge', 'Appliance', 'Filler', 'Panel', 'Toe Kick',
  'Side Panel', 'Top Panel',
]);

const SPEC_FIELDS = [
  'name', 'sku', 'brand', 'category', 'subtype', 'compatible_cabinet_types',
  'min_width', 'max_width', 'fixed_widths', 'min_height', 'max_height', 'min_depth', 'min_door_opening',
  'replaces_shelves', 'replaces_hinges', 'front_split', 'hardware_lines', 'mechanism_table', 'price', 'currency',
];

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// Hidden section of a blind corner (blindCorner.js, shared with formulaEngine.js).
import { BLIND_PANEL_WIDTH, blindPanelWidth } from './blindCorner';
export const BLIND_SECTION_MM = BLIND_PANEL_WIDTH;

// Clear door opening of a blind corner (mm), or null for other cabinets.
export function blindDoorOpening(cab) {
  if (cab?.subtype !== 'Blind') return null;
  return Math.max(0, (Number(cab.width) || 0) - blindPanelWidth(cab));
}

export function accessorySpec(acc) {
  const spec = {};
  SPEC_FIELDS.forEach(k => { spec[k] = acc[k] ?? null; });
  spec.compatible_cabinet_types = Array.isArray(acc.compatible_cabinet_types) ? acc.compatible_cabinet_types : [];
  spec.fixed_widths = Array.isArray(acc.fixed_widths) ? acc.fixed_widths : [];
  spec.hardware_lines = Array.isArray(acc.hardware_lines) ? acc.hardware_lines : [];
  spec.mechanism_table = Array.isArray(acc.mechanism_table) ? acc.mechanism_table : [];
  return spec;
}

export function cabinetAccessories(cab) {
  return Array.isArray(cab?.accessories) ? cab.accessories.filter(a => a && a.spec) : [];
}

// What a cabinet counts as when matching compatible_cabinet_types.
export function cabinetAccessoryKind(cab) {
  if (!cab) return null;
  if (cab.subtype === 'Blind' && cab.category !== 'tall') return 'blind_corner';
  if (cab.category === 'vanity') return 'base';
  return cab.category || null;
}

// Drawer cabinets have no shelf space, but a drawer insert (waste bin, cutlery
// tray) goes in a drawer box.
const DRAWER_SUBTYPES = new Set(['Drawers', '2Drw+Door']);

export function isDrawerInsert(spec) {
  return isWasteBinSpec(spec) || isCutleryTraySpec(spec);
}

// Whether the cabinet can take accessories at all (with a spec: that one).
// Callers also check isCarcassCabinet (fillers, panels and appliances are not
// cabinets).
export function acceptsAccessories(cab, spec = null) {
  if (!cab) return false;
  const drawerOk = DRAWER_SUBTYPES.has(cab.subtype) && (!spec || isDrawerInsert(spec));
  if (NON_ACCESSORY_SUBTYPES.has(cab.subtype) && !drawerOk) return false;
  return ACCESSORY_CABINET_TYPES.includes(cabinetAccessoryKind(cab));
}

// Every reason the accessory doesn't fit this cabinet, as i18n keys + params
// (accessories.fit_<key>). Empty reasons = it fits.
export function checkAccessoryFit(cab, spec) {
  const reasons = [];
  if (!cab || !spec) return { ok: false, reasons: [{ key: 'unknown', params: {} }] };
  const W = Number(cab.width), H = Number(cab.height), D = Number(cab.depth);
  const kind = cabinetAccessoryKind(cab);
  const types = spec.compatible_cabinet_types || [];
  if (!acceptsAccessories(cab, spec) || (types.length && !types.includes(kind))) {
    reasons.push({ key: 'cabinetType', params: { types: types.join(', ') } });
  }
  const fixed = (spec.fixed_widths || []).map(Number).filter(Boolean);
  const minW = num(spec.min_width), maxW = num(spec.max_width);
  if (fixed.length) {
    if (!fixed.includes(W)) reasons.push({ key: 'widthFixed', params: { widths: fixed.join(' / ') } });
  } else if (minW != null && maxW != null) {
    if (W < minW || W > maxW) reasons.push({ key: 'widthRange', params: { min: minW, max: maxW } });
  } else if (minW != null && W < minW) {
    reasons.push({ key: 'widthMin', params: { min: minW } });
  } else if (maxW != null && W > maxW) {
    reasons.push({ key: 'widthMax', params: { max: maxW } });
  }
  const minH = num(spec.min_height), maxH = num(spec.max_height);
  if (minH != null && maxH != null) {
    if (H < minH || H > maxH) reasons.push({ key: 'heightRange', params: { min: minH, max: maxH } });
  } else if (minH != null && H < minH) {
    reasons.push({ key: 'heightMin', params: { min: minH } });
  } else if (maxH != null && H > maxH) {
    reasons.push({ key: 'heightMax', params: { max: maxH } });
  }
  const minD = num(spec.min_depth);
  if (minD != null && D < minD) reasons.push({ key: 'depthMin', params: { min: minD } });
  const minOpening = num(spec.min_door_opening);
  const opening = blindDoorOpening(cab);
  if (minOpening != null && opening != null && opening < minOpening) {
    reasons.push({ key: 'doorOpening', params: { min: minOpening, has: opening } });
  }
  return { ok: reasons.length === 0, reasons };
}

// Accessories on the cabinet that no longer fit it (e.g. after a resize).
// They stay on the cabinet until the user removes them.
export function accessoryMisfits(cab) {
  return cabinetAccessories(cab)
    .map(entry => ({ entry, fit: checkAccessoryFit(cab, entry.spec) }))
    .filter(r => !r.fit.ok);
}

export function hasAccessoryMisfit(cab) {
  return accessoryMisfits(cab).length > 0;
}

export function accessoriesReplaceShelves(cab) {
  return cabinetAccessories(cab).some(a => a.spec.replaces_shelves);
}

export function accessoriesReplaceHinges(cab) {
  return cabinetAccessories(cab).some(a => a.spec.replaces_hinges);
}

// Adds a catalog accessory to the cabinet's list. One accessory per category: a
// second lift-up or corner fitting replaces the first rather than stacking.
export function withAccessoryAdded(cab, acc) {
  const spec = accessorySpec(acc);
  const kept = cabinetAccessories(cab).filter(a => a.spec.category !== spec.category);
  const uid = `acc_${acc.id}_${Date.now().toString(36)}`;
  return [...kept, { uid, accessoryId: acc.id, qty: 1, options: {}, spec }];
}

export function withAccessoryRemoved(cab, uid) {
  return cabinetAccessories(cab).filter(a => a.uid !== uid);
}

export function withAccessoryQty(cab, uid, qty) {
  const q = Math.max(1, Math.round(Number(qty) || 1));
  return cabinetAccessories(cab).map(a => (a.uid === uid ? { ...a, qty: q } : a));
}

const qtyOf = (entry) => Math.max(1, Number(entry.qty) || 1);

// ---- Corner fittings (half-moon) ----

// Which side the fitting is handed for: the user's choice, else the blind side.
export function accessoryHand(cab, entry) {
  const chosen = entry?.options?.hand;
  if (chosen === 'left' || chosen === 'right') return chosen;
  return cab?.blindSide === 'right' ? 'right' : 'left';
}

const isHanded = (entry) => entry?.spec?.category === 'corner';

// The corner fitting (half-moon, LeMans ...) on a blind corner, if any.
export function cornerFittingEntry(cab) {
  if (cab?.subtype !== 'Blind') return null;
  return cabinetAccessories(cab).find(a => a.spec.category === 'corner') || null;
}

export const halfMoonEntry = cornerFittingEntry;

// Which 3D model a corner fitting uses.
export function subtypeKey(spec) {
  return String(spec?.subtype || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export function cornerFittingKind(entry) {
  return subtypeKey(entry?.spec) === 'lemans' ? 'lemans' : 'half_moon';
}

// ---- Pull-outs (wire baskets, bottle pull-outs; base cabinets) ----

const PULL_OUT_CATEGORIES = ['pull_out_basket', 'bottle_pull_out'];

export function pullOutEntry(cab) {
  if (!cab || cabinetAccessoryKind(cab) !== 'base') return null;
  return cabinetAccessories(cab).find(a => PULL_OUT_CATEGORIES.includes(a.spec.category)) || null;
}

export function isBottlePullOut(entry) {
  return entry?.spec?.category === 'bottle_pull_out';
}

// Baskets (tiers) in the unit, 1-3, default 2.
export function pullOutTiers(entry) {
  const n = Math.round(Number(entry?.options?.tiers));
  return Number.isFinite(n) && n >= 1 ? Math.min(3, n) : 2;
}

// 'front': the cabinet's front pulls out with the baskets (no hinged door);
// 'door': the baskets sit behind the cabinet's hinged door. Bottle pull-outs
// default to a front, wire baskets to behind the door.
export function pullOutMount(entry) {
  const m = entry?.options?.mount;
  if (m === 'front' || m === 'door') return m;
  return isBottlePullOut(entry) ? 'front' : 'door';
}

// ---- Inserts (waste bin, under-sink mat, cutlery tray; base cabinets) ----
// Matched on category first, then on the subtype key, so other companies'
// entries with their own subtypes still render.

function isWasteBinSpec(spec) {
  return spec?.category === 'waste_bin' || subtypeKey(spec) === 'waste_bin';
}

function isCutleryTraySpec(spec) {
  return spec?.category === 'cutlery_insert' || subtypeKey(spec) === 'cutlery_tray';
}

function isSinkMatSpec(spec) {
  return !isWasteBinSpec(spec) && !isCutleryTraySpec(spec) && subtypeKey(spec) === 'under_sink_mat';
}

const baseEntry = (cab, match) => {
  if (!cab || cabinetAccessoryKind(cab) !== 'base') return null;
  return cabinetAccessories(cab).find(a => match(a.spec)) || null;
};

export const wasteBinEntry = (cab) => baseEntry(cab, isWasteBinSpec);
export const sinkMatEntry = (cab) => baseEntry(cab, isSinkMatSpec);
export const cutleryTrayEntry = (cab) => baseEntry(cab, isCutleryTraySpec);

// Wire baskets are counted per basket: hardware lines and price multiply by
// the number of baskets. Other accessories count per set.
const perUnitFactor = (entry) => (entry?.spec?.category === 'pull_out_basket' ? pullOutTiers(entry) : 1);

// ---- Lift-up systems (wall cabinets) ----

export const LIFT_SUBTYPES = ['stay_lift', 'bi_fold', 'vertical_lift', 'up_and_over'];
// How far the stay lift's front tilts up from closed, and the bi-fold's upper
// front; shared with the 3D preview so the ceiling check matches what's drawn.
export const STAY_LIFT_OPEN_DEG = 100;
// Open bi-fold: the upper front swings up past horizontal and the lower front
// hangs from it, angled back toward the cabinet (like Blum AVENTOS HF).
export const BI_FOLD_OPEN_DEG = 110;
export const BI_FOLD_LOWER_BACK_DEG = 35;
const FRONT_T_MM = 19;

export function liftEntry(cab) {
  if (!cab || cab.category !== 'wall') return null;
  return cabinetAccessories(cab).find(a => a.spec.category === 'lift_up') || null;
}

export function liftSubtype(entry) {
  if (!entry) return null;
  if (LIFT_SUBTYPES.includes(subtypeKey(entry.spec))) return subtypeKey(entry.spec);
  return entry.spec.front_split === 'two_fronts' ? 'bi_fold' : 'stay_lift';
}

export function liftIsBiFold(entry) {
  return !!entry && (entry.spec.front_split === 'two_fronts' || subtypeKey(entry.spec) === 'bi_fold');
}

// Share of the front height the lower bi-fold front takes (0.2-0.8, default half).
export function liftSplit(entry) {
  const pct = Number(entry?.options?.splitPct);
  return Number.isFinite(pct) ? Math.min(80, Math.max(20, pct)) / 100 : 0.5;
}

// Heights (mm) of the two bi-fold fronts cut from one front of frontH, with a
// 3mm gap between them.
export function biFoldHeights(frontH, split) {
  const usable = frontH - 3;
  const upper = Math.round(usable * (1 - split) * 10) / 10;
  const lower = Math.round((usable - upper) * 10) / 10;
  return { upper, lower };
}

export function withAccessoryOptions(cab, uid, patch) {
  return cabinetAccessories(cab).map(a => (a.uid === uid ? { ...a, options: { ...(a.options || {}), ...patch } } : a));
}

// How far above the cabinet top the open front reaches (mm). For a bi-fold the
// highest point is the joint at the upper front's bottom edge.
export function liftOpenClearanceMm(subtype, frontH, split = 0.5) {
  const rise = (len, deg) => len * Math.sin((deg - 90) * Math.PI / 180);
  switch (subtype) {
    case 'stay_lift':
      return Math.round(rise(frontH, STAY_LIFT_OPEN_DEG) + FRONT_T_MM);
    case 'bi_fold':
      return Math.round(rise(biFoldHeights(frontH, split).upper, BI_FOLD_OPEN_DEG) + FRONT_T_MM);
    case 'vertical_lift':
    case 'up_and_over':
      return Math.round(frontH);
    default:
      return 0;
  }
}

// { reachMm, ceilingMm } when the open front would hit the ceiling, else null.
export function liftCeilingClash(cab, ceilingHeight) {
  const entry = liftEntry(cab);
  const ceiling = Number(ceilingHeight) || 0;
  if (!entry || !ceiling) return null;
  const top = (Number(cab.elevation) || 0) + (Number(cab.height) || 0);
  const reach = top + liftOpenClearanceMm(liftSubtype(entry), Number(cab.height) || 0, liftSplit(entry));
  return reach > ceiling ? { reachMm: Math.round(reach), ceilingMm: ceiling } : null;
}

// Typical board densities (kg/m3) when a material has no density of its own.
export const CORE_DENSITY = {
  particleboard: 650, mdf: 750, hdf: 850, plywood: 600, solid_wood: 700,
  compact: 1400, quartz: 2400, natural_stone: 2700, porcelain: 2400, glass: 2500,
};
const DEFAULT_DENSITY = 700;

// Weight (kg) of the lift's front(s): the whole front area at the front
// material's thickness and density.
export function liftFrontWeightKg(cab, materialsMap = {}) {
  const mat = (cab?.frontMaterialCode && materialsMap[cab.frontMaterialCode]) || null;
  const thickness = Number(mat?.board_thickness) || Number(cab?.frontMaterialThickness) || 18;
  const density = Number(mat?.density_kg_m3) || CORE_DENSITY[mat?.core_material] || DEFAULT_DENSITY;
  const area = Math.max(0, (Number(cab?.width) || 0) - 3) * Math.max(0, (Number(cab?.height) || 0) - 3) / 1e6;
  return Math.round(area * thickness / 1000 * density * 10) / 10;
}

const within = (v, lo, hi) => (num(lo) == null || v >= num(lo)) && (num(hi) == null || v <= num(hi));

// The mechanism size for this cabinet from the accessory's table:
// { row } when one matches, { none: true } when the table has rows but none
// covers this height and weight, null when the table is empty.
export function pickLiftMechanism(cab, entry, materialsMap = {}) {
  const table = entry?.spec?.mechanism_table || [];
  if (!table.length) return null;
  const H = Number(cab.height) || 0;
  const kg = liftFrontWeightKg(cab, materialsMap);
  const row = table.find(r => within(H, r.min_height, r.max_height) && within(kg, r.min_weight, r.max_weight));
  return row ? { row, weightKg: kg } : { none: true, weightKg: kg };
}

// An entry's hardware lines for one cabinet. A picked mechanism size replaces
// the first line (the generic mechanism line).
export function entryHardwareLines(cab, entry, materialsMap = {}) {
  const factor = perUnitFactor(entry);
  const lines = (entry.spec.hardware_lines || []).filter(l => String(l?.name || '').trim())
    .map(l => (factor === 1 ? l : { ...l, qty: (Number(l.qty) || 1) * factor }));
  const pick = entry.spec.category === 'lift_up' ? pickLiftMechanism(cab, entry, materialsMap) : null;
  if (!pick?.row) return lines;
  const mech = { name: [pick.row.name, pick.row.sku].filter(Boolean).join(' · ') || 'Lift mechanism', qty: 1 };
  return [mech, ...lines.slice(1)];
}

// Room-wide BOM: accessory sets by SKU, plus the hardware lines they bring.
export function accessoryBomSummary(cabinets, { materialsMap = {} } = {}) {
  const sets = {};
  const hardware = {};
  (cabinets || []).forEach(cab => cabinetAccessories(cab).forEach(entry => {
    const q = qtyOf(entry);
    const hand = isHanded(entry) ? accessoryHand(cab, entry) : null;
    const key = `${entry.spec.sku || entry.spec.name}|${hand || ''}`;
    if (!sets[key]) {
      sets[key] = {
        sku: entry.spec.sku || '', brand: entry.spec.brand || '', qty: 0, hand,
        name: hand ? `${entry.spec.name} (${hand === 'left' ? 'left' : 'right'} hand)` : entry.spec.name,
      };
    }
    sets[key].qty += q;
    entryHardwareLines(cab, entry, materialsMap).forEach(line => {
      const name = String(line.name).trim();
      hardware[name] = (hardware[name] || 0) + (Number(line.qty) || 1) * q;
    });
  }));
  return {
    sets: Object.values(sets),
    hardware: Object.entries(hardware).map(([name, qty]) => ({ name, qty })),
  };
}

// Proposal pricing for one cabinet's accessories: price per set, or the picked
// mechanism size's own price when the table gives one.
export function accessoryCost(cab, { materialsMap = {} } = {}) {
  const rows = [];
  const unpriced = [];
  let total = 0;
  cabinetAccessories(cab).forEach(entry => {
    const q = qtyOf(entry);
    const pick = entry.spec.category === 'lift_up' ? pickLiftMechanism(cab, entry, materialsMap) : null;
    const unit = num(pick?.row?.price) ?? num(entry.spec.price);
    if (unit == null) unpriced.push(entry.spec.name);
    const units = q * perUnitFactor(entry);
    const cost = Math.round((unit || 0) * units * 1000) / 1000;
    total += cost;
    const name = pick?.row?.name ? `${entry.spec.name} · ${pick.row.name}` : entry.spec.name;
    rows.push({ name, qty: units, unit: unit ?? 0, cost, unpriced: unit == null });
  });
  return { rows, total: Math.round(total * 100) / 100, unpriced };
}
