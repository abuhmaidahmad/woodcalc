from django.test import SimpleTestCase

from crm.dxf2020_importer import (_find_adjacent_cabinet, _snap_panel, build_cabinet, drawer_zone_preset,
                                  dxf_summary_to_planner_data)
from crm.layout_import import SCALE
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


class FaceWallTests(SimpleTestCase):
    PAYLOAD = {
        'file_name': 't.dxf',
        'walls': [{'id': 'A', 'from': [0, 4050], 'to': [4100, 4050], 'thickness': 100},
                  {'id': 'C', 'from': [4050, 0], 'to': [4050, 4100], 'thickness': 100}],
        'wallSegments': [{'from': [0, 4000], 'to': [4000, 4000], 'thickness': 100, 'out': [0, 1]},
                         {'from': [4000, 4000], 'to': [4000, 0], 'thickness': 100, 'out': [1, 0]}],
        'cabinets': [{'code': 'B', 'blockName': 'B-1', 'category': 'base', 'subtype': 'Standard',
                      'W': 600, 'H': 740, 'D': 590, 'z0': 130, 'cx': 1300, 'cy': 3705, 'rotation': 180}],
        'openings': [{'openingType': 'window', 'code': 'W', 'W': 1000, 'H': 1500, 'sill': 910, 'cx': 1000, 'cy': 4040, 'wall': 'A'}],
        'appliances': [], 'plinth': {'height': 130}, 'materials': {}, 'ceilingHeight': 3270,
    }

    def convert(self, **changes):
        return dxf_summary_to_planner_data({**self.PAYLOAD, **changes}, STANDARD)[0]

    def test_walls_are_room_faces_the_planner_leaves_alone(self):
        data = self.convert()
        a, c = data['walls']
        self.assertNotIn('lengthMode', a)
        self.assertEqual((a['thickness'], a['thicknessSide'], c['thicknessSide']), (100, 'right', 'right'))
        self.assertEqual((a['x2'], a['y2']), (c['x1'], c['y1']))
        self.assertAlmostEqual(data['cabinets'][0]['y'], a['y1'] / SCALE, places=1)
        self.assertEqual(data['room']['ceilingHeight'], 3270)

    def test_walls_without_segments_use_the_side_away_from_the_cabinets(self):
        a = self.convert(wallSegments=None)['walls'][0]
        self.assertAlmostEqual(a['y1'], self.convert()['walls'][0]['y1'], places=2)
        self.assertEqual(a['thicknessSide'], 'right')

    def test_opening_sits_in_the_middle_of_its_wall(self):
        data = self.convert()
        el = data['elements'][0]
        self.assertEqual((el['wallIndex'], el['wallThickness'], el['elevation']), (0, 100, 910))
        self.assertAlmostEqual(el['y'], data['walls'][0]['y1'] / SCALE - 50, places=1)

    def test_cladding_is_listed_not_imported(self):
        panel = {'code': 'WTESP', 'blockName': 'WTESP-1', 'panel': True, 'panelKind': 'cladding', 'category': 'accessories',
                 'subtype': 'Side Panel', 'W': 1580, 'H': 1800, 'D': 20, 'z0': 1470, 'cx': 1000, 'cy': 3990, 'rotation': 0}
        data, _, warnings = dxf_summary_to_planner_data(
            {**self.PAYLOAD, 'cabinets': self.PAYLOAD['cabinets'] + [panel]}, STANDARD)
        self.assertEqual(len(data['cabinets']), 1)
        self.assertTrue(any('cladding' in w for w in warnings))


class DrawerZoneTests(SimpleTestCase):
    def zones(self, count, heights, kind='drawer'):
        preset = drawer_zone_preset({'H': 740, 'drawerCount': count, 'frontSizes': [{'H': h, 'kind': kind} for h in heights]})
        return preset and [z['h'] for z in preset['zones']]

    def test_merged_boxes_become_two_small_and_one_deep(self):
        self.assertEqual(self.zones(3, [360, 170, 180], 'door'), [185, 185, 370])

    def test_two_deep_drawers(self):
        self.assertEqual(self.zones(2, [358, 370]), [370, 370])

    def test_unknown_stack_is_left_to_the_planner(self):
        self.assertIsNone(self.zones(3, [240, 240, 240]))
        self.assertIsNone(self.zones(5, [140] * 5))


class SpecialUnitTests(SimpleTestCase):
    def build(self, **changes):
        return build_cabinet(_base_payload(**changes), 0, 0, 5000, {}, STANDARD, 1)

    def test_oven_tower_keeps_the_2020_oven_height(self):
        fronts = [{'H': 737, 'kind': 'door'}, {'H': 161, 'kind': 'fixed'}]
        cab = self.build(category='tall', subtype='Oven Tower', H=1500, frontSizes=fronts)
        self.assertEqual(cab['baseHeight'], 740)
        too_low = self.build(category='tall', subtype='Oven Tower', H=1200, frontSizes=fronts)
        self.assertEqual(too_low['baseHeight'], STANDARD['base_height_mm'])

    def test_sink_kind(self):
        self.assertEqual(self.build(subtype='Sink')['sinkKind'], 'single')
        self.assertEqual(self.build(subtype='Sink', sinkKind='double')['sinkKind'], 'double')
        self.assertNotIn('sinkKind', self.build())

    def test_shelf_count_comes_from_2020(self):
        self.assertEqual(self.build(category='wall', subtype='Glass Door', shelfCount=3)['shelfCount'], 3)
        self.assertEqual(self.build(category='wall', shelfCount=0)['shelfCount'], 0)
        self.assertNotIn('shelfCount', self.build(subtype='Sink', shelfCount=2))
