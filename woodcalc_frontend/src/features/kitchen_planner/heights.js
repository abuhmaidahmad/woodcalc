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
