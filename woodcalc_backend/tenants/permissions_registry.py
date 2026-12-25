PERMISSIONS = [
    {"code": "team.manage_members", "label": "Manage team members & permissions"},
    {"code": "hr.view_employees", "label": "View employee directory"},
    {"code": "hr.manage_employees", "label": "Add/edit/deactivate employees"},
    {"code": "hr.view_salary", "label": "View salary & payroll data"},
    {"code": "hr.edit_salary", "label": "Edit salary & run payroll"},
    {"code": "hr.manage_attendance", "label": "Record/edit attendance"},
    {"code": "hr.manage_leave", "label": "Approve/reject leave requests"},
    {"code": "hr.approve_payroll", "label": "Approve & lock payroll runs"},
    {"code": "hr.manage_settings", "label": "Edit payroll settings, allowance & piece rates"},
    {"code": "hr.manage_advances", "label": "Approve salary advances & loans"},
    {"code": "field_ops.manage", "label": "Manage installations & field crews"},
    {"code": "sales.view_costs", "label": "See costs, margins and rates on sales orders"},
    {"code": "production.edit_bom", "label": "Edit Quick Order cut lists in the factory"},
]

PERMISSION_CODES = {p["code"] for p in PERMISSIONS}
