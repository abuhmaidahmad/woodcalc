from django.test import RequestFactory, SimpleTestCase, TestCase

from inventory.ai_views import build_system_prompt, request_height_standard
from tenants.height_standards import BUILTIN_HEIGHT_STANDARDS
from tenants.models import Company, CompanySettings

DEMADERA = {
    'id': 'demadera', 'name': 'Demadera 740',
    'base_height_mm': 740, 'skirting_height_mm': 130, 'tall_height_mm': 2420,
    'wall_heights_mm': [360, 540, 720, 1080, 1260], 'default_wall_height_mm': 1080,
    'wall_mount': 'top_line', 'wall_top_mm': 2550,
    'drawer_small_mm': 185, 'drawer_big_mm': 370,
}


class DesignerAgentPromptTests(SimpleTestCase):
    def test_prompt_gives_the_company_heights(self):
        prompt = build_system_prompt(DEMADERA)
        self.assertNotIn('720 or 800', prompt)
        self.assertIn('height 740mm on 130mm legs/skirting (carcass top at 870mm)', prompt)
        self.assertIn('heights 360, 540, 720, 1080, 1260 (standard 1080)', prompt)
        self.assertIn('tops on one line 2550mm above the floor', prompt)
        self.assertIn('1080 -> elevation 1470', prompt)
        self.assertIn('Tall units: height 2420mm (top at 2550mm)', prompt)
        self.assertIn('~2420mm tall', prompt)

    def test_builtin_prompt(self):
        prompt = build_system_prompt(BUILTIN_HEIGHT_STANDARDS[0])
        self.assertIn('height 720mm on 150mm legs/skirting', prompt)
        self.assertIn('bottom 1470mm above the floor', prompt)


class DesignerAgentHeightSourceTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name='D', slug='d')
        CompanySettings.objects.update_or_create(company=self.company, defaults={'flags': {
            'height_standards': [DEMADERA], 'default_height_standard': 'demadera'}})

    def request(self, data):
        req = RequestFactory().post('/x/')
        req.data = data
        req.company = self.company
        return req

    def test_company_default_when_the_room_sent_none(self):
        self.assertEqual(request_height_standard(self.request({}))['id'], 'demadera')

    def test_room_standard_when_valid(self):
        std = request_height_standard(self.request({'height_standard': BUILTIN_HEIGHT_STANDARDS[1]}))
        self.assertEqual(std['id'], 'h800')

    def test_invalid_room_standard_falls_back(self):
        bad = {**DEMADERA, 'id': 'x', 'base_height_mm': 5}
        self.assertEqual(request_height_standard(self.request({'height_standard': bad}))['id'], 'demadera')

    def test_company_without_standards_gets_h720(self):
        CompanySettings.objects.filter(company=self.company).update(flags={})
        self.assertEqual(request_height_standard(self.request({}))['id'], 'h720')
