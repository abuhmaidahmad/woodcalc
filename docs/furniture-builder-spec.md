# Furniture Builder (Custom Design) Spec

## Goal

Add a free-form Custom Design mode to WoodCalc so a designer can build any panel-based piece (bunk beds, desks, fluted doors, wall decor, kids' rooms, custom wardrobes) without using a catalog cabinet. Every part must flow into 3D, BOM, costing, cutting optimizer and CNC/DXF export, the same as cabinet parts do today.

Reference piece: a bunk bed with sloped stair stringers, tread shelves, drawers under both beds, curved headboards with handhold slots, and a side storage tower.

## Principles

1. The part is the unit. A custom design is a list of parts. Cabinets, wardrobes and custom pieces all produce the same part records downstream.
2. Geometry is data. Outlines, grooves and engravings are stored as JSON on the part, never hardcoded in a component.
3. One source of truth per part. 3D mesh, 2D view, BOM row, cutting-list row and DXF all read from the same part record (same approach as `computeGolaDrawerLayout`).
4. Tenant-scoped. All new models carry the `tenant` FK and use `TenantScopedMixin` like the rest of the backend.
5. Construction standards stay editable per company: thicknesses, banding rules, groove dimensions, clearances. Nothing hardcoded.
6. Finished sizes in cut lists (banding thickness removed), consistent with existing cut-list conventions.

## Data model

### CustomDesign
- id, tenant, room (FK), name
- parts (JSON list or related `DesignPart` rows)
- parameters (JSON, for templates)
- template_key (nullable)
- created_at, updated_at

### DesignPart
- id, design, label, group_id (nullable, for grouping and arrays)
- material (FK to unified `Material`), thickness (from material by default)
- size: width, height (the panel's 2D bounding size)
- transform: position (x, y, z in mm), rotation (Euler or axis plus angle), mirror flags
- outline: see Outline schema
- features: list of Feature objects (grooves, flutes, pockets, engraving, drill patterns)
- edge_banding: per edge, by edge id (front/back/left/right plus per-segment for curved outlines), banding material and thickness
- grain_direction: along width, along height, or none
- part_role: panel, shelf, drawer_front, back, stringer, tread, door, decor
- excluded_from_bom (bool, for visual-only items)

### Outline schema (2D, in the part's local coordinates, origin at bottom-left of bounding box)
- contour: ordered list of segments
  - line: {type: "line", to: [x, y]}
  - arc: {type: "arc", to: [x, y], center: [x, y], clockwise: bool} or {type: "arc", to: [x, y], radius: r, large: bool, clockwise: bool}
  - spline: {type: "spline", points: [[x, y], ...]} (phase 5)
- holes: list of closed contours (same segment types), for cut-outs such as handhold slots
- corner_treatments: per-vertex {type: "round" | "chamfer", size}, resolved into line and arc segments when saved, so downstream code only ever sees lines and arcs
- Outlines must be closed, non-self-intersecting, and validated on save

### Feature schema (machining on a face or edge)
- common: id, type, face ("front" | "back" | "edge:<id>"), depth, tool_diameter, operation_layer
- groove: path (line or arc segments), width, depth (flutes are arrays of grooves)
- flute_array: base groove, count, spacing, direction (parallel to an edge or along an angle), optional curved path
- pocket: closed contour, depth, optional floor offset
- engraving: closed contour or polyline, depth, from SVG import or typed text with font
- profile: edge profile on a segment or the full contour (round-over, chamfer, bevel, ogee), with size
- drill_pattern: list of points, diameter, depth (Confirmat, shelf pins, hinge cups, handles)

## Phases

### Phase 1: Shaped panels and DXF (core)

Frontend:
- New Custom Design entry in the room (separate from the catalog cabinet flow).
- Panel creation: add rectangle with width, height, thickness and material.
- Outline editor on a 2D canvas for the selected panel:
  - drag vertices, add and remove vertices
  - convert a segment between line and arc by dragging its midpoint
  - corner rounding and chamfer tool with a typed radius, per corner or all corners
  - add a hole (rectangle, slot, circle, free contour) with typed dimensions and position
  - typed dimension input on any segment (typing 600 sets the length)
  - snapping to vertices, midpoints, centers, intersections, grid and other parts' edges
  - undo and redo
- 3D: build the mesh from the outline with `THREE.Shape`, `shape.holes`, and `ExtrudeGeometry` to the part's thickness (same approach already used for `Wall3D`). Apply the material texture using the existing `PhotoTexturedBox`/`PhotoPanelMaterial` texture mapping logic adapted to extruded geometry (UVs in mm divided by `texture_physical_width_mm` / `texture_physical_height_mm`).
- 3D placement: move and rotate gizmo, numeric position and rotation inputs, snap face-to-face and edge-to-edge between parts.

Backend:
- `CustomDesign` and `DesignPart` models and migrations, serializers, tenant-scoped viewsets.
- Part geometry service: computes true area, perimeter, bounding box and banding length per edge segment from the outline.

Outputs:
- BOM and cutting list rows per part using bounding box size, finished sizes.
- Cutting Optimizer accepts custom parts as rectangles by bounding box. Mark parts as irregular so the optimizer never rotates them against grain.
- DXF export per part and per design: layer `OUTLINE` for the contour, `HOLES` for cut-outs. Arcs exported as true DXF ARC entities, not polylines.

Acceptance:
- Recreate the bunk bed headboard: rectangle with a large concave arc along the top, rounded corners, two slot holes. The 3D view, BOM row and DXF all match.

### Phase 2: Free assembly, arrays, drawers, stairs

- Mirror, linear array, polar array, copy-and-move, groups.
- Parts can be linked: a shelf defined as "between panel A and panel B at height h" updates when A or B moves.
- Drawer component: from an opening (width, height, depth) it generates the drawer box parts using the company's `DrawerSystem` and the existing drawer formulas. Under-bed drawers use the same component with custom opening sizes.
- Stair generator: inputs total rise, run, step count, tread depth, stringer thickness. It produces two sloped stringer panels (outline computed from the step geometry) and tread panels. Treads can have a front lip and optional storage fronts.
- Parts with angled cuts: an end cut angle on a panel produces a correct outline and an angle flag in the cutting list.
- Edge banding assignment per edge segment, with company rules (front-colour or carcass-colour) applied by part role, shown in 3D.
- Joinery drilling: Confirmat and shelf-pin patterns generated from part contacts, written to the `DRILL` layer.

Acceptance:
- Recreate the full bunk bed from the reference image, including stairs, drawers and the side tower, with a correct BOM.

### Phase 3: Surface machining (grooves, flutes, engraving)

- Groove tool: draw a straight or arc path on a face, set width and depth.
- Flute array: set count, spacing, width, depth and direction; fill an area or the whole face. Curved flutes follow an arc path with an offset per flute.
- Pocket tool and engraving tool using any closed contour.
- SVG import: import vector artwork (logo, Islamic geometric pattern), scale it, and assign it as engraving, pocket or through-cut. Validate and simplify paths to lines and arcs, report unsupported elements.
- Text engraving with selectable font, size and depth.
- 3D preview of machining: render grooves and pockets by cutting geometry from the part (or a normal/height map for performance), with a Low/High quality switch.
- V-groove tool: V angle, depth and bit name; the cut width follows from angle and depth. Groove spacing (for example 30 mm) is a first-class input for arrays, and spacing along a curve is measured along the arc.
- DXF layers per operation: `GROOVE_<depth>`, `POCKET_<depth>`, `ENGRAVE_<depth>`, `DRILL_<diameter>`. A side table lists each layer's depth and tool diameter.

Acceptance:
- A fluted door with parallel 6 mm flutes at 20 mm spacing exports a DXF with the correct layers and depths, and shows in 3D.

### Phase 4: Profiles and door styles

- Edge profiles on any segment or the whole contour (round-over, chamfer, bevel, ogee) with a size input and a visible cross-section in 3D.
- Door style builder: frame-and-panel (Shaker), raised panel, v-groove, flat with routed border. Stores the style as a reusable template that applies to any door size.
- Style library per company.

### Phase 5: Curved panels, mouldings, splines

- Bent panels: a flat part with a bend definition (radius, angle, axis, kerf or flexible board), with unrolled flat size for cutting.
- Mouldings and cornices: a 2D profile swept along a path, with length in the BOM by linear meter.
- Spline segments in outlines, converted to arcs within a tolerance for DXF export.
- True-shape nesting in the Cutting Optimizer (optional, only if bounding-box nesting waste proves too high).

## Templates

A template is a function from parameters to a list of parts, stored as JSON with named parameters and expressions. First template: Bunk Bed.

Bunk bed parameters (editable defaults):
- mattress width and length (top and bottom beds can differ)
- bottom bed height, gap between beds, guard rail height
- stair side (left or right), step count
- drawer count and drawer height under each bed
- side tower shelf count
- panel thickness and materials per role

Companies can save their own custom designs as templates.

## Integration with existing WoodCalc systems

- Materials: use the unified `Material` model for panel material, thickness and texture.
- Construction standards: groove dimensions, back panel rules, clearances and banding rules come from company settings, not constants.
- Costing: reuse the proposal pricing engine. Cutting and banding charges per board, machining charges per operation (groove metre, pocket, engraving area) as editable per-company rates, plus the existing waste allowance.
- Collision detection: custom parts take part in the existing SAT collision checks using their bounding boxes, with a flag to ignore collisions inside a group.
- Sharing: extend Share 3D View to custom designs.
- Work orders: custom parts appear in work orders and the cutting station like cabinet parts.
- AI designer: later, expose a `create_custom_design` JSON import so the AI chat can generate parts from a text description, validated by the same schema.

## Module A: 3D Model Library (appliances, chairs, decor, lights)

Goal: realistic objects in the planner, from real product models, not generated boxes.

### Model3D
- id, tenant (null for global items), name, brand, category
- categories: appliance, chair, table, stool, light_pendant, light_downlight, decor, plant, flower, vase, tableware, small_appliance, sink_tap, handle
- file: GLB/glTF, compressed (Draco or Meshopt), target under 500 KB each, with a thumbnail
- real_width, real_height, real_depth (mm), used to scale the model to true size
- mount_type: floor, ceiling, wall, surface (sits on a shelf or countertop)
- origin and anchor: bottom-center for floor and surface items, top-center for ceiling items
- material_slots: named materials that can be overridden (for example chair fabric color, vase color)
- license and source fields, so every model has a recorded licence
- excluded_from_bom (default true for decor), appliance_schedule (true for appliances)
- unit_price and currency (appliances and fittings are priced per item and added to the quote and BOM; decor price is optional and off by default)
- cutout: for appliances, the opening width, height and depth the cabinet must leave

### Placement behaviour
- Surface snapping: a surface item (vase, flowers, toaster, cutting board, books, fruit bowl) snaps onto the nearest horizontal surface under the cursor: countertop, shelf, open shelf in a tall unit, table, island. The item sits exactly on the surface with correct height and stays attached if the cabinet moves.
- Shelf detection: open shelves and glass-door shelves expose their shelf planes as valid surfaces, using the shelf heights from the formula engine.
- Floor items (chairs, stools, tables, plants): drag on the floor, rotate, snap to table edges. Chair sets: place N chairs around a table automatically, evenly spaced with a set clearance.
- Ceiling items (pendants): mount to the ceiling point, with an adjustable drop length so the fixture hangs at a chosen height above the table or island. A row of pendants can be placed as an array.
- Appliances: the model scales to the appliance opening in the cabinet, and the cut-out is created automatically (oven in a tall unit, fridge in a niche, hob in a countertop, hood above the hob).
- Decor items can be locked, hidden per view, or hidden for the customer share view.

### Library management
- Global library maintained by the platform owner, plus a private library per company.
- Companies upload their own real models (sink, mixer, hoods, fridges, ovens) and set size, price and cutout once.
- Upload GLB with an automatic check: size limit, triangle count limit, scale check, missing textures, then compress.
- Search, category filter, favorites, and recently used.
- Starter set: refrigerators, ovens, hobs, hoods, dishwashers, microwaves, coffee machines, 6 to 10 dining chairs, bar stools, pendant lights, vases, flower sets, plants, fruit bowl, toaster, kettle, books, cutting boards, dish rack.

### Rendering performance
- Lazy-load models when added, cache them, reuse instances for repeated items with instancing.
- Level of detail: simpler version for far objects.
- Limit real light sources: pendants and cove lights use emissive materials plus baked light, with a small cap on real point lights (castShadow stays off on strip lights).
- Quality switch (Low/High) controls shadows, reflections and decor visibility.

### Materials for realism
- PBR materials: stainless steel, chrome, glass (transmission), gloss paint (clearcoat), fabric and leather for chairs.
- HDRI environment for reflections, baked contact shadows, on-demand rendering.
- Photo-realistic output later through a Blender render service.

## Module B: Ceiling and room lighting

- Ceiling element in the Room tab: default flat ceiling at room height.
- Drop-ceiling zones: a polygon drawn on the ceiling with a drop depth, producing a stepped ceiling and soffit around it.
- Cove lighting: a hidden LED strip along the edge of a drop zone, reusing the LED strip system (linear meter tracking, color temperature, aluminum channel geometry), shown as an emissive glow with a soft wash on the ceiling.
- Downlights: recessed spot placement with a grid or array tool, diameter and cutout size, with a light-cone effect.
- Pendant lights: from the model library, mount_type ceiling, adjustable drop.
- Ceiling openings (already planned) and ceiling lights share one ceiling editing tool.
- Lighting scenes: on/off toggles for cove, downlights and pendants in the 3D view, and in the customer share view.
- BOM: LED strip meters, drivers, downlights and pendants appear as electrical items with quantities.

## Module C: Door styles, painted and solid wood (traditional, Shaker, raised panel)

This module supersedes Phase 4 and should be built right after Phase 1, because traditional painted kitchens are a core product.

### DoorStyle (per company, reusable)
- name, construction: five_piece_solid, five_piece_mdf, one_piece_routed_mdf, slab
- stile_width, rail_width, bottom_rail_width (optional), center_rail (optional, for tall doors, with rule by door height)
- panel_type: flat (Shaker), raised (bevel or cathedral), recessed, glass, reeded
- panel_thickness, panel_bevel_angle, panel_reveal
- outside_edge_profile and inside_edge_profile (round-over, chamfer, ogee, cove, bead, or none), with size
- groove: depth, width, panel clearance for wood movement
- drawer_front_style: same as door, or slab with profile, or five piece
- the style applies to any door or drawer size, with sizes recalculated automatically

### Cut list rules
- Five-piece solid wood: stile length equals door height, rail length equals door width minus two stile widths plus tenon allowance, panel size equals opening plus groove depth on all sides minus expansion gap. Each part appears as its own cut-list row with species and grain.
- Five-piece MDF: same structure with MDF parts and a paint finish.
- One-piece routed MDF: one slab part with a CNC profile (contour, pocket and profile layers in the DXF) and a paint finish.
- All rules and dimensions are company settings, never hardcoded.

### Glass doors
- Frame style with optional glazing bars (mullions): count, pattern, bar width.
- Glass pane size for the BOM, with glass thickness, type (clear, reeded, tinted) and a cutting list for the glass supplier.

### Mouldings and trim
- Crown moulding, light rail, base moulding, scribe, pilasters, end panels with matching profile, fillers.
- Profile drawn as a 2D cross section, swept along a path with mitred corners.
- Quantities in linear meters, with waste and corner pieces, in the BOM and costing.
- Auto-run along the top of wall cabinets and the base, with manual edits.

### Face frame option
- Cabinet construction option: face frame (stiles and rails on the cabinet front) versus frameless, with its own part list.

### Finish and costing
- Painted finish: color picker (swatch plus code), sheen, number of coats, price per m² for primer, paint and lacquer, with spray and drying time as optional labor.
- Natural wood: species, stain color and clear coat, with separate rates.
- All finish rates editable per company and shown on the proposal.
- 3D: the finish renders as a PBR color with the right sheen, not a photo texture, for painted styles.

### Hardware
- Pulls and knobs as library models (Module A, category handle), with placement rules per door, drawer and glass door, editable per company.

### 3D
- Real profile geometry on door edges and panel bevels, with a lower-detail version for distant doors.

## Module D: Decorative surfaces (wall cladding, fluted bands, V-groove panels)

Common work in this market (hotel-style bedroom walls, TV walls, closet fronts). Built on Phase 3 grooves, so it comes right after it.

### Wall cladding unit (`CladdingUnit`)
- Inputs: overall width, height, thickness, material; panel layout as repeating widths (for example 120, 60, 200 mm) or a count with equal widths; gap width and gap treatment (open shadow gap, dark insert, or V-groove on a single sheet).
- Two build modes: separate strips (each strip is a part in the cut list) or one sheet with grooves (one part plus groove features). The user picks per unit.
- V-groove option: groove spacing (for example 30 mm), V angle (60, 90, 120), depth, bit name; grooves run vertical, horizontal or along the curve.
- Curve option: the unit follows an arc. The user enters arc depth (sagitta) or radius, and the other is shown. Strips are cut as shaped parts or the sheet is cut as one shaped part with grooves following the arc offset.
- Fluted band: flutes at a set pitch and width with a rounded profile, optional LED strip channel behind (links to Module B lighting).
- Trim: top and bottom rails, side returns, corner wrap pieces.

### Rules
- Spacing and gap inputs validated against the bit width and the sheet size; warn when a strip is narrower than the minimum workable width.
- BOM: strips or sheet area, groove linear meters per bit, LED strip length, trim by linear meter.
- Costing: board cost, machining time by groove length per bit, finish per area.

### Output for client and shop
- Client: 3D render with real material textures, LED glow, and a one-page PDF.
- Shop: DXF with one layer per tool, outline cut, pocket or hole cut, and V-groove, each layer named with tool and depth, plus a side table of layer, tool and depth.

Acceptance:
- A 2400 x 2800 mm cladding unit with strips of mixed widths and 8 mm gaps exports the strips in the cut list and shows in 3D with the gaps.
- A 1200 x 2400 mm sheet with V-grooves every 30 mm at 90 degrees and 3 mm depth exports a V-groove layer with the right line count and shows in 3D.
- The same sheet with a 600 mm arc depth keeps equal groove spacing measured along the arc.

## Module E: Kitchen and closet unit options (curved, floating, grooved)

Curves, floating and grooves are options on the normal unit, not a separate tool, so price, cut list and BOM stay linked to the cabinet.

- Customize this cabinet: select a standard unit in the kitchen or closet planner and open any of its panels in the outline editor. The unit keeps its link to the base cabinet type, and edited panels replace the standard ones in the cut list as shaped parts.
- Floating (wall-hung): no plinth or legs, a hanging rail or brackets added, height from the floor set, optional LED strip underneath. BOM adds the rail and brackets.
- Curved: arc or rounded corner on a side, end or front panel, with doors and drawer fronts following the curve. Shaped parts go to the DXF.
- Grooved or fluted fronts and end panels: V-groove or flute array with a pitch value (for example 30 mm), exported as groove layers.
- Presets: rounded end unit, floating vanity, fluted island side, grooved wardrobe door.
- A closet door or front can take the same wall cladding or flute pattern.

Acceptance:
- A base unit customized with a rounded end panel and grooved drawer fronts shows in the kitchen 3D, appears in the cut list as shaped parts, and exports the DXF layers, while the unit price still updates.

## Module F: SketchUp import (priced from real boards)

Goal: draw in SketchUp, upload to WoodCalc, see it rendered, and get a cut list, BOM and price.

### Stage 1: view only
- Upload GLB/glTF exported from SketchUp. The model shows in the 3D view as a decor item with no pricing. It can carry a manual price.

### Stage 2: boards to parts
- The user exports with components kept separate and named by material (for example `Board18_Oak_Left Side`).
- Import converts each component into a `DesignPart`:
  - Flat rectangular boards: width, height and thickness detected from the bounding box, with the thinnest dimension as thickness.
  - Flat shaped boards: outline traced from the largest face into lines and arcs, then validated like any other outline.
  - Anything else (solid blocks, upholstered shapes, round legs): imported as a priced decor item or flagged for manual conversion.
- A review screen lists every detected part with size, thickness, material guess and a warning if not sure. The user fixes mappings, then confirms.
- Confirmed parts go through the normal cut list, optimizer, edge banding, BOM, costing and DXF.
- Units and axes are checked on import (SketchUp inches versus millimetres, Y-up versus Z-up).

### Rules and limits
- File size and triangle limits, same as Module A.
- Components with the same name become instances of one part type with a quantity.
- Never guess silently: anything uncertain goes to the review screen.

Acceptance:
- A SketchUp bookcase made of named 18 mm boards imports as parts with the right sizes, appears in the cut list, and shows a price.
- An imported board with a curved edge becomes a shaped part and exports to DXF.

## Module G: Photo render service (Blender)

Goal: a "Photo render" button that returns a ray-traced image for client proposals. The live 3D view stays as is; render code and cost only apply when the button is pressed.

### Render options (decide by volume and quality)
1. In the browser: path-tracing on the user's own device, 20 to 60 seconds. Free to run, quality capped, depends on the user's machine and graphics memory.
2. Small CPU server running Blender (about 20 to 60 USD a month, for example Railway or Hetzner): 1 to 5 minutes per image, fixed monthly cost, simplest to start.
3. Pay-per-use GPU (for example RunPod or Modal): a few cents per render, 10 to 40 seconds, billed only when used. Usually cheapest at low volume.
4. The owner's own Mac or PC: free, for testing only.

Blender is free and open source, with no subscription, and may be used commercially when called as a separate process. Use only free-license HDRIs and textures (Poly Haven is CC0).

### Chosen direction: pay-per-use serverless GPU (option 3)
- When the user presses Photo render, the planner scene is exported and sent as a job to a serverless GPU worker running Blender in a container (for example RunPod or Modal). The worker scales to zero when idle and is billed per second only while a job runs.
- Indicative cost: GPU rates start around 0.58 USD per hour for a 16 GB card, so a 30 to 40 second render is about one cent of GPU time, plus start-up time, so a few cents per render at most. Image storage is a few dollars a month. Prices change, so check the provider's pricing page before building.
- Cold start: the first render after idle takes longer and start-up time is billed. Use the provider's fast-start or cached-image features, and show a "starting" status in the UI.
- Keep the provider behind a small interface so it can be swapped (RunPod, Modal, or a CPU server) without changing the planner.
- Cheaper than a fixed 20 to 60 USD monthly CPU server up to a few hundred renders a month; above that, compare again using measured volume.
- Cost control: renders included per plan, extra renders charged, a daily cap per company, and a queue with status.
- Build steps: local spike on one real kitchen (measure render time on the owner's Mac), then container with Blender and assets, scene exporter, job queue and status, storage and proposal attachment, then billing limits.

### Design
- Scene exporter from the planner (cabinets, materials with real sizes and finishes, library models, lights, LED strips) to a Blender job.
- Job queue with status, so renders never block web requests; finished images stored as files and attached to the proposal.
- Lighting presets: Day, Evening, Warm LED. LED strips and downlights become real light sources.
- Quality levels with a cap on samples and image size; a denoiser to keep renders fast.
- Cost control: renders per plan, or charged per render, because each render costs money on options 2 and 3.
- Start with a spike on one real kitchen, local only, then choose between options 2 and 3 from the measured time and cost.

## Revised build order

1. Furniture Builder Phase 1: shaped panels, outline editor, DXF. (Done and merged.)
2. Phase 3 first part: grooves, V-grooves, flute arrays, per-tool DXF layers.
3. Module D: wall cladding and fluted bands.
4. Module E: customize this cabinet, then floating and curved presets, inside kitchens and closets.
5. Module C: door styles (five-piece, raised, Shaker), painted and solid costing.
6. Module A: model library with company upload, appliance prices and cutouts, chairs, decor, surface snapping.
7. Module B: ceiling, cove lighting, downlights, pendants.
8. Furniture Builder Phase 2: free assembly, drawers, stairs, bunk bed template.
9. Phase 3 remainder: engraving, pockets, SVG import.
10. Module C continued: mouldings, glass doors, face frame, hardware.
11. Phases 4 and 5: remaining profiles, curved panels, splines.
12. Module F: SketchUp import, view-only first, then boards to parts.
13. Module G: photo render service (Blender).

The 2020 `.kit` file import is dropped from the plan: the format is closed and only item names are readable, so it would not give usable sizes or positions.

## Non-goals (for now)

- Full parametric constraint solver as in CAD packages. Typed dimensions and linked parts only.
- Solid modelling booleans on arbitrary 3D solids. Machining is applied per face.
- Machine-specific post-processors (PTX, MPR, CIX). DXF first, machine formats once target machines are chosen.

## Risks and notes

- Outline editing UX on touch and Apple Pencil: use large handles and a typed-value fallback.
- Performance: cache extruded geometry per part hash, rebuild only changed parts, merge static parts for the share view.
- Validation: reject self-intersecting outlines, holes outside the contour, grooves deeper than the thickness, and flutes narrower than the minimum tool diameter, with clear messages.
- DXF fidelity must be tested against the real CNC software the workshop uses before Phase 3 is called done.

## Suggested task breakdown for Claude Code

1. Models, migrations, serializers, tenant mixins for `CustomDesign` and `DesignPart`.
2. Outline schema validation and geometry service (area, perimeter, bounding box).
3. Outline-to-`THREE.Shape` conversion and extruded 3D part rendering with textures.
4. 2D outline editor with snapping, typed dimensions and undo.
5. Part placement, gizmo and snapping in 3D.
6. BOM, cutting list and optimizer integration.
7. DXF export with arcs and layers.
8. Phase 2 and onward, one phase per pull request.
