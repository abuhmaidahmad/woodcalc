import { cabinetHeightStamp, roomHeightStandard } from './heights'

// The cabinet a catalog template becomes when it's added to a design: the
// project's defaults (door style, carcass/front materials, drawer system,
// skirting, height standard) filled in where the template has none. Shared by
// the 3D planner's Add Cabinet and Quick Order's virtual cabinets, so the same
// template and defaults give the same cabinet -- and so the same BOM and price.
// `place` is the planner's id and drop point; a Quick Order line passes its own
// id and no position (the BOM doesn't depend on placement).
export function newPlannerCabinet(t, projectDefaults, baseHeight, place = {}) {
  const cab = {
    ...t,
    id: place.id ?? Date.now(),
    x: place.x ?? 0, y: place.y ?? 0,
    material: 'Particleboard',
    doorStyle:         t.doorStyle         || projectDefaults?.doorStyle         || 'Handle',
    carcassColor:      t.carcassColor      || projectDefaults?.carcassColor      || '#F5F0E8',
    carcassMaterial:      t.carcassMaterial      || projectDefaults?.carcassMaterial      || 'matt',
    carcassMaterialCode:  t.carcassMaterialCode  || projectDefaults?.carcassMaterialCode  || null,
    carcassMaterialName:  t.carcassMaterialName  || projectDefaults?.carcassMaterialName  || null,
    carcassTextureUrl:    t.carcassTextureUrl    || projectDefaults?.carcassTextureUrl    || null,
    frontColor:        t.frontColor        || projectDefaults?.frontColor        || '#FFFFFF',
    frontMaterial:     t.frontMaterial     || projectDefaults?.frontFinish       || 'matt',
    frontMaterialCode: t.frontMaterialCode || projectDefaults?.frontMaterialCode || null,
    frontMaterialName: t.frontMaterialName || projectDefaults?.frontMaterialName || null,
    frontTextureUrl:   t.frontTextureUrl   || projectDefaults?.frontTextureUrl   || null,
    frontMaterialThickness: t.frontMaterialThickness || projectDefaults?.frontMaterialThickness || 18,
    drawerSystem: t.drawerSystem || projectDefaults?.drawerSystem || 'Local Bearing',
    drawerBoxConstruction: t.drawerBoxConstruction || projectDefaults?.drawerBoxConstruction || 'wood_box',
    zonePreset: null,
    skirtingSides: ['front'],
    skirtingMaterial: projectDefaults?.skirtingMaterial || 'match_countertop',
    // The room's height standard (skirting, tall, preset id); older rooms set up
    // before presets only stamp baseHeight, as before.
    ...(projectDefaults?.heightStandardId ? cabinetHeightStamp(roomHeightStandard(projectDefaults, baseHeight)) : {}),
    baseHeight: baseHeight || 800,
  }
  if (t.subtype === 'Side Panel') {
    const th = cab.frontMaterialThickness || 18
    cab.panelThickness = th
    cab.width = th
    cab.depth = (t.category === 'wall' ? 300 : 560) + th + 3
  }
  if (t.subtype === 'Top Panel') {
    const th = cab.frontMaterialThickness || 18
    cab.panelThickness = th
    cab.height = th
  }
  return cab
}
