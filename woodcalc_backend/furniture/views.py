from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet

from tenants.mixins import TenantScopedMixin
from tenants.permissions import HasActiveCompany

from .features import clean_features, resolve_features, summarize
from .cladding import CLADDING_KEY
from .geometry import OutlineError, measure, normalize_outline
from .models import CustomDesign, DesignPart
from .permissions import DesignRoomNotLocked
from .serializers import CustomDesignSerializer, DesignPartSerializer
from .source import resolve_source


class CustomDesignViewSet(TenantScopedMixin, ModelViewSet):
    queryset = CustomDesign.objects.select_related('room').prefetch_related('parts__material')
    serializer_class = CustomDesignSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany, DesignRoomNotLocked]

    def get_queryset(self):
        queryset = super().get_queryset()
        room = self.request.query_params.get('room')
        if room:
            queryset = queryset.filter(room_id=room)
        return queryset


class DesignPartViewSet(TenantScopedMixin, ModelViewSet):
    queryset = DesignPart.objects.select_related('design__room', 'material')
    serializer_class = DesignPartSerializer
    permission_classes = [IsAuthenticated, HasActiveCompany, DesignRoomNotLocked]
    auditor_safe_actions = ('validate_outline',)

    def get_queryset(self):
        queryset = super().get_queryset()
        design = self.request.query_params.get('design')
        if design:
            queryset = queryset.filter(design_id=design)
        return queryset

    def perform_destroy(self, instance):
        if instance.design.template_key == CLADDING_KEY:
            raise ValidationError({'design': 'These parts are made by the cladding unit. Edit the cladding unit instead.'})
        instance.delete()

    @action(detail=True, methods=['get'])
    def geometry(self, request, pk=None):
        part = self.get_object()
        data = measure(part.outline)
        try:
            data['grooves'] = summarize(resolve_features(clean_features(part.features or []), part.outline, part.thickness))
        except OutlineError as e:
            data['grooves'] = []
            data['grooves_error'] = e.as_dict()
        return Response(data)

    @action(detail=False, methods=['post'])
    def validate_outline(self, request):
        source, outline = request.data.get('outline_source'), request.data.get('outline')
        try:
            if source:
                outline, source = resolve_source(source)
            elif outline:
                outline, _ = normalize_outline(outline)
            else:
                return Response({'valid': False, 'error': {'code': 'missing', 'message': 'Send outline or outline_source.'}}, status=400)
        except OutlineError as e:
            return Response({'valid': False, 'error': e.as_dict()})
        return Response({'valid': True, 'outline': outline, 'outline_source': source, 'geometry': measure(outline)})
