import uuid

from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.viewsets import ModelViewSet
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied, ValidationError
from tenants.mixins import TenantScopedMixin
from tenants.permissions import HasActiveCompany
from tenants.utils import get_company_by_slug
from .client_deletion import delete_check as client_delete_check
from .changelog import log_room_action, log_room_edit, snapshot
from .locking import RoomNotLocked
from .numbering import freeze_badges
from .construction_snapshot import missing_size_warnings, snapshot_changes
from furniture.copying import copy_room_designs
from library.share import share_placed_models
from .construction_snapshot import snapshot as construction_snapshot
from .wardrobe_share import public_design, public_standard, share_finishes
from .revisions import (OPEN_STATUSES, recompute_project_total, retire_earlier_work_orders, revision_chain,
                        started_work_orders)
from .models import PaymentTransaction, Client, Lead, Quotation, QuotationItem, Project, Room, Payment, RoomChangeLog, ImportJob
from .serializers import (
    PaymentTransactionSerializer,
    ClientSerializer, ClientDetailSerializer,
    LeadSerializer, QuotationSerializer, QuotationItemSerializer,
    ProjectSerializer, ProjectListSerializer, RoomSerializer, RoomLiteSerializer, PaymentSerializer,
    RoomChangeLogSerializer, ImportJobSerializer,
)
from .dxf2020_importer import dxf_summary_to_planner_data


def freeze_on_lock(room, fresh):
    """What a room being locked keeps from then on: its construction settings
    (crm/construction_snapshot.py) and each cabinet's badge number
    (crm/numbering.py). fresh: the room is being confirmed from unlocked
    (first time or again), so it takes a new snapshot of the company settings
    and drawer catalog; otherwise (approving a submitted revision) it keeps
    the snapshot it was submitted with. Returns what the new snapshot changed
    versus the room's previous one."""
    company = room.project.client.tenant
    changes = []
    if fresh or room.construction_settings is None:
        new = construction_snapshot(company, room.planner_data)
        changes = snapshot_changes(room.construction_settings, new)
        room.construction_settings = new
    room.planner_data, _ = freeze_badges(room.planner_data)
    return changes


