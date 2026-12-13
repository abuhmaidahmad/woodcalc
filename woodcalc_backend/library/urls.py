from rest_framework.routers import DefaultRouter

from .views import Model3DViewSet

router = DefaultRouter()
router.register(r'models', Model3DViewSet, basename='model3d')
urlpatterns = router.urls
