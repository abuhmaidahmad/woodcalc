from django.db.models import Exists, OuterRef, Q
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet

from tenants.permissions import HasActiveCompany

from .models import Model3D, Model3DFavorite
from .serializers import Model3DSerializer

READ_ACTIONS = ('list', 'retrieve', 'favorite')


class Model3DViewSet(ModelViewSet):
    serializer_class = Model3DSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    pagination_class = None

    def get_queryset(self):
        company = self.request.company
        qs = Model3D.objects.filter(is_active=True)
        if self.action in READ_ACTIONS:
            qs = qs.filter(Q(tenant=company) | Q(tenant__isnull=True))
        else:
            qs = qs.filter(tenant=company)
        qs = qs.annotate(is_favorite=Exists(Model3DFavorite.objects.filter(user=self.request.user, model=OuterRef('pk'))))
        params = self.request.query_params
        search = (params.get('search') or '').strip()
        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(brand__icontains=search) | Q(kind__icontains=search))
        if params.get('category'):
            qs = qs.filter(category=params['category'])
        if params.get('favorites') in ('1', 'true'):
            qs = qs.filter(is_favorite=True)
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