@api_view(['POST'])
@permission_classes([AllowAny])
def public_lead_capture(request):
    """Lets an anonymous guest on the public Kitchen Planner (/browse/:companySlug)
    submit their contact info + in-progress design as a Lead for that manufacturer's
    sales team, with no account required."""
    company = get_company_by_slug(request.data.get('company'))
    if company is None:
        return Response({'detail': 'Unknown company.'}, status=status.HTTP_400_BAD_REQUEST)

    name = (request.data.get('name') or '').strip()
    if not name:
        return Response({'detail': 'Name is required.'}, status=status.HTTP_400_BAD_REQUEST)

    lead = Lead.objects.create(
        tenant=company,
        name=name,
        email=request.data.get('email', ''),
        phone=request.data.get('phone', ''),
        source='kitchen_planner_guest',
        design_snapshot=request.data.get('design_snapshot') or {},
        design_total=request.data.get('design_total') or None,
    )
    return Response({'id': lead.id}, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_room_share_view(request, token):
    """Read-only, unauthenticated lookup for a room's "Share 3D View" link
    (/view/:token). Keyed on the random share_token rather than the room's
    sequential id so a customer link can't be used to guess at other rooms.
    Returns only what the 3D viewer needs — never the full authenticated
    Room payload (no notes, no project/client linkage)."""
    room = Room.objects.select_related('project__client__tenant').filter(share_token=token).first()
    if room is None:
        return Response({'detail': 'Link not found or no longer shared.'}, status=status.HTTP_404_NOT_FOUND)

    data = room.planner_data or {}
    if isinstance(data, dict) and data.get('kind') == 'wardrobe':
        tenant = room.project.client.tenant
        design = data.get('design')
        return Response({
            'name': room.name,
            'room_type': room.room_type,
            'kind': 'wardrobe',
            'company_name': tenant.name,
            'company_slug': tenant.slug,
            'design': public_design(design),
            'standard': public_standard(data.get('standard')),
            'frontColor': data.get('frontColor'),
            'finishes': share_finishes(design, tenant, request),
        })
    placed = {'placedModels': share_placed_models(data['placedModels'])} if data.get('placedModels') else {}
    return Response({
        'name': room.name,
        'room_type': room.room_type,
        'company_slug': room.project.client.tenant.slug,
        'room': data.get('room'),
        'walls': data.get('walls', []),
        'stairs': data.get('stairs', []),
        'elements': data.get('elements', []),
        'cabinets': data.get('cabinets', []),
        'countertopMat': data.get('countertopMat'),
        'countertopThickness': data.get('countertopThickness'),
        'backsplashSegments': data.get('backsplashSegments', []),
        'backsplashHeight': data.get('backsplashHeight'),
        'backsplashThickness': data.get('backsplashThickness'),
        **placed,
    })


CLIENT_STATUS_FILTERS = {
    'active': {'is_archived': False},
    'archived': {'is_archived': True},
    'all': {},
}
CLIENT_DELETE_ROLES = ('owner', 'admin')


def archive_client(client, user):
    client.is_archived = True
    client.archived_at = timezone.now()
    client.archived_by = user
    client.save(update_fields=['is_archived', 'archived_at', 'archived_by'])


def unarchive_client(client):
    client.is_archived = False
    client.archived_at = None
    client.archived_by = None
    client.save(update_fields=['is_archived', 'archived_at', 'archived_by'])


class ClientViewSet(TenantScopedMixin, ModelViewSet):
    """Customers. The list shows active clients by default (?status=active|
    archived|all) so archived ones drop out of every client picker; retrieve
    and the other detail actions still find archived clients so links keep
    working. Archive vs delete: docs/customer-archive-delete-spec.md.
    Auditors are refused every write here by HasActiveCompany."""
    queryset = Client.objects.select_related('archived_by').prefetch_related('projects__rooms').order_by('name')
    serializer_class = ClientSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany]

    def get_serializer_class(self):
        if self.action == 'retrieve':
            return ClientDetailSerializer
        return ClientSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == 'list':
            status_param = self.request.query_params.get('status') or 'active'
            if status_param not in CLIENT_STATUS_FILTERS:
                raise ValidationError({'status': 'Must be one of: active, archived, all.'})
            qs = qs.filter(**CLIENT_STATUS_FILTERS[status_param])
        return qs

    @action(detail=True, methods=['get'])
    def projects(self, request, pk=None):
        client = self.get_object()
        projects = client.projects.all().order_by('-created_at')
        serializer = ProjectListSerializer(projects, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=['post'])
    def archive(self, request, pk=None):
        client = self.get_object()
        if not client.is_archived:
            archive_client(client, request.user)
        return Response(ClientSerializer(client).data)

    @action(detail=True, methods=['post'])
    def unarchive(self, request, pk=None):
        client = self.get_object()
        if client.is_archived:
            unarchive_client(client)
        return Response(ClientSerializer(client).data)

    @action(detail=True, methods=['get'], url_path='delete-check')
    def delete_check(self, request, pk=None):
        return Response(client_delete_check(self.get_object()))

    def destroy(self, request, *args, **kwargs):
        require_role(request, *CLIENT_DELETE_ROLES)
        client = self.get_object()
        with transaction.atomic():
            check = client_delete_check(client)
            if not check['can_delete']:
                return Response(check, status=status.HTTP_409_CONFLICT)
            client.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=['post'])
    def bulk(self, request):
        """{action: archive|unarchive|delete, ids: [...]} → {ok: [ids], blocked:
        [{id, name, reason}]}. Runs per id: a client that can't be deleted (or
        isn't in this company) is reported and skipped, never failing the batch."""
        bulk_action = request.data.get('action')
        ids = request.data.get('ids')
        if bulk_action not in ('archive', 'unarchive', 'delete'):
            raise ValidationError({'action': 'Must be one of: archive, unarchive, delete.'})
        if not isinstance(ids, list) or not ids:
            raise ValidationError({'ids': 'A non-empty list of client ids is required.'})
        if bulk_action == 'delete':
            require_role(request, *CLIENT_DELETE_ROLES)

        clients = {c.id: c for c in super().get_queryset().filter(pk__in=[i for i in ids if str(i).isdigit()])}
        ok, blocked = [], []
        for raw_id in ids:
            client = clients.get(int(raw_id)) if str(raw_id).isdigit() else None
            if client is None:
                blocked.append({'id': raw_id, 'name': '', 'reason': 'Not found.', 'blocked_by': ['not_found']})
                continue
            client_id = client.id
            if bulk_action == 'archive':
                if not client.is_archived:
                    archive_client(client, request.user)
            elif bulk_action == 'unarchive':
                if client.is_archived:
                    unarchive_client(client)
            else:
                with transaction.atomic():
                    check = client_delete_check(client)
                    if not check['can_delete']:
                        blocked.append({'id': client.id, 'name': client.name, 'reason': check['reason'],
                                        'blocked_by': check['blocked_by'], 'counts': check['counts']})
                        continue
                    client.delete()
            ok.append(client_id)
        return Response({'ok': ok, 'blocked': blocked})


