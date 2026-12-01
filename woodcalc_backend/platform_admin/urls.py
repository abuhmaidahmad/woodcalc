from django.urls import path
from rest_framework.routers import DefaultRouter
from .views import (
    AdminBillingSettingsView, AdminCompanyViewSet, AdminDiscountViewSet, AdminFeedbackViewSet,
    AdminInvoicePaymentViewSet, AdminInvoiceViewSet, AdminPlanViewSet,
)

router = DefaultRouter()
router.register(r'companies', AdminCompanyViewSet, basename='admin-company')
router.register(r'feedback', AdminFeedbackViewSet, basename='admin-feedback')
router.register(r'plans', AdminPlanViewSet, basename='admin-plan')
router.register(r'discounts', AdminDiscountViewSet, basename='admin-discount')
router.register(r'invoices', AdminInvoiceViewSet, basename='admin-invoice')
router.register(r'invoice-payments', AdminInvoicePaymentViewSet, basename='admin-invoice-payment')

urlpatterns = [
    path('billing-settings/', AdminBillingSettingsView.as_view(), name='admin-billing-settings'),
] + router.urls
