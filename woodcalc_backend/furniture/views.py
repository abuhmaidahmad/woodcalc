from rest_framework.permissions import IsAuthenticated
from rest_framework.viewsets import ModelViewSet

from tenants.mixins import TenantScopedMixin
from tenants.permissions import HasActiveCompany

from .models import CustomDesign, DesignPart
from .permissions import DesignRoomNotLocked
from .serializers import CustomDesignSerializer, DesignPartSerializer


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

    def get_queryset(self):
        queryset = super().get_queryset()
        design = self.request.query_params.get('design')
        if design:
            queryset = queryset.filter(design_id=design)
        return queryset
