from django.urls import path
from .views import routes_view, health_view

urlpatterns = [path("health/", health_view), path("routes/", routes_view)]
