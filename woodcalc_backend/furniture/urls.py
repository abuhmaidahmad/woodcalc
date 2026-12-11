from rest_framework.routers import DefaultRouter

from .views import CustomDesignViewSet, DesignPartViewSet

router = DefaultRouter()
router.register(r'designs', CustomDesignViewSet, basename='customdesign')
router.register(r'parts', DesignPartViewSet, basename='designpart')
urlpatterns = router.urls
