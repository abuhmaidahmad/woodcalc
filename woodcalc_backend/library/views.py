from django.db.models import Exists, OuterRef, Q, Subquery
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet

from tenants.permissions import HasActiveCompany

from .models import Model3D, Model3DFavorite, Model3DRecent
from .serializers import Model3DSerializer

READ_ACTIONS = ('list', 'retrieve', 'favorite', 'used', 'copy')
RECENT_LIMIT = 12
COPY_FIELDS = (
    'name', 'brand', 'category', 'kind', 'file', 'thumbnail', 'lod_file', 'width_mm', 'height_mm', 'depth_mm',
    'mount_type', 'mount_height_mm', 'drop_mm', 'material_slots', 'unit_price', 'in_proposal', 'licence', 'source',
    'file_size', 'triangle_count', 'checks',
)


def filter_models(qs, params):
    search = (params.get('search') or '').strip()
    if search:
        qs = qs.filter(Q(name__icontains=search) | Q(brand__icontains=search) | Q(kind__icontains=search))
    if params.get('category'):
        qs = qs.filter(category=params['category'])
    return qs


class Model3DViewSet(ModelViewSet):
    serializer_class = Model3DSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    pagination_class = None

    def get_queryset(self):
        company = self.request.company
        user = self.request.user
        qs = Model3D.objects.filter(is_active=True)
        if self.action in READ_ACTIONS:
            qs = qs.filter(Q(tenant=company) | Q(tenant__isnull=True))
        else:
            qs = qs.filter(tenant=company)
        qs = qs.annotate(
            is_favorite=Exists(Model3DFavorite.objects.filter(user=user, model=OuterRef('pk'))),
            used_at=Subquery(Model3DRecent.objects.filter(user=user, model=OuterRef('pk')).values('used_at')[:1]),
        )
        params = self.request.query_params
        qs = filter_models(qs, params)
        if params.get('favorites') in ('1', 'true'):
            qs = qs.filter(is_favorite=True)
        if params.get('scope') == 'global':
            qs = qs.filter(tenant__isnull=True)
        elif params.get('scope') == 'company':
            qs = qs.filter(tenant=company)
        elif self.action == 'list':
            copied = Model3D.objects.filter(tenant=company, is_active=True, copied_from__isnull=False).values('copied_from')
            qs = qs.exclude(tenant__isnull=True, pk__in=copied)
        if params.get('recent') in ('1', 'true'):
            qs = qs.filter(used_at__isnull=False).order_by('-used_at')[:RECENT_LIMIT]
        return qs

    def perform_create(self, serializer):
        serializer.save(tenant=self.request.company, created_by=self.request.user)

    def perform_destroy(self, instance):
        instance.is_active = False
        instance.save(update_fields=['is_active', 'updated_at'])

    @action(detail=True, methods=['post', 'delete'])
    def favorite(self, request, pk=None):
        model = self.get_object()
        if request.method == 'POST':
            Model3DFavorite.objects.get_or_create(user=request.user, model=model)
        else:
            Model3DFavorite.objects.filter(user=request.user, model=model).delete()
        return Response({'id': model.id, 'is_favorite': request.method == 'POST'})

    @action(detail=True, methods=['post'])
    def used(self, request, pk=None):
        model = self.get_object()
        now = timezone.now()
        Model3DRecent.objects.update_or_create(user=request.user, model=model, defaults={'used_at': now})
        return Response({'id': model.id, 'used_at': now})

    @action(detail=True, methods=['post'])
    def copy(self, request, pk=None):
        source = self.get_object()
        if source.tenant_id is not None:
            return Response({'detail': 'Only global library items can be copied to your library.'}, status=status.HTTP_400_BAD_REQUEST)
        existing = Model3D.objects.filter(tenant=request.company, copied_from=source, is_active=True).first()
        if existing:
            return Response(self.get_serializer(self.get_queryset().get(pk=existing.pk)).data)
        copy = Model3D.objects.create(
            tenant=request.company, copied_from=source, created_by=request.user,
            **{field: getattr(source, field) for field in COPY_FIELDS},
        )
        return Response(self.get_serializer(self.get_queryset().get(pk=copy.pk)).data, status=status.HTTP_201_CREATED)


class GlobalModel3DViewSet(ModelViewSet):
    serializer_class = Model3DSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    pagination_class = None

    def get_queryset(self):
        return filter_models(Model3D.objects.filter(is_active=True, tenant__isnull=True), self.request.query_params)

    def perform_create(self, serializer):
        serializer.save(tenant=None, created_by=self.request.user)

    def perform_destroy(self, instance):
        instance.is_active = False
        instance.save(update_fields=['is_active', 'updated_at'])
