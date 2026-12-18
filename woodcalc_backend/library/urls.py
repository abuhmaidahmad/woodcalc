from rest_framework.routers import DefaultRouter

from .views import GlobalModel3DViewSet, Model3DViewSet

router = DefaultRouter()
router.register(r'models', Model3DViewSet, basename='model3d')
router.register(r'global-models', GlobalModel3DViewSet, basename='global-model3d')
urlpatterns = router.urls
