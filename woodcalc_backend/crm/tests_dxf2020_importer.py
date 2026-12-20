from django.test import SimpleTestCase

from crm.dxf2020_importer import build_cabinet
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
