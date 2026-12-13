import json
from pathlib import Path

from django.test import SimpleTestCase

from crm.models import Room
from crm.test_room_lock import CABINET, RoomLockTestBase

from .geometry import OutlineError
from .panel_overrides import clean_panel_overrides, clean_planner_overrides

CASES = json.loads((Path(__file__).parent / 'outline_cases' / 'panel_override_cases.json').read_text())
GOOD = next(c for c in CASES if c['name'] == 'rounded_corner_side')
BAD = next(c for c in CASES if c['name'] == 'outline_too_small')


class PanelOverrideCaseTests(SimpleTestCase):
    def test_shared_cases(self):
        for case in CASES:
            with self.subTest(case['name']):
                if 'error' in case:
                    with self.assertRaises(OutlineError) as ctx:
                        clean_panel_overrides(case['input'])
                    self.assertEqual(ctx.exception.as_dict(), case['error'])
                else:
                    self.assertEqual(json.loads(json.dumps(clean_panel_overrides(case['input']))), case['expected'])

    def test_cleaning_is_stable(self):
        for case in CASES:
            if 'expected' in case:
                with self.subTest(case['name']):
                    self.assertEqual(json.loads(json.dumps(clean_panel_overrides(case['expected']))), case['expected'])

    def test_units_without_overrides_are_untouched(self):
        data = {'cabinets': [dict(CABINET)], 'walls': [{'id': 'w1'}]}
        before = json.dumps(data, sort_keys=False)
        self.assertEqual(json.dumps(clean_planner_overrides(data)), before)

    def test_closet_units_and_wardrobe_design_are_checked(self):
        for data in ({'kind': 'wardrobe', 'design': {'panelOverrides': BAD['input']}},
                     {'kind': 'wardrobe', 'design': {'mode': 'closet', 'closet': {'units': [{'id': 'u1', 'panelOverrides': BAD['input']}]}}}):
            with self.assertRaises(OutlineError):
                clean_planner_overrides(data)

    def test_error_names_the_unit(self):
        with self.assertRaises(OutlineError) as ctx:
            clean_planner_overrides({'cabinets': [{'id': 1}, {'id': 2, 'panelOverrides': BAD['input']}]})
        self.assertEqual(ctx.exception.detail['unit'], 'cabinets[1]')


class RoomPanelOverrideApiTests(RoomLockTestBase):
    def patch(self, cabinets):
        return self.api('owner').patch(f'/api/crm/rooms/{self.room.id}/', {'planner_data': {'cabinets': cabinets}}, format='json')

    def test_saves_cleaned_overrides(self):
        res = self.patch([{**CABINET, 'panelOverrides': GOOD['input']}])
        self.assertEqual(res.status_code, 200, res.content)
        self.room.refresh_from_db()
        self.assertEqual(self.room.planner_data['cabinets'][0]['panelOverrides'], GOOD['expected'])

    def test_rejects_an_edit_that_does_not_fit(self):
        res = self.patch([{**CABINET, 'panelOverrides': BAD['input']}])
        self.assertEqual(res.status_code, 400)
        body = res.json()['planner_data']
        self.assertEqual(body['code'], 'bad_override')
        self.assertEqual(body['role'], 'side-left')
        self.room.refresh_from_db()
        self.assertNotIn('panelOverrides', self.room.planner_data['cabinets'][0])

    def test_plain_cabinets_are_saved_as_sent(self):
        res = self.patch([dict(CABINET)])
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(Room.objects.get(pk=self.room.pk).planner_data, {'cabinets': [CABINET]})


class ModuleEFixtureTests(SimpleTestCase):
    def test_acceptance_room_is_valid_and_already_clean(self):
        fixture = json.loads((Path(__file__).parent / 'outline_cases' / 'module_e_acceptance.json').read_text())
        data = json.loads(json.dumps(fixture['room']['planner_data']))
        self.assertEqual(json.loads(json.dumps(clean_planner_overrides(data))), fixture['room']['planner_data'])


class ModuleE2FixtureTests(SimpleTestCase):
    def setUp(self):
        self.fixture = json.loads((Path(__file__).parent / 'outline_cases' / 'module_e2_acceptance.json').read_text())

    def test_preset_room_is_valid_and_already_clean(self):
        for key in ('room', 'plain'):
            with self.subTest(key):
                data = json.loads(json.dumps(self.fixture[key]['planner_data']))
                self.assertEqual(json.loads(json.dumps(clean_planner_overrides(data))), self.fixture[key]['planner_data'])

    def test_job_snapshot_keeps_floating_and_leaves_standing_units_alone(self):
        from types import SimpleNamespace

        from field_ops.snapshot import HARDWARE_KEYS, build_design_snapshot

        def snap(key):
            room = SimpleNamespace(id=1, name='Kitchen', room_type='kitchen', revision_number=1, planner_data=self.fixture[key]['planner_data'])
            return {c['id']: c for c in build_design_snapshot(room)['cabinets']}

        now, plain = snap('room'), snap('plain')
        self.assertEqual((now[201]['floating'], now[201]['elevation']), (True, 150))
        self.assertEqual((now[202]['floating'], now[202]['elevation'], now[202]['ledStripUnder']), (True, 300, True))
        for cab in plain.values():
            self.assertNotIn('floating', cab)
            self.assertNotIn('elevation', cab)
        self.assertEqual(now[203], plain[203])
        self.assertIn('hanging_brackets', HARDWARE_KEYS)