class LeadViewSet(TenantScopedMixin, ModelViewSet):
    queryset = Lead.objects.all().order_by('-created_at')
    serializer_class = LeadSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany]


class QuotationViewSet(TenantScopedMixin, ModelViewSet):
    tenant_filter_field = 'client__tenant'
    queryset = Quotation.objects.all().order_by('-created_at')
    serializer_class = QuotationSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany]


class QuotationItemViewSet(TenantScopedMixin, ModelViewSet):
    tenant_filter_field = 'quotation__client__tenant'
    queryset = QuotationItem.objects.all()
    serializer_class = QuotationItemSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany]


class ProjectViewSet(TenantScopedMixin, ModelViewSet):
    tenant_filter_field = 'client__tenant'
    queryset = Project.objects.select_related('client').prefetch_related('rooms', 'payments').order_by('-created_at')
    permission_classes = [IsAuthenticated, HasActiveCompany]

    def get_serializer_class(self):
        if self.action == 'list':
            return ProjectListSerializer
        return ProjectSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        client_id = self.request.query_params.get('client')
        if client_id:
            qs = qs.filter(client_id=client_id)
        status = self.request.query_params.get('status')
        if status:
            qs = qs.filter(status=status)
        return qs

    @action(detail=True, methods=['get'])
    def rooms(self, request, pk=None):
        project = self.get_object()
        rooms = project.rooms.all().order_by('created_at')
        serializer = RoomSerializer(rooms, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=['get'])
    def payments(self, request, pk=None):
        project = self.get_object()
        payments = project.payments.all().order_by('due_date')
        serializer = PaymentSerializer(payments, many=True)
        return Response(serializer.data)


def require_role(request, *roles):
    if request.membership.role not in roles:
        raise PermissionDenied(f"Only {' or '.join(roles)} can do this.")


