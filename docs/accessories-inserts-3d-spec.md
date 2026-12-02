# Accessory inserts in 3D: waste bin, under-sink mat, cutlery tray

## Why
Demadera added three accessories to their catalog (Waste bin `ACC-BIN-WASTE`, Under-sink mat `ACC-MAT-SINK`, Cutlery tray `ACC-CUT-TRAY`). They price and show in the BOM, but nothing appears in the 3D view when the cabinet's fronts are opened. Customers need to see them, like the wire baskets and lift-ups.

## Catalog data (production, already saved)
| Name | category | subtype | cabinet types |
|---|---|---|---|
| Waste bin | `waste_bin` | `waste_bin` | base |
| Under-sink mat | `other` | `under_sink_mat` | base |
| Cutlery tray | `cutlery_insert` | `cutlery_tray` | base |

Match on `category` first and fall back to `subtypeKey(spec)`, so other companies' entries with different subtypes still render (any `waste_bin` category = bin, any `cutlery_insert` category = tray, `other` + subtype `under_sink_mat` = mat).

## Helpers (`features/kitchen_planner/accessories.js`)
Add next to the pull-out helpers:
- `wasteBinEntry(cab)`, `sinkMatEntry(cab)`, `cutleryTrayEntry(cab)`: return the first matching entry from `cabinetAccessories(cab)` for base cabinets (`cabinetAccessoryKind(cab) === 'base'`), else `null`.

## 3D (`features/kitchen_planner/KitchenPlanner3D.jsx`)
All three render only when the cabinet's interior is shown (same `showInterior` / open-fronts mode the door-mount `PullOutAssembly` uses), never on a closed cabinet.

1. Under-sink mat: a thin tray on the cabinet's bottom panel: inner width (W - 2x18mm - 4mm), depth D - 40mm, 6mm thick, ribbed top (thin ribs every ~25mm along the depth, 3mm high) with a 15mm raised lip on all four edges. Colour `#3a3d42`, roughness 0.8. Sits at y = 18mm. Draw it in the carcass interior like the door-mount pull-out.

2. Waste bin:
   - Door cabinet (incl. sink cabinets): door-mounted bin that swings with the door, drawn via the door's `renderInside` (same mechanism the pull-out front uses): ~min(W-80mm, 300mm) wide x 400mm tall x 280mm deep, grey plastic `#9aa0a6`, black lid ring, hung behind the door 30mm from the bottom. Two doors: hang it on the left door.
   - Drawer cabinet (`isDrawers`): inside the bottom drawer's box (last `drawerIndex`), 2 bins side by side when the box is wider than 500mm, height = drawer box height - 10mm. Slides out with the drawer.

3. Cutlery tray: inside the top drawer's box (`drawerIndex === 0`) in `DoorPanel`'s `renderDrawerBox`: 50mm-high grey insert (`#c8c8c8`) filling the box floor, one divider across the back third, 4-6 lengthwise dividers in the front two thirds (count = clamp(round(boxW / 0.09), 4, 6)). Slides out with the drawer. No drawers on the cabinet: draw it at the first shelf height just inside the door.

Pass what each `DoorPanel` needs (e.g. `cutlery`, `wasteBin`) down from `CabinetDoors` the same way `pullOut` is passed today. Merge geometries (`mergeGeometries`) and dispose on unmount like `PullOutAssembly`. No `castShadow` on anything inside drawers.

## Out of scope
BOM and pricing (already work). No new catalog fields or migrations.

## Done when
With fronts opened:
- a sink cabinet with "Under-sink mat" shows the ribbed mat on its floor;
- a door cabinet with "Waste bin" shows the bin swinging with the door; a drawer cabinet shows it in the bottom drawer;
- a drawer cabinet with "Cutlery tray" shows the divided insert in the top drawer, sliding out with it;
- closed cabinets look exactly as before; pull-outs, lift-ups and corner fittings unchanged.
