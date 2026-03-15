from django.contrib.auth.models import User
from rest_framework import generics, permissions, viewsets
from .models import Diagram
from .serializers import RegisterSerializer, DiagramSerializer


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
