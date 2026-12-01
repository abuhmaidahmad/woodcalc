from decimal import Decimal

from django.db import migrations

SEED_PLANS = [
    {
        "code": "starter", "sort_order": 1, "name_en": "Design", "name_ar": "التصميم",
        "description_en": "Kitchen & closet planner, 3D, BOM, proposals, contracts and CRM.",
        "description_ar": "مخطط المطابخ والخزائن، العرض ثلاثي الأبعاد، جدول الكميات، عروض الأسعار، العقود وإدارة العملاء.",
        "annual_price_jod": Decimal("350.00"), "annual_price_usd": Decimal("590.00"), "included_users": 2,
        "extra_user_price_jod": Decimal("80.00"), "extra_user_price_usd": Decimal("115.00"),
        "features": ["planner", "closets", "bom", "proposals", "contracts", "crm", "share_view"],
    },
    {
        "code": "pro", "sort_order": 2, "name_en": "Production", "name_ar": "الإنتاج",
        "description_en": "Everything in Design plus production, cutting optimizer, inventory, purchasing, edge banding and installer logins.",
        "description_ar": "كل ما في باقة التصميم بالإضافة إلى الإنتاج، تحسين القص، المخزون، المشتريات، القشط وحسابات الفنيين.",
        "annual_price_jod": Decimal("750.00"), "annual_price_usd": Decimal("1290.00"), "included_users": 5,
        "extra_user_price_jod": Decimal("80.00"), "extra_user_price_usd": Decimal("115.00"),
        "features": ["planner", "closets", "bom", "proposals", "contracts", "crm", "share_view",
                     "production_board", "cutting_optimizer", "inventory", "purchasing", "edge_banding",
                     "installer_logins"],
    },
    {
        "code": "enterprise", "sort_order": 3, "name_en": "Factory", "name_ar": "المصنع",
        "description_en": "Everything in Production plus HR & payroll, auditor and revision controls, custom cabinet standard, CNC export and priority support.",
        "description_ar": "كل ما في باقة الإنتاج بالإضافة إلى الموارد البشرية والرواتب، صلاحيات المدقق والمراجعات، معيار التصنيع الخاص، ملفات CNC ودعم أولوية.",
        "annual_price_jod": Decimal("1500.00"), "annual_price_usd": Decimal("2490.00"), "included_users": 15,
        "extra_user_price_jod": Decimal("80.00"), "extra_user_price_usd": Decimal("115.00"),
        "features": ["planner", "closets", "bom", "proposals", "contracts", "crm", "share_view",
                     "production_board", "cutting_optimizer", "inventory", "purchasing", "edge_banding",
                     "installer_logins", "hr_payroll", "auditor_revisions", "custom_cabinet_standard",
                     "cnc_export", "priority_support"],
    },
]


def seed(apps, schema_editor):
    BillingSettings = apps.get_model("billing", "BillingSettings")
    Plan = apps.get_model("billing", "Plan")
    if not BillingSettings.objects.filter(pk=1).exists():
        BillingSettings.objects.create(pk=1)
    for data in SEED_PLANS:
        if not Plan.objects.filter(code=data["code"]).exists():
            Plan.objects.create(**data)


class Migration(migrations.Migration):

    dependencies = [
        ('billing', '0002_configurable_pricing'),
    ]

    operations = [
        migrations.RunPython(seed, migrations.RunPython.noop),
    ]
