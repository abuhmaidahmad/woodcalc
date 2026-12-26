from django.test import SimpleTestCase

from crm.dxf2020_importer import build_cabinet, _snap_panel, _find_adjacent_cabinet
from tenants.height_standards import BUILTIN_HEIGHT_STANDARDS

STANDARD = BUILTIN_HEIGHT_STANDARDS[0]  # h720


def _base_payload(**kwargs):
    base = {
        'code': 'TST',
        'blockName': 'TST-BLOCK',
        'category': 'base',
        'subtype': 'Standard',
        'W': 600, 'H': 720, 'D': 580,
        'z0': 150,
        'cx': 300, 'cy': 300,
        'rotation': 0,
    }
    base.update(kwargs)
    return base


class BuildCabinetLShapeTests(SimpleTestCase):

    def _build(self, payload, ox=0, oy=0, max_y_dxf=5000):
        return build_cabinet(payload, ox, oy, max_y_dxf, {}, STANDARD, 1)

    def test_legDepth_passed_through(self):
        c = _base_payload(
            category='corner', subtype='L-Shape',
            corner=True, legDepth=480,
        )
        cab = self._build(c)
        self.assertAlmostEqual(cab['legDepth'], 480.0)

    def test_blindSide_left_passed_through(self):
        c = _base_payload(
            category='corner', subtype='L-Shape',
            corner=True, legDepth=480, blindSide='left',
        )
        cab = self._build(c)
        self.assertEqual(cab['blindSide'], 'left')

    def test_blindSide_right_passed_through(self):
        c = _base_payload(
            category='corner', subtype='L-Shape',
            corner=True, legDepth=480, blindSide='right',
        )
        cab = self._build(c)
        self.assertEqual(cab['blindSide'], 'right')

    def test_legDepth_absent_no_key(self):
        """Corner without legDepth in payload → field absent, no crash."""
        c = _base_payload(category='corner', subtype='L-Shape', corner=True)
        cab = self._build(c)
        self.assertNotIn('legDepth', cab)

    def test_invalid_blindSide_ignored(self):
        c = _base_payload(
            category='corner', subtype='L-Shape',
            corner=True, legDepth=480, blindSide='bad',
        )
        cab = self._build(c)
        self.assertNotIn('blindSide', cab)

    def test_non_corner_no_legDepth(self):
        """Regular base cabinet never gets legDepth even if payload has it."""
        c = _base_payload(legDepth=560)  # legDepth on a base cabinet payload
        cab = self._build(c)
        self.assertNotIn('legDepth', cab)
        self.assertNotIn('blindSide', cab)


