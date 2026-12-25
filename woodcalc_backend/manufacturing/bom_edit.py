"""Factory edits to a Quick Order work order's frozen cut list (bom_pieces).

Each edit is one of:
  change  {ids, changes: {length?, width?, thickness?, sku?}}  -- the same change to every listed piece
  add     {copy_of, count}                                     -- more of an existing piece (qty up)
  add     {piece: {name, length, width, thickness, sku?, kind?}} -- a new piece
  remove  {ids}                                                -- pieces taken out (qty down)

The cost of the pieces before and after is worked out by the same engine that
priced the order (crm.quick_order_engine.bom_costs); the difference moves the
order's current_cost. The locked price never changes. Every edit is written to
BomEditLog.
"""
import copy
from decimal import Decimal

from django.db import transaction
from rest_framework.exceptions import ValidationError

from crm.models import QuickOrder
from crm.quick_order_engine import bom_costs, engine_inputs
from inventory.models import Material

from .models import BomEditLog, WorkOrder

MAX_MM = 6000
MAX_THICKNESS_MM = 100
MAX_ADD = 100
EDITABLE_STATUSES = ('NEW', 'IN_PROGRESS')
KINDS = ('carcass', 'front', 'back', 'drawer')


def _dimension(value, field, upper):
    try:
        n = float(value)
    except (TypeError, ValueError):
        raise ValidationError({field: 'Must be a number.'})
    if not 0 < n <= upper:
        raise ValidationError({field: f'Must be more than 0 and at most {upper}.'})
    return round(n, 1)


def _material(company, sku):
    if sku in (None, ''):
        return None
    mat = Material.objects.filter(tenant=company, sku=sku).first()
    if mat is None:
        raise ValidationError({'sku': 'Material not found.'})
    return mat


def _new_id(work_order, pieces):
    taken = {p.get('id') for p in pieces}
    n = 1
    while f'{work_order.order_number}-R0-ADD-{n}' in taken:
        n += 1
    return f'{work_order.order_number}-R0-ADD-{n}'


def _apply(work_order, pieces, data):
    """(action, before, after, new_pieces): before/after are the pieces the edit
    touched, as they were and as they are now."""
    company = work_order.tenant
    action = data.get('action')
    by_id = {p.get('id'): p for p in pieces}

    if action in ('change', 'remove'):
        ids = data.get('ids')
        if not isinstance(ids, list) or not ids or any(i not in by_id for i in ids):
            raise ValidationError({'ids': 'Pick pieces from this work order.'})
        before = [copy.deepcopy(by_id[i]) for i in ids]
        if action == 'remove':
            gone = set(ids)
            return action, before, [], [p for p in pieces if p.get('id') not in gone]
        changes = data.get('changes') or {}
        update = {}
        for field, upper in (('length', MAX_MM), ('width', MAX_MM), ('thickness', MAX_THICKNESS_MM)):
            if field in changes:
                update[field] = _dimension(changes[field], field, upper)
        if 'sku' in changes:
            mat = _material(company, changes['sku'])
            update['sku'] = mat.sku if mat else None
            if mat:
                update['materialName'] = mat.name
        if not update:
            raise ValidationError({'changes': 'Nothing to change.'})
        resized = any(f in update for f in ('length', 'width', 'thickness'))
        after = []
        for i in ids:
            p = {**by_id[i], **update, 'edited': True}
            if resized:
                # The machining was drawn for the old size, so the DXF falls back
                # to the plain outline at the new size.
                p['part'] = None
            by_id[i] = p
            after.append(copy.deepcopy(p))
        return action, before, after, [by_id.get(p.get('id'), p) for p in pieces]

    if action == 'add':
        if data.get('copy_of') is not None:
            source = by_id.get(data['copy_of'])
            if source is None:
                raise ValidationError({'copy_of': 'Pick a piece from this work order.'})
            try:
                count = int(data.get('count', 1))
            except (TypeError, ValueError):
                count = 0
            if not 1 <= count <= MAX_ADD:
                raise ValidationError({'count': f'Between 1 and {MAX_ADD}.'})
            added, out = [], list(pieces)
            for _ in range(count):
                p = {**copy.deepcopy(source), 'id': _new_id(work_order, out), 'edited': True}
                out.append(p)
                added.append(p)
            return action, [], copy.deepcopy(added), out
        spec = data.get('piece') or {}
        name = str(spec.get('name') or '').strip()[:100]
        if not name:
            raise ValidationError({'name': 'Give the piece a name.'})
        mat = _material(company, spec.get('sku'))
        kind = spec.get('kind') if spec.get('kind') in KINDS else 'carcass'
        piece = {
            'id': _new_id(work_order, pieces), 'code': 'ADD', 'name': name, 'label': name, 'cabinet': 'Factory',
            'badge': 'XX', 'cabinetId': None, 'length': _dimension(spec.get('length'), 'length', MAX_MM),
            'width': _dimension(spec.get('width'), 'width', MAX_MM),
            'thickness': _dimension(spec.get('thickness', 18), 'thickness', MAX_THICKNESS_MM),
            'kind': kind, 'sku': mat.sku if mat else None, 'materialName': mat.name if mat else name,
            'grainLocked': False, 'edgeBanding': {'T': 'None', 'B': 'None', 'L': 'None', 'R': 'None'},
            'part': None, 'errors': [], 'edited': True,
        }
        return action, [], [copy.deepcopy(piece)], [*pieces, piece]

    raise ValidationError({'action': 'Use change, add or remove.'})


def edit_bom(work_order_id, data, user):
    """Applies one edit; returns (work_order, quick_order, log)."""
    with transaction.atomic():
        work_order = WorkOrder.objects.select_for_update().select_related('tenant').get(pk=work_order_id)
        if work_order.source != 'quick_order':
            raise ValidationError({'detail': 'Only a Quick Order work order has an editable cut list.'})
        if work_order.status not in EDITABLE_STATUSES:
            raise ValidationError({'detail': 'This work order is closed.'})
        order = QuickOrder.objects.select_for_update().filter(work_order=work_order).first()
        if order is None:
            raise ValidationError({'detail': 'This work order has no Quick Order.'})
        action, before, after, pieces = _apply(work_order, list(work_order.bom_pieces or []), data)
        cost_before, cost_after = bom_costs([before, after], engine_inputs(work_order.tenant), order.rates)
        delta = (Decimal(str(cost_after)) - Decimal(str(cost_before))).quantize(Decimal('0.01'))
        work_order.bom_pieces = pieces
        work_order.save(update_fields=['bom_pieces'])
        order.current_cost = (order.current_cost or Decimal('0')) + delta
        order.save(update_fields=['current_cost', 'updated_at'])
        log = BomEditLog.objects.create(work_order=work_order, user=user, action=action,
                                        before=before, after=after, cost_delta=delta)
    return work_order, order, log


def job_bom_changed(job):
    """Whether the work order's cut list was edited after this cutting job was
    made, so the job's parts are out of date. Annotated querysets can pass
    last_bom_edit to save a query."""
    if job.work_order.source != 'quick_order':
        return False
    last = getattr(job, 'last_bom_edit', None)
    if last is None and not hasattr(job, 'last_bom_edit'):
        last = (BomEditLog.objects.filter(work_order_id=job.work_order_id)
                .order_by('-timestamp').values_list('timestamp', flat=True).first())
    return last is not None and last > job.created_at
