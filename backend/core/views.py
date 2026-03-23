from django.contrib.auth.models import User
from rest_framework import generics, permissions, viewsets
from .models import Diagram
from .serializers import RegisterSerializer, DiagramSerializer
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

telemetry_store = {}

@api_view(["POST"])
@permission_classes([AllowAny])
def telemetry_ingest(request):
    tag = request.data.get("tag")
    value = request.data.get("value")

    telemetry_store[tag] = {
        "value": value
    }

    return Response({"status": "ok"})


@api_view(["GET"])
def telemetry_list(request):
    return Response(telemetry_store)




class RegisterView(generics.CreateAPIView):
    queryset = User.objects.all()
    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]


class DiagramViewSet(viewsets.ModelViewSet):
    serializer_class = DiagramSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Diagram.objects.filter(user=self.request.user).order_by("-updated_at")

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)
