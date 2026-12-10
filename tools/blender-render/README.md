# Blender render spike (Tier 2 proof of concept)

Renders one kitchen exported from the WoodCalc planner with Blender Cycles. No server, queue or storage. Delete this folder and `woodcalc_frontend/src/features/kitchen_planner/devExportGlb.js` to remove the spike.

## 1. Export the kitchen

Open the kitchen in the planner's 3D view with `?exportglb=1` added to the URL once (it is remembered in localStorage; `?exportglb=0` turns it off, and it is always on under `npm run dev`). Click **Export GLB** at the bottom right. The browser downloads `woodcalc-kitchen-<date>.glb`.

The export walks the live scene, skips the static-batch merged meshes and exports the original per-cabinet meshes instead. Material names are `<kind>__<texture code or colour>`, and every material carries its planner values (roughness, metalness, clear coat, transmission, texture URL, physical texture size) in glTF extras under `wc`. LED strips and ceiling spots are exported as empty nodes named `led_light` / `spot_light` with their size, colour and intensity in extras.

## 2. Render

```bash
blender -b -P tools/blender-render/render.py -- ~/Downloads/woodcalc-kitchen.glb kitchen.png
```

Options (after `--`): `--samples 128`, `--noise-threshold 0.03`, `--width 1920 --height 1080`, `--lens 35`, `--hdri path.hdr`, `--hdri-strength 1.0`, `--exposure 0`, `--device auto|cpu|gpu`, `--save-blend scene.blend`.

### Floor and wall textures

The script downloads CC0 Poly Haven textures (colour, roughness, normal) into `assets/textures/` on first use and keeps the planner's colours: the texture adds tile joints, grain and plaster detail on top of the planner colour, at the texture's real size from Poly Haven.

- Floor: picked from the planner's floor tile (white tiles, marble, slate, parquet, terracotta, concrete), e.g. `large_floor_tiles_02` for white tiles. It keeps the polished clear coat.
- Walls: `painted_plaster_wall`, box-projected so every wall gets the same scale.

Override with `--floor-texture <polyhaven-id>` / `--wall-texture <polyhaven-id>` (any texture id from polyhaven.com), turn off with `none`, and pick resolution with `--texture-res 1k|2k|4k`. If a download fails, the render continues with plain surfaces and the `[render]` line shows `unavailable`.

### Camera

By default the script tries camera positions on a 20 cm grid of free floor space and keeps the one that sees the most cabinets without anything in front of them (by casting rays to each cabinet), preferring a three-quarter view from far away. The `[render]` line prints the chosen `camera`, its `target` and `cabinets_visible`.

To place it yourself, use Blender metres: X = planner x in mm / 1000, Y = −(planner y in mm) / 1000, Z = height.

```bash
--camera 4.2,-4.6          # position, at --eye-height (default 1.55)
--camera 4.2,-4.6,1.4      # position with height
--target 2.5,-1.5,1.2      # point to look at (default: centre of all cabinets)
```

On first run the script downloads the Poly Haven HDRI `kloofendal_48d_partly_cloudy_puresky` (CC0, 2k) into `assets/`. If the download fails it uses the CC0 Poly Haven `lebombo_1k.hdr` already in `woodcalc_frontend/public`.

The last line printed starts with `[render]` and lists the Blender version, device, samples, timings and what was converted.
