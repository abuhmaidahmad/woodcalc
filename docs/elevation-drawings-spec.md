# Elevation Drawings & Printable Plan — Spec

## Goal

Second step toward 2020-level design output (after the accessories work). Designers and customers expect **dimensioned wall elevations** and a **dimensioned floor plan** they can print or send. WoodCalc already has everything needed in the planner data; this spec turns it into drawings.

Out of scope here: sections, countertop fabrication drawings, perspective renders.

## Before you start

Read and reuse, don't duplicate:

- `RoomCanvas.jsx` — walls, cabinets (`x`, `y`, `width`, `depth`, `rotation`, `elevation`), embedded windows/doors (`wallIndex`), badge numbers (`cabinetBadges`, `badgeLayout.js`)
- `wallGeometry.js` — wall bodies, inner faces, `lengthMode`
- `formulaEngine.js` — `calculateCabinet(cabinetConfig(cab))` door / drawer-front sizes, Gola rules, `BLIND_PANEL_WIDTH`
- `accessories.js` — lift-up fronts (bi-fold split), pull-out fronts
- `features/wardrobe/WardrobeElevation.jsx` — existing SVG elevation + `Dim` helper (same drawing style)
- `ProposalTab.jsx` `exportPDF` — print-to-PDF via a print window (same approach for sheets)

All drawings are **SVG generated from the planner data**, in mm, so they print sharp at any scale.

---

## Phase 1 — Wall elevations

### Which cabinets belong to which wall

A pure function `elevationGroups(room)` returns one group per wall plus one per island run:

- A cabinet belongs to a wall when its **back edge** is within 150 mm of that wall's **inner face** and its rotation faces away from the wall (±5°).
- Cabinets that match no wall form **island / free-standing** groups, one per facing direction.
- Windows and doors come from elements with that `wallIndex`.
- Position along the wall = distance from the wall's left end **as seen standing in the room facing the wall**.

### What each elevation draws (front view)

- Wall outline from floor to `ceilingHeight`, windows and doors as openings with sill and head heights.
- Each cabinet at its real width, height and `elevation`:
  - **Fronts from the formula engine**, not guessed: door and drawer-front sizes from `calculateCabinet`, with the 3 mm gaps, so the drawing matches the cut list.
  - Door swing symbol: dashed lines meeting at the hinge side (standard drafting symbol). Drawers: plain rectangles. Lift-ups: a small up-arrow; bi-fold shows its two fronts.
  - Handles per style (Handle bar, Gola channel line, Push none).
  - Glass doors hatched; open shelves show shelf lines.
  - Appliances as simple labelled symbols (oven, hob, hood, fridge, dishwasher).
  - Blind corner: the blind section shown dashed (hidden), fascia drawn.
- Toe kick / legs, countertop with its thickness and overhangs, backsplash, skirting.
- Each cabinet's **badge number** (same number as the plan and BOM).

### Dimensions

- **Below the base run:** chain of base cabinet widths (incl. fillers), then the overall run length.
- **Above the wall units:** chain of wall cabinet widths.
- **Overall wall length** at the top.
- **Vertical chain** on the right: floor → toe kick → worktop top → wall unit bottom → wall unit top → ceiling.
- Windows / doors: distance from the wall's left corner, width, sill and head height.
- Text never overlaps: small dimensions move outside with a leader.

### Where it lives

New **Drawings** tab in the Kitchen Planner (next to BOM). Left: list of elevations (Wall 1, Wall 2, Island …) with thumbnails; right: the selected elevation, zoomable.

---

## Phase 2 — Dimensioned floor plan

A clean, print-style version of the Room view (no editing UI):

- Walls with thickness, windows / doors with swing arcs.
- Cabinets (wall units dashed), badge numbers, countertop outline.
- Dimensions: each wall's inside length, opening positions, cabinet run chains along each wall, room overall.
- North arrow / orientation not needed.

Reuses the same SVG dimension helper as Phase 1.

---

## Phase 3 — Print / PDF sheets

- **Print drawings** button in the Drawings tab → print window with one sheet per page: floor plan first, then each elevation.
- Sheet: A3 landscape (A4 option), drawing scaled to fit at a standard scale (1:20, 1:25, 1:50), scale shown.
- **Title block** (bottom-right): company logo and name (`useCompanyBranding`), project and room name, customer, date, room revision number, sheet "x of y", scale, "All dimensions in mm".
- Labels follow the UI language (English / Arabic); drawings themselves are not mirrored.
- Same print-window approach as the Proposal PDF, so it works on Mac, Windows and iPad.

---

## Acceptance checks

1. An L-shaped kitchen produces one elevation per wall with the right cabinets on each; an island gets its own elevation.
2. Door / drawer sizes in the elevation equal the cut list sizes for the same cabinet.
3. Base and wall dimension chains add up exactly to the overall run length.
4. Windows show at the right position, sill and head height.
5. Badge numbers match the plan and the BOM.
6. Bi-fold, pull-out front, blind corner and Gola cabinets draw correctly.
7. Print gives one sheet per page with a filled title block, readable at A3 and A4.
8. Arabic UI shows Arabic labels and title block; dimensions stay in mm.
9. Nothing changes in the planner, BOM or pricing.

## Delivery order

Phase 1 → 2 → 3, one PR each, checked on a real kitchen (e.g. the showroom) before the next.
