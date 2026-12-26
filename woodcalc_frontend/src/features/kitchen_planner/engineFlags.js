import { setCompanyBackPanel, setCompanyGlass, setCompanyGlassDoor, setCompanyDrawerMaterials } from './formulaEngine';

// The company construction settings (CompanySettings.flags) the formula engine
// reads: back panel, glass shelves and doors, drawer box board and bottom. The
// browser applies them when the company's settings load; the server-side Quick
// Order engine applies the same flags before pricing, so both size parts alike.
export function applyEngineFlags(flags = {}) {
  setCompanyBackPanel({ thickness: flags.back_panel_thickness_mm, materialCode: flags.back_panel_material_sku, construction: flags.back_construction });
  setCompanyGlass({ thickness: flags.glass_shelf_thickness_mm, materialCode: flags.glass_shelf_material_sku });
  setCompanyGlassDoor({ materialCode: flags.glass_door_material_sku });
  setCompanyDrawerMaterials({
    boxMaterialCode: flags.drawer_box_material_sku, boxThickness: flags.drawer_box_thickness_mm,
    bottomMaterialCode: flags.drawer_bottom_material_sku, bottomThickness: flags.drawer_bottom_thickness_mm,
  });
}
