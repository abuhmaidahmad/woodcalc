from django.test import SimpleTestCase

from crm.dxf2020_importer import build_cabinet, _snap_panel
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
    Verify that _snap_panel places each panel so its planner bounding box
    matches the panel's DXF bbox (after the Y-flip) to within 1 mm.

    Convention (ox=0, oy=0, max_y_dxf=5000):
      canvas_x = dxf_x          (X unchanged)
      canvas_y = 5000 - dxf_y   (Y flipped)

    Panels are built with build_cabinet first (which swaps W/D for 90/270°
    panels and sets rotation=0), then snapped via _snap_panel.
    """

    OX, OY, MAX_Y = 0, 0, 5000

    def _build(self, payload):
        return build_cabinet(payload, self.OX, self.OY, self.MAX_Y, {}, STANDARD, 1)

    def _snap(self, panel_c, panel_cab, adj_c, adj_cab):
        return _snap_panel(panel_c, panel_cab, adj_c, adj_cab,
                           self.OX, self.OY, self.MAX_Y)

    def _assert_footprint(self, panel_cab, px, py, prot, dxf_minx, dxf_miny, dxf_maxx, dxf_maxy):
        """Check panel x/y/width/depth match the expected DXF bbox (canvas Y-flipped)."""
        cab = dict(panel_cab)
        cab['x'], cab['y'], cab['rotation'] = px, py, prot
        exp_canvas_x     = dxf_minx + self.OX
        exp_canvas_y     = self.MAX_Y - dxf_maxy + self.OY   # DXF north → canvas top
        exp_canvas_right = dxf_maxx + self.OX
        exp_canvas_bot   = self.MAX_Y - dxf_miny + self.OY   # DXF south → canvas bottom
        self.assertAlmostEqual(cab['x'],              exp_canvas_x,     delta=1)
        self.assertAlmostEqual(cab['y'],              exp_canvas_y,     delta=1)
        self.assertAlmostEqual(cab['x'] + cab['width'],  exp_canvas_right, delta=1)
        self.assertAlmostEqual(cab['y'] + cab['depth'],  exp_canvas_bot,   delta=1)

    def test_wtesp47_south_of_bp90(self):
        """
        WTESP-47 (652×740×20, DXF rotation 90) sits flush on the south face of
        BP90 (rotation 90). Expected DXF bbox: x 9078–9730, y 3680–3700.
        """
        # Panel: DXF rotation 90, W=20 (thickness in global-Y), D=652 (span in global-X)
        panel_c = {
            'code': 'WTESP', 'blockName': 'WTESP-47',
            'category': 'accessories', 'subtype': 'Side Panel',
            'panel': True, 'panelKind': 'side_panel',
            'W': 20, 'H': 740, 'D': 652, 'z0': 0,
            'cx': 9404, 'cy': 3690, 'rotation': 90,
        }
        # Adjacent cabinet (BP90): DXF rotation 90, south DXF edge at y=3700
        # _dxf_bbox(adj_c, rot=90) = (cx−D/2, cy−W/2, cx+D/2, cy+W/2)
        # → south edge = adj_cy − adj_W/2 = 3700  →  adj_cy = 4150
        adj_c = {
            'code': 'BP90', 'blockName': 'BP90-1',
            'category': 'corner', 'subtype': 'L-Shape',
            'W': 900, 'H': 740, 'D': 900, 'z0': 150,
            'cx': 9404, 'cy': 4150, 'rotation': 90,
            'corner': True,
        }
        panel_cab = self._build(panel_c)
        adj_cab   = self._build(adj_c)
        px, py, prot = self._snap(panel_c, panel_cab, adj_c, adj_cab)
        self._assert_footprint(panel_cab, px, py, prot, 9078, 3680, 9730, 3700)

    def test_wtesp70_south_of_bp90_elevated(self):
        """
        WTESP-70 (450×1580×20, DXF rotation 90, z=1470) also sits on the south
        face of BP90. Expected DXF bbox: x 9280–9730, y 3680–3700.
        """
        panel_c = {
            'code': 'WTESP', 'blockName': 'WTESP-70',
            'category': 'accessories', 'subtype': 'Side Panel',
            'panel': True, 'panelKind': 'side_panel',
            'W': 20, 'H': 1580, 'D': 450, 'z0': 1470,
            'cx': 9505, 'cy': 3690, 'rotation': 90,
        }
        adj_c = {
            'code': 'BP90', 'blockName': 'BP90-1',
            'category': 'corner', 'subtype': 'L-Shape',
            'W': 900, 'H': 740, 'D': 900, 'z0': 150,
            'cx': 9404, 'cy': 4150, 'rotation': 90,
            'corner': True,
        }
        panel_cab = self._build(panel_c)
        adj_cab   = self._build(adj_c)
        px, py, prot = self._snap(panel_c, panel_cab, adj_c, adj_cab)
        self._assert_footprint(panel_cab, px, py, prot, 9280, 3680, 9730, 3700)

    def test_wtesp79_right_of_wallb_cabinet(self):
        """
        WTESP-79 (750×2420×20, DXF rotation 0) abuts the right edge of a wall-B
        cabinet. Expected DXF bbox: x 8140–8160, y 2517–3267.
        """
        # Panel: DXF rotation 0, W=20, D=750 → build gives rotation=180, width=20, depth=750
        panel_c = {
            'code': 'WTESP', 'blockName': 'WTESP-79',
            'category': 'accessories', 'subtype': 'Side Panel',
            'panel': True, 'panelKind': 'side_panel',
            'W': 20, 'H': 2420, 'D': 750, 'z0': 0,
            'cx': 8150, 'cy': 2892, 'rotation': 0,
        }
        # Adjacent cabinet: DXF rotation 0, right DXF edge at x=8140
        # _dxf_bbox(adj_c, rot=0) right = adj_cx + adj_W/2 = 8140 → adj_cx = 7840
        adj_c = {
            'code': 'BC60', 'blockName': 'BC60-1',
            'category': 'base', 'subtype': 'Standard',
            'W': 600, 'H': 740, 'D': 580, 'z0': 150,
            'cx': 7840, 'cy': 2892, 'rotation': 0,
        }
        panel_cab = self._build(panel_c)
        adj_cab   = self._build(adj_c)
        px, py, prot = self._snap(panel_c, panel_cab, adj_c, adj_cab)
        self._assert_footprint(panel_cab, px, py, prot, 8140, 2517, 8160, 3267)
