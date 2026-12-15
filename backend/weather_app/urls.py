from pathlib import Path
from django.http import FileResponse, Http404
from django.urls import include, path

BASE_DIR = Path(__file__).resolve().parent.parent
def spa_index(_request):
    index = BASE_DIR / 'frontend_dist' / 'index.html'
    if not index.exists():
        raise Http404('Frontend build is missing. Run the Vite dev server during local development.')
    return FileResponse(index.open('rb'))

urlpatterns = [path('api/', include('routing_api.urls')), path('', spa_index)]
