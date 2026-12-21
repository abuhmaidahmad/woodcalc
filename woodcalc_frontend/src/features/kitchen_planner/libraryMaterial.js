import { forceHttps } from './textureMap'

// A company catalog Material (API row) as the material pickers hand it to a
// cabinet: code, colour, finish, texture, thickness. Shared by MaterialLibrary
// and Quick Order so both fill a cabinet's material fields the same way.
export function libraryMaterial(t) {
  return {
    code: t.sku || `custom-${t.id}`,
    name: t.name,
    hex: t.fallback_hex || '#C8902A',
    finish: t.finish || 'matt',
    category: t.material_type === 'worktop' ? 'worktop' : 'solid',
    textureUrl: forceHttps(t.texture_image),
    supplierName: t.supplier_name || '',
    boardWidth: t.board_width || null,
    thickness: t.board_thickness || 18,
    coreMaterial: t.core_material || 'particleboard',
  }
}

// A front material's thickness the way the planner's pickers set it.
export function frontThickness(mat) {
  return mat.thickness || (mat.finish === 'wood' ? 22 : 18)
}