class RoomViewSet(TenantScopedMixin, ModelViewSet):
    tenant_filter_field = 'project__client__tenant'
    queryset = Room.objects.select_related('source_room').prefetch_related(
        'custom_designs__parts__material').order_by('-created_at')
    serializer_class = RoomSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany, RoomNotLocked]
    lock_exempt_actions = (
        'share_link', 'revoke_share_link', 'duplicate', 'confirm_lock', 'unlock',
        'request_change', 'submit_revision', 'approve_revision', 'reject_revision', 'history',
    )

    def perform_update(self, serializer):
        before = snapshot(serializer.instance)
        room = serializer.save()
        log_room_edit(room, self.request.user, before)
        recompute_project_total(room.project)

    @action(detail=True, methods=['get'])
    def history(self, request, pk=None):
        require_role(request, 'owner', 'admin', 'auditor')
        room = self.get_object()
        logs = room.change_logs.select_related('user')[:500]
        return Response(RoomChangeLogSerializer(logs, many=True).data)

    def perform_create(self, serializer):
        project = serializer.validated_data.get('project')
        if project is None or project.client.tenant_id != self.request.company.id:
            raise ValidationError({'project': 'Project not found.'})
        serializer.save()

    def perform_destroy(self, instance):
        if instance.child_revisions.exists():
            raise ValidationError({'detail': 'This room has revisions and cannot be deleted.'})
        project = instance.project
        instance.delete()
        recompute_project_total(project)

    def _lock(self, room, user, fresh=False):
        room.is_locked = True
        room.locked_at = timezone.now()
        room.locked_by = user
        return freeze_on_lock(room, fresh)

    @action(detail=True, methods=['get'])
    def confirm_preview(self, request, pk=None):
        """What confirming this room now (confirm_lock / submit_revision) would
        warn about: metal-sided drawer systems with no bottom/back sizes in the
        catalog (it's cut with the defaults), and, when it was confirmed
        before, what the fresh snapshot of the construction settings changes."""
        room = self.get_object()
        company = room.project.client.tenant
        return Response({
            'warnings': missing_size_warnings(company, room.planner_data),
            'changes': snapshot_changes(room.construction_settings, construction_snapshot(company, room.planner_data)),
        })

    @action(detail=True, methods=['post'])
    def request_change(self, request, pk=None):
        require_role(request, 'owner', 'admin', 'staff')
        room = self.get_object()
        if not room.is_locked or room.revision_status != Room.RevisionStatus.APPROVED:
            return Response({'detail': 'Only the confirmed, active revision can be changed.'},
                            status=status.HTTP_400_BAD_REQUEST)
        chain = revision_chain(room)
        open_revision = next((r for r in chain if r.parent_revision_id and r.revision_status in OPEN_STATUSES), None)
        if open_revision:
            return Response({'detail': f'Revision {open_revision.revision_number} is already open for this kitchen.',
                             'id': open_revision.id}, status=status.HTTP_400_BAD_REQUEST)
        revision = Room.objects.create(
            project=room.project,
            name=room.name,
            room_type=room.room_type,
            planner_data=room.planner_data,
            grand_total=room.grand_total,
            notes=room.notes,
            revision_number=max(r.revision_number for r in chain) + 1,
            parent_revision=room,
            is_variant=room.is_variant,
            source_room=room.source_room,
        )
        copy_room_designs(room, revision)
        log_room_action(revision, request.user, RoomChangeLog.Action.REVISION_CREATED,
                        old_value={'revision_number': room.revision_number, 'room': room.id},
                        new_value={'revision_number': revision.revision_number})
        return Response(RoomSerializer(revision).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def submit_revision(self, request, pk=None):
        require_role(request, 'owner', 'admin', 'staff')
        room = self.get_object()
        if not room.parent_revision_id or room.is_locked or room.revision_status not in (
                Room.RevisionStatus.DRAFT, Room.RevisionStatus.REJECTED):
            return Response({'detail': 'Only a draft revision can be submitted for approval.'},
                            status=status.HTTP_400_BAD_REQUEST)
        changes = self._lock(room, request.user, fresh=True)
        room.revision_status = Room.RevisionStatus.PENDING_APPROVAL
        room.save(update_fields=['is_locked', 'locked_at', 'locked_by', 'revision_status', 'construction_settings',
                                 'planner_data', 'updated_at'])
        log_room_action(room, request.user, RoomChangeLog.Action.REVISION_SUBMITTED,
                        new_value={'construction_changes': changes} if changes else None)
        return Response(RoomSerializer(room).data)

    @action(detail=True, methods=['post'])
    def approve_revision(self, request, pk=None):
        require_role(request, 'owner')
        room = self.get_object()
        if room.revision_status != Room.RevisionStatus.PENDING_APPROVAL:
            return Response({'detail': 'Only a revision pending approval can be approved.'},
                            status=status.HTTP_400_BAD_REQUEST)
        chain = revision_chain(room)
        started = list(started_work_orders(chain, request.company.id).values_list('order_number', flat=True))
        override_reason = (request.data.get('override_reason') or '').strip()
        if started and not override_reason:
            return Response({
                'detail': f"Production has already started for this kitchen ({', '.join(started)}). "
                          f"Approve with an override reason to continue.",
                'started_work_orders': started,
            }, status=status.HTTP_409_CONFLICT)
        for previous in chain:
            if previous.id != room.id and previous.revision_status == Room.RevisionStatus.APPROVED:
                previous.revision_status = Room.RevisionStatus.SUPERSEDED
                previous.is_locked = True
                previous.save(update_fields=['revision_status', 'is_locked', 'updated_at'])
                log_room_action(previous, request.user, RoomChangeLog.Action.REVISION_SUPERSEDED,
                                new_value={'superseded_by': room.id, 'revision_number': room.revision_number})
        self._lock(room, request.user)
        room.revision_status = Room.RevisionStatus.APPROVED
        room.approval_override_reason = override_reason if started else ''
        room.save(update_fields=['is_locked', 'locked_at', 'locked_by', 'revision_status',
                                 'approval_override_reason', 'construction_settings', 'planner_data', 'updated_at'])
        recompute_project_total(room.project)
        log_room_action(room, request.user, RoomChangeLog.Action.REVISION_APPROVED, reason=room.approval_override_reason,
                        new_value={'started_work_orders': started} if started else None)
        cancelled, flagged = retire_earlier_work_orders(room, chain, request.company.id, request.user,
                                                        override_reason)
        return Response({**RoomSerializer(room).data, 'cancelled_work_orders': cancelled,
                         'flagged_work_orders': flagged})

    @action(detail=True, methods=['post'])
    def reject_revision(self, request, pk=None):
        require_role(request, 'owner')
        room = self.get_object()
        reason = (request.data.get('reason') or '').strip()
        if not reason:
            return Response({'detail': 'A reason is required to reject.'}, status=status.HTTP_400_BAD_REQUEST)
        if room.revision_status != Room.RevisionStatus.PENDING_APPROVAL:
            return Response({'detail': 'Only a revision pending approval can be rejected.'},
                            status=status.HTTP_400_BAD_REQUEST)
        room.is_locked = False
        room.revision_status = Room.RevisionStatus.REJECTED
        room.rejection_reason = reason
        room.save(update_fields=['is_locked', 'revision_status', 'rejection_reason', 'updated_at'])
        log_room_action(room, request.user, RoomChangeLog.Action.REVISION_REJECTED, reason=reason)
        return Response(RoomSerializer(room).data)

    @action(detail=True, methods=['post'])
    def confirm_lock(self, request, pk=None):
        require_role(request, 'owner', 'admin')
        room = self.get_object()
        if room.is_locked:
            return Response({'detail': 'Room is already locked.'}, status=status.HTTP_400_BAD_REQUEST)
        if room.parent_revision_id:
            return Response({'detail': 'Revisions are confirmed by submitting them for approval.'},
                            status=status.HTTP_400_BAD_REQUEST)
        reason = ''
        if room.is_variant:
            require_role(request, 'owner')
            reason = (request.data.get('reason') or '').strip()
            if not reason:
                return Response({'detail': 'A reason is required to confirm a design variant.'},
                                status=status.HTTP_400_BAD_REQUEST)
        changes = self._lock(room, request.user, fresh=True)
        room.revision_status = Room.RevisionStatus.APPROVED
        room.save(update_fields=['is_locked', 'locked_at', 'locked_by', 'revision_status', 'construction_settings',
                                 'planner_data', 'updated_at'])
        log_room_action(room, request.user, RoomChangeLog.Action.LOCK, reason=reason,
                        new_value={'revision_number': room.revision_number, 'is_variant': room.is_variant,
                                   **({'construction_changes': changes} if changes else {})})
        recompute_project_total(room.project)
        return Response(RoomSerializer(room).data)

    @action(detail=True, methods=['post'])
    def unlock(self, request, pk=None):
        require_role(request, 'owner')
        room = self.get_object()
        reason = (request.data.get('reason') or '').strip()
        if not reason:
            return Response({'detail': 'A reason is required to unlock.'}, status=status.HTTP_400_BAD_REQUEST)
        if not room.is_locked or room.revision_status != Room.RevisionStatus.APPROVED:
            return Response({'detail': 'Only a confirmed, active room can be unlocked.'},
                            status=status.HTTP_400_BAD_REQUEST)
        room.is_locked = False
        room.unlock_reason = reason
        room.revision_status = Room.RevisionStatus.DRAFT
        room.save(update_fields=['is_locked', 'unlock_reason', 'revision_status', 'updated_at'])
        log_room_action(room, request.user, RoomChangeLog.Action.UNLOCK, reason=reason)
        recompute_project_total(room.project)
        return Response(RoomSerializer(room).data)

    def get_serializer_class(self):
        if self.action == 'list':
            return RoomLiteSerializer
        return RoomSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        project_id = self.request.query_params.get('project')
        if project_id:
            qs = qs.filter(project_id=project_id)
        return qs

    @action(detail=True, methods=['post'])
    def share_link(self, request, pk=None):
        """Generate (or rotate) this room's public "Share 3D View" token."""
        room = self.get_object()
        room.share_token = uuid.uuid4()
        room.save(update_fields=['share_token'])
        return Response({'share_token': str(room.share_token)})

    @share_link.mapping.delete
    def revoke_share_link(self, request, pk=None):
        """Revoke this room's public link; the old URL stops working."""
        room = self.get_object()
        room.share_token = None
        room.save(update_fields=['share_token'])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    def duplicate(self, request, pk=None):
        """Clone this room's full design (walls, cabinets, materials, notes) into a
        new room in the same project, so a manufacturer can keep the original
        draft untouched while iterating on a variant — e.g. to give a customer
        multiple design options to pick from for the same location."""
        room = self.get_object()
        name = (request.data.get('name') or '').strip() or f'{room.name} (Copy)'
        has_history = room.parent_revision_id is not None or room.child_revisions.exists()
        is_variant = room.is_locked or room.is_variant or has_history
        copy = Room.objects.create(
            project=room.project,
            name=name,
            room_type=room.room_type,
            planner_data=room.planner_data,
            grand_total=room.grand_total,
            notes=room.notes,
            is_variant=is_variant,
            source_room=room if is_variant else None,
        )
        copy_room_designs(room, copy)
        return Response(RoomSerializer(copy).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path='import-2020')
    def import_2020(self, request, pk=None):
        """
        Accepts the JSON summary produced by the browser-side DXF parser,
        converts it to planner_data, saves the room, and creates an ImportJob.
        """
        room = self.get_object()
        if room.is_locked:
            raise ValidationError('Room is locked — unlock before importing.')

        payload = request.data
        if not isinstance(payload, dict):
            raise ValidationError('Expected a JSON object.')

        # Resolve the company's height standard (same as the rest of the app)
        from tenants.height_standards import BUILTIN_HEIGHT_STANDARDS
        company = room.project.client.tenant
        standard = None
        try:
            from tenants.models import Company
            cs = getattr(company, 'construction_settings', None) or {}
            height_id = cs.get('heightStandardId') if isinstance(cs, dict) else None
            if height_id:
                standard = next((s for s in BUILTIN_HEIGHT_STANDARDS if s['id'] == height_id), None)
        except Exception:
            pass
        if standard is None:
            standard = BUILTIN_HEIGHT_STANDARDS[0]

        try:
            planner_data, stats, warnings_out = dxf_summary_to_planner_data(payload, standard)
        except Exception as exc:
            raise ValidationError(f'Import conversion failed: {exc}')

        with transaction.atomic():
            room.planner_data = planner_data
            room.save(update_fields=['planner_data', 'updated_at'])

            ImportJob.objects.create(
                tenant=company,
                room=room,
                source='2020-dxf',
                file_name=payload.get('file_name', ''),
                file_size=payload.get('file_size', 0),
                sha256=payload.get('sha256', ''),
                parser_version=payload.get('parser_version', ''),
                counts=stats,
                warnings=warnings_out,
                mapping_used=payload.get('mapping_used', {}),
                created_by=request.user,
            )

        return Response(RoomSerializer(room).data, status=status.HTTP_200_OK)


class PaymentViewSet(TenantScopedMixin, ModelViewSet):
    tenant_filter_field = 'project__client__tenant'
    queryset = Payment.objects.all().order_by('due_date')
    serializer_class = PaymentSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany]

    def get_queryset(self):
        qs = super().get_queryset()
        project_id = self.request.query_params.get('project')
        if project_id:
            qs = qs.filter(project_id=project_id)
        return qs


