from django.urls import path
from rest_framework.routers import DefaultRouter
from .quick_orders import QuickOrderViewSet
from .views import (
    PaymentTransactionViewSet,
    ClientViewSet, LeadViewSet, QuotationViewSet, QuotationItemViewSet,
    ProjectViewSet, RoomViewSet, PaymentViewSet, public_lead_capture,
    public_room_share_view,
)

router = DefaultRouter()
router.register(r'clients', ClientViewSet, basename='client')
router.register(r'leads', LeadViewSet, basename='lead')
router.register(r'quotations', QuotationViewSet, basename='quotation')
router.register(r'quotation-items', QuotationItemViewSet, basename='quotationitem')
router.register(r'projects', ProjectViewSet, basename='project')
router.register(r'rooms', RoomViewSet, basename='room')
router.register(r'payments', PaymentViewSet, basename='payment')
router.register(r'transactions', PaymentTransactionViewSet, basename='transaction')
router.register(r'quick-orders', QuickOrderViewSet, basename='quickorder')

urlpatterns = [
    path('leads/public-capture/', public_lead_capture, name='public_lead_capture'),
    path('rooms/shared/<uuid:token>/', public_room_share_view, name='public_room_share_view'),
] + router.urls