class SnapPanelFootprintTests(SimpleTestCase):
    """
    Imported WTESP side panels are stored like WoodCalc's own acc_sidepanel_*:
    width = the front material's thickness (not the 2020 board, 20/25 mm),
    depth = the panel's long horizontal size, rotation = the adjacent
    cabinet's, placed flush against that cabinet's side.

    Payloads are the analyzer's real output for Design_final.dxf: side panels
    come with W = long horizontal size, D = 2020 thickness, rotation 90 when
    the board is thin along X.

    Convention (ox=0, oy=0, max_y_dxf=5000):
      canvas_x = dxf_x, canvas_y = 5000 - dxf_y
    """

    OX, OY, MAX_Y = 0, 0, 5000

    BF90_6 = {
        'code': 'BF90', 'blockName': 'BF90-6', 'category': 'base', 'subtype': 'Standard',
        'W': 700, 'H': 740, 'D': 590, 'z0': 130, 'cx': 5678, 'cy': 7135, 'rotation': 180,
    }
    BP90_46 = {
        'code': 'BP90', 'blockName': 'BP90-46', 'category': 'base', 'subtype': 'Drawers',
        'W': 900, 'H': 740, 'D': 590, 'z0': 130, 'cx': 9373, 'cy': 4150, 'rotation': 90,
    }
    WE60_143 = {
        'code': 'WE60', 'blockName': 'WE60-143', 'category': 'wall', 'subtype': 'Standard',
        'W': 900, 'H': 1080, 'D': 450, 'z0': 1470, 'cx': 9505, 'cy': 4150, 'rotation': 90,
    }
    WM30_149 = {
        'code': 'WM30', 'blockName': 'WM30-149', 'category': 'wall', 'subtype': 'Standard',
        'W': 920, 'H': 720, 'D': 300, 'z0': 1830, 'cx': 7680, 'cy': 3117.25, 'rotation': 0,
    }

    @staticmethod
    def _panel(block, W, H, D, z0, cx, cy, rotation):
        return {
            'code': 'WTESP', 'blockName': block,
            'category': 'accessories', 'subtype': 'Side Panel',
            'panel': True, 'panelKind': 'side_panel',
            'W': W, 'H': H, 'D': D, 'z0': z0, 'cx': cx, 'cy': cy, 'rotation': rotation,
        }

    def _build(self, payload, thickness=18):
        return build_cabinet(payload, self.OX, self.OY, self.MAX_Y,
                             {'frontMaterialThickness': thickness}, STANDARD, 1,
                             skirting_h=150)

    def _place(self, panel_c, neighbours, thickness=18):
        """Build the panel and its neighbours, pick the adjacent one, snap."""
        built = [(c, self._build(c)) for c in neighbours]
        cab = self._build(panel_c, thickness)
        adj = _find_adjacent_cabinet(panel_c, built)
        self.assertIsNotNone(adj, 'no adjacent cabinet found')
        adj_c, adj_cab = adj
        cab['x'], cab['y'], cab['rotation'] = _snap_panel(
            panel_c, cab, adj_c, adj_cab, self.OX, self.OY, self.MAX_Y)
        return cab, adj_c, adj_cab

    @staticmethod
    def _phys(cab):
        """Physical canvas footprint: planner rotates about the box centre."""
        cx, cy = cab['x'] + cab['width'] / 2, cab['y'] + cab['depth'] / 2
        if cab['rotation'] in (90, 270):
            w, d = cab['depth'], cab['width']
        else:
            w, d = cab['width'], cab['depth']
        return (cx - w / 2, cy - d / 2, cx + w / 2, cy + d / 2)

    def _assert_phys(self, cab, dxf_minx, dxf_miny, dxf_maxx, dxf_maxy):
        exp = (dxf_minx + self.OX, self.MAX_Y - dxf_maxy + self.OY,
               dxf_maxx + self.OX, self.MAX_Y - dxf_miny + self.OY)
        for got, want in zip(self._phys(cab), exp):
            self.assertAlmostEqual(got, want, delta=1)

    def test_wtesp47_south_of_bp90(self):
        """WTESP-47 (652 deep, 2020 board 20) closes BP90's south side."""
        panel_c = self._panel('WTESP-47', 652, 740, 20, 130, 9404, 3690, 0)
        cab, adj_c, adj_cab = self._place(panel_c, [self.BP90_46])
        self.assertIs(adj_c, self.BP90_46)
        self.assertEqual(cab['width'], 18)           # material, not the 2020 20 mm
        self.assertEqual(cab['depth'], 652)          # DXF depth
        self.assertEqual(cab['rotation'], adj_cab['rotation'])
        # Flush against BP90's south face (DXF y 3700), DXF depth x 9078–9730.
        self._assert_phys(cab, 9078, 3700 - 18, 9730, 3700)

    def test_wtesp5_left_of_bf90_uses_material_thickness(self):
        """WTESP-5 (590 deep, 2020 board 25) with a 19 mm front material."""
        panel_c = self._panel('WTESP-5', 590, 740, 25, 130, 5315.5, 7135, 90)
        cab, adj_c, adj_cab = self._place(panel_c, [self.BF90_6], thickness=19)
        self.assertEqual(cab['width'], 19)
        self.assertEqual(cab['depth'], 590)
        self.assertEqual(cab['rotation'], adj_cab['rotation'])
        # Flush against BF90-6's left side (DXF x 5328), depth y 6840–7430.
        self._assert_phys(cab, 5328 - 19, 6840, 5328, 7430)
        self.assertEqual(cab['height'], 740)
        self.assertEqual(cab['elevation'], 0)        # floor zone, like the base units

    def test_wtesp79_right_of_wm30(self):
        """WTESP-79 (750 deep, 2420 high) abuts WM30-149's right side."""
        panel_c = self._panel('WTESP-79', 750, 2420, 20, 130, 8150, 2892.25, 90)
        cab, adj_c, adj_cab = self._place(panel_c, [self.WM30_149])
        self.assertEqual(cab['width'], 18)
        self.assertEqual(cab['depth'], 750)
        self.assertEqual(cab['rotation'], adj_cab['rotation'])
        self._assert_phys(cab, 8140, 2517.25, 8140 + 18, 3267.25)
        self.assertEqual(cab['height'], 2420)

    def test_wtesp70_picks_wall_unit_and_keeps_dxf_elevation(self):
        """
        WTESP-70 (450 deep, z 1470) touches both BP90 (base) and WE60-143 in
        plan; only the wall unit overlaps it in height. Elevation stays 1470.
        """
        panel_c = self._panel('WTESP-70', 450, 1580, 20, 1470, 9505, 3690, 0)
        cab, adj_c, adj_cab = self._place(panel_c, [self.BP90_46, self.WE60_143])
        self.assertIs(adj_c, self.WE60_143)
        self.assertEqual(cab['width'], 18)
        self.assertEqual(cab['depth'], 450)
        self.assertEqual(cab['rotation'], adj_cab['rotation'])
        self.assertEqual(cab['elevation'], 1470)
        self.assertEqual(cab['height'], 1580)
        self._assert_phys(cab, 9280, 3700 - 18, 9730, 3700)

    def test_cabinet_running_the_other_way_is_not_adjacent(self):
        """A panel thin along Y never snaps to a cabinet whose run is along X."""
        panel_c = self._panel('WTESP-29', 1580, 1800, 20, 130, 6093, 7420, 0)
        built = [(self.BF90_6, self._build(self.BF90_6))]
        self.assertIsNone(_find_adjacent_cabinet(panel_c, built))

    def test_unsnapped_panel_footprint_from_dxf(self):
        """Without a neighbour the panel keeps its DXF centre, rotated by its orientation."""
        panel_c = self._panel('WTESP-47', 652, 740, 20, 130, 9404, 3690, 0)
        cab = self._build(panel_c)
        self.assertEqual((cab['width'], cab['depth'], cab['rotation']), (18, 652, 90))
        # Board centred on the DXF board (y 3680–3700 → 3681–3699 at 18 mm).
        self._assert_phys(cab, 9078, 3681, 9730, 3699)