class PaymentTransactionViewSet(TenantScopedMixin, ModelViewSet):
    tenant_filter_field = 'project__client__tenant'
    queryset = PaymentTransaction.objects.all()
    serializer_class = PaymentTransactionSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany]

    def get_queryset(self):
        qs = super().get_queryset()
        project = self.request.query_params.get('project')
        if project:
            qs = qs.filter(project_id=project)
        return qs

    @action(detail=False, methods=['get'])
    def collections(self, request):
        """Owner view: outstanding balance per project + upcoming post-dated cheques."""
        from decimal import Decimal
        data = []
        for p in Project.objects.filter(client__tenant=request.company).exclude(status__in=['CANCELLED']):
            txs = list(p.transactions.all())
            collected = sum((t.amount for t in txs if t.is_collected), Decimal('0'))
            pending_cheques = [
                {
                    'id': t.id, 'amount': str(t.amount), 'currency': t.currency,
                    'cheque_number': t.cheque_number, 'cheque_bank': t.cheque_bank,
                    'cheque_due_date': t.cheque_due_date, 'cheque_status': t.cheque_status,
                }
                for t in txs
                if t.method == 'CHEQUE' and t.cheque_status in ('RECEIVED', 'DEPOSITED')
            ]
            outstanding = (p.total_value or Decimal('0')) - collected
            if p.total_value or txs:
                data.append({
                    'project_id': p.id,
                    'project': str(p),
                    'total_value': str(p.total_value),
                    'collected': str(collected),
                    'outstanding': str(outstanding),
                    'pending_cheques': pending_cheques,
                })
        return Response(data)

    @action(detail=True, methods=['post'])
    def set_cheque_status(self, request, pk=None):
        tx = self.get_object()
        status_val = request.data.get('cheque_status')
        valid = dict(PaymentTransaction.CHEQUE_STATUS_CHOICES)
        if tx.method != 'CHEQUE':
            return Response({'error': 'Not a cheque transaction'}, status=400)
        if status_val not in valid:
            return Response({'error': f'Invalid status. Options: {list(valid)}'}, status=400)
        tx.cheque_status = status_val
        tx.save()
        return Response(PaymentTransactionSerializer(tx).data)
