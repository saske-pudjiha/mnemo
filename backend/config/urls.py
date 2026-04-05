from django.contrib import admin
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from core.views import RegisterView, DiagramViewSet
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView
from core.views import telemetry_list, telemetry_ingest, telemetry_history

router = DefaultRouter()
router.register(r"diagrams", DiagramViewSet, basename="diagrams")

urlpatterns = [
    path("admin/", admin.site.urls),

    path("api/auth/register/", RegisterView.as_view()),
    path("api/auth/login/", TokenObtainPairView.as_view()),
    path("api/auth/refresh/", TokenRefreshView.as_view()),

    path("api/", include(router.urls)),

    path("api/telemetry/", telemetry_list),
    path("api/telemetry/ingest/", telemetry_ingest),
    path("api/telemetry/history/", telemetry_history),
]