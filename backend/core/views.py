from django.contrib.auth.models import User
from rest_framework import generics, permissions, viewsets
from .models import Diagram
from .serializers import RegisterSerializer, DiagramSerializer
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from datetime import datetime

telemetry_store = {}
telemetry_history_store = []


@api_view(["POST"])
@permission_classes([AllowAny])
def telemetry_ingest(request):
    tag = request.data.get("tag")
    value = request.data.get("value")

    if tag is None or value is None:
        return Response({"error": "tag and value are required"}, status=400)

    old_entry = telemetry_store.get(tag)
    old_value = old_entry["value"] if old_entry else None

    telemetry_store[tag] = {
        "value": value,
        "timestamp": datetime.now().isoformat(),
    }

    changed = old_value != value

    if changed:
        telemetry_history_store.append({
            "tag": tag,
            "value": value,
            "timestamp": datetime.now().isoformat(),
        })

        if len(telemetry_history_store) > 5000:
            del telemetry_history_store[:len(telemetry_history_store) - 5000]

    return Response({
        "status": "ok",
        "changed": changed,
    })


@api_view(["GET"])
def telemetry_list(request):
    return Response(telemetry_store)


@api_view(["GET"])
def telemetry_history(request):
    tag = request.GET.get("tag")
    limit = request.GET.get("limit")

    items = telemetry_history_store

    if tag:
        items = [x for x in items if x["tag"] == tag]

    items = list(reversed(items))

    if limit:
        try:
            limit = int(limit)
            items = items[:limit]
        except ValueError:
            pass

    return Response(items)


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