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
  'min_width', 'max_width', 'fixed_widths', 'min_height', 'max_height', 'min_depth',
  'replaces_shelves', 'replaces_hinges', 'front_split', 'hardware_lines', 'price', 'currency',
];

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export function accessorySpec(acc) {
  const spec = {};
  SPEC_FIELDS.forEach(k => { spec[k] = acc[k] ?? null; });
  spec.compatible_cabinet_types = Array.isArray(acc.compatible_cabinet_types) ? acc.compatible_cabinet_types : [];
  spec.fixed_widths = Array.isArray(acc.fixed_widths) ? acc.fixed_widths : [];
  spec.hardware_lines = Array.isArray(acc.hardware_lines) ? acc.hardware_lines : [];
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

// Whether the cabinet can take accessories at all. Callers also check
// isCarcassCabinet (fillers, panels and appliances are not cabinets).
export function acceptsAccessories(cab) {
  if (!cab || NON_ACCESSORY_SUBTYPES.has(cab.subtype)) return false;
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
  if (!acceptsAccessories(cab) || (types.length && !types.includes(kind))) {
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

// Room-wide BOM: accessory sets by SKU, plus the hardware lines they bring.
export function accessoryBomSummary(cabinets) {
  const sets = {};
  const hardware = {};
  (cabinets || []).forEach(cab => cabinetAccessories(cab).forEach(entry => {
    const q = qtyOf(entry);
    const key = entry.spec.sku || entry.spec.name;
    if (!sets[key]) sets[key] = { sku: entry.spec.sku || '', name: entry.spec.name, brand: entry.spec.brand || '', qty: 0 };
    sets[key].qty += q;
    (entry.spec.hardware_lines || []).forEach(line => {
      const name = String(line.name || '').trim();
      if (!name) return;
      hardware[name] = (hardware[name] || 0) + (Number(line.qty) || 1) * q;
    });
  }));
  return {
    sets: Object.values(sets),
    hardware: Object.entries(hardware).map(([name, qty]) => ({ name, qty })),
  };
}

// Proposal pricing for one cabinet's accessories (price is per set).
export function accessoryCost(cab) {
  const rows = [];
  const unpriced = [];
  let total = 0;
  cabinetAccessories(cab).forEach(entry => {
    const q = qtyOf(entry);
    const unit = num(entry.spec.price);
    if (unit == null) unpriced.push(entry.spec.name);
    const cost = Math.round((unit || 0) * q * 1000) / 1000;
    total += cost;
    rows.push({ name: entry.spec.name, qty: q, unit: unit ?? 0, cost, unpriced: unit == null });
  });
  return { rows, total: Math.round(total * 100) / 100, unpriced };
}
