// The cabinet catalog templates (CabinetCatalog's sidebar and Quick Order).
import { standardForBaseHeight, wallElevationFor } from './heights'

// buildLibrary(standard) takes the room's height standard (heights.js): base
// items at its base height, tall items at its tall height, one set of wall
// items per wall height, each hung per its wall_mount rule (tops on one line,
// or all from the same bottom). A plain base height (rooms set up before
// height standards) means the matching built-in H720/H800 preset.
export function buildLibrary(standardOrBaseHeight) {
  const std = standardOrBaseHeight && typeof standardOrBaseHeight === 'object'
    ? standardOrBaseHeight
    : standardForBaseHeight(standardOrBaseHeight)
  const baseHeight = std.base_height_mm
  const tallHeight = std.tall_height_mm
  const wallHeights = std.wall_heights_mm
  const defaultWallHeight = std.default_wall_height_mm
  const hang = h => wallElevationFor(std, h)
  // Where wall units start: the one fixed bottom, or the default wall height's
  // bottom on a top line.
  const wallElevation = hang(defaultWallHeight)
  const topLine = std.wall_mount === 'top_line'
  const baseWidths  = [200, 300, 400, 500, 600, 700, 800, 900, 1000, 1200]
  const wallWidths  = [200, 300, 400, 500, 600, 700, 800, 900]
  const tallWidths  = [300, 400, 500, 600, 700, 800, 900, 1000]
  const vanityWidths = [450, 600, 750, 900]
  const islandWidths = [600, 700, 800, 900, 1000, 1200]

  const base = [
    ...baseWidths.map(w => ({ id: `base_std_${w}`, label: `Base ${w}`, subtype: 'Standard', width: w, height: baseHeight, depth: 560, icon: 'base_standard', category: 'base' })),
    // Same "Glass Door" subtype as the wall glass cabinets below, just at base
    // depth/height -- the 3D renderer (KitchenPlanner3D's Cabinet/HollowGlassCarcass)
    // keys its legs/countertop/Gola-channel behavior off `category`/`doorStyle`,
    // not off the subtype, so a base-category glass cabinet automatically picks up
    // legs, the countertop above it, and (if the project's door style is Gola) the
    // same milled notch + channel a solid Gola base door would get.
    ...baseWidths.map(w => ({ id: `base_glass_${w}`, label: `Glass ${w}`, subtype: 'Glass Door', width: w, height: baseHeight, depth: 560, icon: 'wall_glass', category: 'base' })),
    // "Open box" base cabinet — same hollow, doorless 'Open Shelf' subtype as the
    // wall version below, at base depth/height. It still gets the countertop
    // running across its top like any other base unit (see the Open-Shelf
    // special case added next to the Filler one in KitchenPlanner3D's Cabinet).
    ...baseWidths.map(w => ({ id: `base_open_${w}`, label: `Open ${w}`, subtype: 'Open Shelf', width: w, height: baseHeight, depth: 560, icon: 'wall_open', category: 'base' })),
    ...baseWidths.filter(w => w >= 400).map(w => ({ id: `base_sink_${w}`, label: `Sink ${w}`, subtype: 'Sink', width: w, height: baseHeight, depth: 560, icon: 'base_sink', category: 'base' })),
    { id: 'base_hob_oven_900', label: 'Hob + Oven 900', subtype: 'Hob + Oven', filterGroup: 'Hob', width: 900, height: baseHeight, depth: 560, icon: 'base_hob_oven', category: 'base' },
    ...[600, 800, 900].map(w => ({ id: `base_hob_drw_${w}`, label: `Hob Drawers ${w}`, subtype: 'Drawers', hob: true, filterGroup: 'Hob', width: w, height: baseHeight, depth: 560, icon: 'base_hob_drawers', category: 'base' })),
    ...[600, 800, 900].map(w => ({ id: `base_hob_door_${w}`, label: `Hob Doors ${w}`, subtype: 'Standard', hob: true, filterGroup: 'Hob', width: w, height: baseHeight, depth: 560, icon: 'base_hob_doors', category: 'base' })),
    ...[300, 400, 450, 500, 600].map(w => ({ id: `base_drw_${w}`, label: `Drawers ${w}`, subtype: 'Drawers', width: w, height: baseHeight, depth: 560, icon: 'base_drawers', category: 'base' })),
    ...[400, 500, 600, 700, 800].map(w => ({ id: `base_dd_${w}`, label: `2Drw+Door ${w}`, subtype: '2Drw+Door', width: w, height: baseHeight, depth: 560, icon: 'base_drawer_door', category: 'base' })),
    ...islandWidths.map(w => ({ id: `base_isl_${w}`, label: `Island ${w}`, subtype: 'Island', width: w, height: baseHeight, depth: 600, icon: 'base_island', category: 'base' })),
    // Blind corner cabinets are floor-standing (base-height) units, so they're also listed
    // here for discoverability under the Base tab. These duplicate the entries in `corner`
    // below (same label/subtype/dimensions/icon) — only the `id` differs, to keep React keys
    // unique across the catalog. `category` stays 'corner' intentionally: it's read elsewhere
    // (formulaEngine.js, KitchenPlanner3D.jsx) to drive pricing/cut-list/3D behavior, and must
    // behave identically to picking the same cabinet from the Corner tab.
    { id: 'base_blind_1000', label: 'Blind 1000', subtype: 'Blind', width: 1000, height: baseHeight, depth: 560, icon: 'corner_blind', category: 'corner' },
    { id: 'base_blind_1100', label: 'Blind 1100', subtype: 'Blind', width: 1100, height: baseHeight, depth: 560, icon: 'corner_blind', category: 'corner' },
    { id: 'base_blind_1200', label: 'Blind 1200', subtype: 'Blind', width: 1200, height: baseHeight, depth: 560, icon: 'corner_blind', category: 'corner' },
  ]

  const wall = wallWidths.flatMap(w => wallHeights.flatMap(h => [
    { id: `wall_std_${w}_${h}`,  label: `Wall ${w}`,      subtype: 'Standard',   width: w, height: h, depth: 300, icon: 'wall_standard',  category: 'wall', wallHeight: h, elevation: hang(h), isDefaultHeight: h === defaultWallHeight },
    { id: `wall_open_${w}_${h}`, label: `Open ${w}`,      subtype: 'Open Shelf', width: w, height: h, depth: 300, icon: 'wall_open',       category: 'wall', wallHeight: h, elevation: hang(h), isDefaultHeight: h === defaultWallHeight },
    { id: `wall_glass_${w}_${h}`,label: `Glass ${w}`,     subtype: 'Glass Door', width: w, height: h, depth: 300, icon: 'wall_glass',      category: 'wall', wallHeight: h, elevation: hang(h), isDefaultHeight: h === defaultWallHeight },
    ...((w === 600 || w === 900) && h >= 500 ? [
      { id: `wall_hood_${w}_${h}`, label: `Hood Cabinet ${w}`, subtype: 'Hood Cabinet', width: w, height: h, depth: 300, icon: 'wall_hood', category: 'wall', wallHeight: h, elevation: hang(h), isDefaultHeight: h === defaultWallHeight },
    ] : []),
  ]))

  const tall = [
    ...tallWidths.map(w => ({ id: `tall_pantry_${w}`,      label: `Pantry ${w}`,       subtype: 'Pantry',       width: w, height: tallHeight, depth: 560, icon: 'tall_pantry',      category: 'tall' })),
    // Same 'Glass Door'/'Open Shelf' subtypes as the wall and base entries above,
    // at tall depth/height. Legs (isTall) and the hollow glass-shelf carcass
    // already key off category, not subtype, so these just work; a tall Gola
    // glass door falls back to a plain glass panel with no top profile piece
    // (see the isTall guard added to GlassDoor), same gap plain tall Gola doors
    // already have outside the lower/upper split case.
    ...tallWidths.map(w => ({ id: `tall_glass_${w}`, label: `Glass ${w}`, subtype: 'Glass Door', width: w, height: tallHeight, depth: 560, icon: 'wall_glass', category: 'tall' })),
    ...tallWidths.map(w => ({ id: `tall_open_${w}`,  label: `Open ${w}`,  subtype: 'Open Shelf', width: w, height: tallHeight, depth: 560, icon: 'wall_open',  category: 'tall' })),
    ...tallWidths.filter(w => w >= 600).map(w => ({ id: `tall_oven_${w}`, label: `Oven Tower ${w}`, subtype: 'Oven Tower', width: w, height: tallHeight, depth: 560, icon: 'tall_oven', category: 'tall' })),
    ...tallWidths.filter(w => w >= 600).map(w => ({ id: `tall_doven_${w}`,label: `Dbl Oven ${w}`,   subtype: 'Double Oven',width: w, height: tallHeight, depth: 560, icon: 'tall_double_oven', category: 'tall' })),
    ...tallWidths.filter(w => w >= 600).map(w => ({ id: `tall_ovenmicro_${w}`, label: `Oven + Micro ${w}`, subtype: 'Oven + Microwave', width: w, height: tallHeight, depth: 560, icon: 'tall_oven_micro', category: 'tall' })),
    // Door below + door above an open niche for a free-standing appliance (water
    // dispenser etc.); both door heights are typed in the properties panel.
    ...tallWidths.map(w => ({ id: `tall_niche_${w}`, label: `Appliance Niche ${w}`, subtype: 'Appliance Niche', width: w, height: tallHeight, depth: 560, icon: 'tall_niche', category: 'tall' })),
    ...[600, 700, 800, 900].map(w => ({ id: `tall_fridge_${w}`, label: `Fridge ${w}`,  subtype: 'Fridge',       width: w, height: tallHeight, depth: 600, icon: 'tall_fridge',      category: 'tall' })),
    ...tallWidths.map(w => ({ id: `tall_broom_${w}`,        label: `Broom ${w}`,        subtype: 'Broom/Linen',  width: w, height: tallHeight, depth: 560, icon: 'tall_broom',       category: 'tall' })),
    ...[1100, 1200].map(w => ({ id: `tall_blind_${w}`,       label: `Blind Tall ${w}`,   subtype: 'Blind',        width: w, height: tallHeight, depth: 560, icon: 'corner_blind',     category: 'tall' })),
  ]

  const vanity = [
    ...vanityWidths.map(w => ({ id: `van_sink_${w}`,  label: `Vanity ${w}`,       subtype: 'Single Sink',  width: w, height: baseHeight, depth: 550, icon: 'vanity_sink',    category: 'vanity' })),
    ...[750, 900].map(w =>    ({ id: `van_dsink_${w}`, label: `Double Sink ${w}`,  subtype: 'Double Sink',  width: w, height: baseHeight, depth: 550, icon: 'vanity_sink',    category: 'vanity' })),
    ...vanityWidths.map(w => ({ id: `van_drw_${w}`,   label: `Vanity Drw ${w}`,   subtype: 'Drawers',      width: w, height: baseHeight, depth: 550, icon: 'vanity_drawers', category: 'vanity' })),
  ]

  const diagonalHeight = topLine ? defaultWallHeight : (wallHeights[1] ?? defaultWallHeight)
  const corner = [
    { id: 'corner_blind_1000', label: 'Blind 1000',    subtype: 'Blind',   width: 1000, height: baseHeight, depth: 560,  icon: 'corner_blind',    category: 'corner' },
    { id: 'corner_blind_1100', label: 'Blind 1100',    subtype: 'Blind',   width: 1100, height: baseHeight, depth: 560,  icon: 'corner_blind',    category: 'corner' },
    { id: 'corner_blind_1200', label: 'Blind 1200',    subtype: 'Blind',   width: 1200, height: baseHeight, depth: 560,  icon: 'corner_blind',    category: 'corner' },
    { id: 'corner_l_900',      label: 'L-Shape 900',   subtype: 'L-Shape', width: 900,  height: baseHeight, depth: 900,  icon: 'corner_l',        category: 'corner' },
    { id: 'corner_l_1000',     label: 'L-Shape 1000',  subtype: 'L-Shape', width: 1000, height: baseHeight, depth: 1000, icon: 'corner_l',        category: 'corner' },
    // Hung like the other wall units. Built-in presets keep their 2nd wall height
    // (360 / 400); top-line presets use the default so it lines up with them.
    { id: 'corner_diag',       label: 'Diagonal Wall', subtype: 'Diagonal',width: 900,  height: diagonalHeight, depth: 300, icon: 'corner_diagonal', category: 'corner', elevation: hang(diagonalHeight) },
  ]

  const specialty = [
    { id: 'spec_tv',      label: 'TV Unit',      subtype: 'Custom', width: 1800, height: 600,        depth: 400, icon: 'specialty_tv',     category: 'specialty', isCustom: true },
    { id: 'spec_laundry', label: 'Laundry',      subtype: 'Custom', width: 600,  height: baseHeight, depth: 560, icon: 'specialty_custom', category: 'specialty', isCustom: true },
    { id: 'spec_linen',   label: 'Linen Tower',  subtype: 'Custom', width: 450,  height: tallHeight,       depth: 400, icon: 'tall_pantry',      category: 'specialty', isCustom: true },
    { id: 'spec_bar',     label: 'Bar Unit',     subtype: 'Custom', width: 900,  height: baseHeight, depth: 560, icon: 'base_standard',    category: 'specialty', isCustom: true },
    { id: 'spec_coffee',  label: 'Coffee Station',subtype: 'Custom', width: 600,  height: tallHeight,       depth: 400, icon: 'tall_oven',        category: 'specialty', isCustom: true },
  ]

  const accessories = [
    { id: 'acc_sidepanel_base', label: 'Side Panel Base', subtype: 'Side Panel', width: 18, height: baseHeight, depth: 581, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_sidepanel_wall', label: 'Side Panel Wall', subtype: 'Side Panel', width: 18, height: wallHeights[0], depth: 321, icon: 'accessory_filler', category: 'accessories', wallHeight: wallHeights[0], elevation: hang(wallHeights[0]) },
    { id: 'acc_sidepanel_tall', label: 'Side Panel Tall', subtype: 'Side Panel', width: 18, height: tallHeight, depth: 581, icon: 'accessory_filler', category: 'accessories' },
    // Top Panel is the Side Panel laid flat: an 18mm cover board capping a wall run,
    // a hood or a tall unit. Height is its thickness and Width its length; it's lifted
    // to the top of the run it covers (wall cabinets at the default wall height's top,
    // tall units at tall + skirting) and stays editable like any other elevation.
    { id: 'acc_toppanel_wall', label: 'Top Panel Wall', subtype: 'Top Panel', width: 600, height: 18, depth: 321, icon: 'accessory_shelf', category: 'accessories', elevation: hang(defaultWallHeight) + defaultWallHeight },
    { id: 'acc_toppanel_hood', label: 'Top Panel Hood', subtype: 'Top Panel', width: 900, height: 18, depth: 320, icon: 'accessory_shelf', category: 'accessories', elevation: hang(850) + 850 },
    { id: 'acc_toppanel_tall', label: 'Top Panel Tall', subtype: 'Top Panel', width: 600, height: 18, depth: 581, icon: 'accessory_shelf', category: 'accessories', elevation: tallHeight + std.skirting_height_mm },
    { id: 'acc_filler_50',   label: 'Filler 50mm',   subtype: 'Filler',    width: 50,   height: baseHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_filler_100',  label: 'Filler 100mm',  subtype: 'Filler',    width: 100,  height: baseHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_filler_150',  label: 'Filler 150mm',  subtype: 'Filler',    width: 150,  height: baseHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    // Wall/tall fillers follow Side Panel Wall/Tall's own pattern: wall height defaults
    // to the shortest wall-cabinet option (editable afterwards like any other height),
    // hung at the same elevation wall cabinets start; depth matches the host run's own
    // cabinet depth, same as the base filler matching the base cabinet's 560mm depth.
    { id: 'acc_filler_wall_50',  label: 'Filler Wall 50mm',  subtype: 'Filler', width: 50,  height: wallHeights[0], depth: 300, icon: 'accessory_filler', category: 'accessories', wallHeight: wallHeights[0], elevation: hang(wallHeights[0]) },
    { id: 'acc_filler_wall_100', label: 'Filler Wall 100mm', subtype: 'Filler', width: 100, height: wallHeights[0], depth: 300, icon: 'accessory_filler', category: 'accessories', wallHeight: wallHeights[0], elevation: hang(wallHeights[0]) },
    { id: 'acc_filler_wall_150', label: 'Filler Wall 150mm', subtype: 'Filler', width: 150, height: wallHeights[0], depth: 300, icon: 'accessory_filler', category: 'accessories', wallHeight: wallHeights[0], elevation: hang(wallHeights[0]) },
    { id: 'acc_filler_tall_50',  label: 'Filler Tall 50mm',  subtype: 'Filler', width: 50,  height: tallHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_filler_tall_100', label: 'Filler Tall 100mm', subtype: 'Filler', width: 100, height: tallHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_filler_tall_150', label: 'Filler Tall 150mm', subtype: 'Filler', width: 150, height: tallHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_sidepanel',   label: 'Side Panel',    subtype: 'Panel',     width: 18,   height: baseHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_shelf_400',   label: 'Shelf 400',     subtype: 'Shelf',     width: 400,  height: 30,         depth: 250, icon: 'accessory_shelf',  category: 'accessories' },
    { id: 'acc_shelf_600',   label: 'Shelf 600',     subtype: 'Shelf',     width: 600,  height: 30,         depth: 250, icon: 'accessory_shelf',  category: 'accessories' },
    { id: 'acc_shelf_900',   label: 'Shelf 900',     subtype: 'Shelf',     width: 900,  height: 30,         depth: 250, icon: 'accessory_shelf',  category: 'accessories' },
    { id: 'acc_shelf_1200',  label: 'Shelf 1200',    subtype: 'Shelf',     width: 1200, height: 30,         depth: 250, icon: 'accessory_shelf',  category: 'accessories' },
    { id: 'acc_toekick_600', label: 'Toe Kick 600',  subtype: 'Toe Kick',  width: 600,  height: 100,        depth: 60,  icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_toekick_900', label: 'Toe Kick 900',  subtype: 'Toe Kick',  width: 900,  height: 100,        depth: 60,  icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_toekick_1200',label: 'Toe Kick 1200', subtype: 'Toe Kick',  width: 1200, height: 100,        depth: 60,  icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_free_oven',       label: 'Freestanding Oven',       subtype: 'Freestanding Oven',       width: 600, height: 850,  depth: 600, icon: 'accessory_gap_oven',   category: 'accessories' },
    { id: 'acc_free_fridge_700', label: 'Freestanding Fridge 700', subtype: 'Freestanding Fridge',     width: 700, height: 1800, depth: 700, icon: 'accessory_gap_fridge', category: 'accessories' },
    { id: 'acc_free_fridge_900', label: 'Freestanding Fridge 900', subtype: 'Freestanding Fridge',     width: 900, height: 1800, depth: 750, icon: 'accessory_gap_fridge', category: 'accessories' },
    // Unlike the oven/fridge above, a freestanding dishwasher sits under the countertop
    // like a base cabinet, so its height tracks the project's baseHeight (matching the
    // base run's carcass height) rather than a fixed appliance height — see isBase in
    // KitchenPlanner3D, which now includes this subtype so it gets legs + a countertop.
    { id: 'acc_free_dish',       label: 'Freestanding Dishwasher', subtype: 'Freestanding Dishwasher', width: 600, height: baseHeight, depth: 560, icon: 'accessory_gap_dish',   category: 'accessories' },
    // A hood has no host wall cabinet underneath it (unlike other wall units), so it's a
    // standalone accessory even for the wall-mounted look -- `cab.hoodMount` ('wall' | 'island',
    // set in the properties panel) picks which 3D component renders it. Hung like an 850 wall
    // unit: from the wall units' bottom, or with its top on the top line.
    { id: 'acc_free_hood', label: 'Freestanding Hood', subtype: 'Freestanding Hood', width: 900, height: 850, depth: 450, icon: 'accessory_gap_hood', category: 'accessories', elevation: hang(850) },
  ]

  // heights is an object, not an array: callers walk the arrays above as cabinet lists.
  return { base, wall, tall, vanity, corner, specialty, accessories, wallElevation, heights: { wall: wallHeights, defaultWall: defaultWallHeight } }
}
