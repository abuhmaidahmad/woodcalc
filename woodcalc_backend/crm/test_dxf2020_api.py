from crm.models import ImportJob, Room
from crm.test_room_lock import RoomLockTestBase
from inventory.test_designer_agent_heights import DEMADERA
from tenants.models import CompanySettings

PAYLOAD = {
    'file_name': 'kitchen.dxf',
    'cabinets': [{'code': 'B60', 'blockName': 'B60-1', 'category': 'base', 'subtype': 'Standard',
                  'W': 600, 'H': 740, 'D': 580, 'z0': 130, 'cx': 300, 'cy': 300, 'rotation': 0}],
    'walls': [], 'openings': [], 'appliances': [], 'materials': {},
}


class Import2020ApiTests(RoomLockTestBase):
    def post(self, room):
        return self.api('owner').post(f'/api/crm/rooms/{room.id}/import-2020/', PAYLOAD, format='json')

    def test_import_uses_the_company_height_standard_and_is_logged(self):
        company = self.project.client.tenant
        settings, _ = CompanySettings.objects.get_or_create(company=company)
        settings.flags = {**(settings.flags or {}), 'height_standards': [DEMADERA], 'default_height_standard': 'demadera'}
        settings.save()
        room = Room.objects.create(project=self.project, name='Imported')
        res = self.post(room)
        self.assertEqual(res.status_code, 200, res.content)
        data = res.data['planner_data']
        self.assertEqual(data['baseHeight'], 740)
        self.assertEqual(data['cabinets'][0]['heightStandardId'], 'demadera')
        self.assertEqual(ImportJob.objects.filter(room=room, tenant=company).count(), 1)
        self.assertTrue(room.change_logs.exists())

    def test_locked_room_is_refused(self):
        room = Room.objects.create(project=self.project, name='Locked', planner_data={'cabinets': []})
        self.lock(room)
        self.assertIn(self.post(room).status_code, (400, 403, 409, 423))
        self.assertFalse(ImportJob.objects.filter(room=room).exists())
