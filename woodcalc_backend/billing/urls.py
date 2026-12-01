from django.urls import path
from . import views

urlpatterns = [
    path('plans/', views.public_plans, name='billing_public_plans'),
    path('me/', views.my_billing, name='billing_me'),
    path('checkout/', views.checkout, name='billing_checkout'),
    path('webhook/', views.webhook, name='billing_webhook'),
]
