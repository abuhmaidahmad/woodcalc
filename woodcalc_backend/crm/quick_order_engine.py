"""Runs the planner's own pricing engine on the server, for Quick Order.

The engine is the browser's JavaScript (formula engine + pricingEngine.js +
the Quick Order adapter), bundled into crm/engine/quick_order_engine.mjs by
`npm run build:engine` in woodcalc_frontend and run here with Node. The browser
and the server feed it the same inputs: engine_inputs() is also what the editor
loads from GET /api/crm/quick-orders/engine-inputs/.
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

from django.conf import settings

from inventory.models import Accessory, DrawerSystem, Material
from inventory.serializers import AccessorySerializer, DrawerSystemSerializer, MaterialSerializer
from tenants.models import CompanySettings

ENGINE_PATH = Path(__file__).resolve().parent / 'engine' / 'quick_order_engine.mjs'
ENGINE_TIMEOUT_S = 60
VERSION_PATH = ENGINE_PATH.with_name('quick_order_engine.version.json')


def engine_version():
    """The hash `npm run build:engine` stamped on the bundle (None if missing).
    The browser sends the version it was built with; a different one means the
    app was updated since that page loaded."""
    try:
        return json.loads(VERSION_PATH.read_text()).get('version')
    except (OSError, ValueError):
        return None


class EngineError(RuntimeError):
    """The engine could not run (no Node, a crash, a timeout)."""


def node_binary():
    return getattr(settings, 'QUICK_ORDER_NODE', None) or os.environ.get('QUICK_ORDER_NODE') or shutil.which('node')


def run_engine(payload):
    node = node_binary()
    if not node:
        raise EngineError('Node.js is not installed on the server, so the order cannot be priced.')
    if not ENGINE_PATH.exists():
        raise EngineError('The pricing engine bundle is missing (run npm run build:engine).')
    try:
        proc = subprocess.run([node, str(ENGINE_PATH)], input=json.dumps(payload, default=str),
                              capture_output=True, text=True, timeout=ENGINE_TIMEOUT_S)
    except subprocess.TimeoutExpired as e:
        raise EngineError('The pricing engine timed out.') from e
    try:
        out = json.loads(proc.stdout or '{}')
    except json.JSONDecodeError as e:
        raise EngineError(f'The pricing engine returned no result: {proc.stderr[-500:]}') from e
    if proc.returncode != 0 or 'error' in out:
        raise EngineError(out.get('error') or proc.stderr[-500:] or 'The pricing engine failed.')
    return out


def engine_inputs(company, request=None):
    """Everything the engine needs about the company, in the API's own shapes:
    the same lists the material, drawer system and accessory endpoints return
    (active ones, in the same order) and the company's settings flags as
    GET /api/tenants/settings/ gives them (without cost defaults). With a
    request, image URLs are absolute (for the editor's swatches); prices and
    sizes are the same either way."""
    from tenants.views import _settings_payload  # avoid an import cycle at load time

    settings_row, _ = CompanySettings.objects.get_or_create(company=company)
    ctx = {'request': request} if request is not None else {}
    return {
        'materials': MaterialSerializer(Material.objects.filter(tenant=company).order_by('sku', 'id'), many=True, context=ctx).data,
        'drawer_systems': DrawerSystemSerializer(DrawerSystem.objects.filter(tenant=company, is_active=True).order_by('id'),
                                                 many=True, context=ctx).data,
        'accessories': AccessorySerializer(Accessory.objects.filter(tenant=company, is_active=True).order_by('id'),
                                           many=True, context=ctx).data,
        # The order carries its own rates and margin; the company's cost
        # defaults are never sent (this goes to every user of the editor).
        'flags': {k: v for k, v in _settings_payload(company, settings_row).items() if k != 'proposal_defaults'},
    }


def quote(order_data, inputs, wo_number=None):
    """{issues, price, vat, cost, lines, cabinetCount, pieces?} for an order in
    the API's shape (QuickOrderSerializer data)."""
    return run_engine({'op': 'quote', 'order': order_data, 'inputs': inputs, 'wo_number': wo_number})


def bom_costs(piece_sets, inputs, rates):
    """Cost (boards + overhead) of each list of BOM pieces at the order's rates."""
    return run_engine({'op': 'bom_cost', 'sets': piece_sets, 'inputs': inputs, 'rates': rates or {}})['costs']
