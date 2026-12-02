from types import SimpleNamespace

from django.test import SimpleTestCase

from field_ops.snapshot import build_design_snapshot


def room(planner_data):
    return SimpleNamespace(id=1, name='Kitchen', room_type='kitchen', revision_number=1, planner_data=planner_data)


class SkirtingHeightSnapshotTests(SimpleTestCase):
    def test_stamped_skirting_height(self):
        cab = {'id': 1, 'category': 'base', 'baseHeight': 740, 'skirtingHeight': 130, 'tallHeight': 2420, 'heightStandardId': 'demadera'}
        snap = build_design_snapshot(room({'baseHeight': 740, 'projectDefaults': {'skirtingHeight': 130}, 'cabinets': [cab]}))
        self.assertEqual((snap['base_height_mm'], snap['skirting_height_mm']), (740, 130))
        self.assertEqual(snap['cabinets'][0]['skirtingHeight'], 130)

    def test_rooms_saved_before_height_standards(self):
        self.assertEqual(build_design_snapshot(room({'baseHeight': 720}))['skirting_height_mm'], 150)
        self.assertEqual(build_design_snapshot(room({'baseHeight': 800}))['skirting_height_mm'], 80)
        self.assertIsNone(build_design_snapshot(room({}))['skirting_height_mm'])
        snap = build_design_snapshot(room({'baseHeight': 720, 'cabinets': [{'id': 1, 'baseHeight': 720}]}))
        self.assertNotIn('skirtingHeight', snap['cabinets'][0])
