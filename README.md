# Stormline — Weather-aware truck routing

A React + Django route planner that compares available driving route alternatives using checkpoint-level wind, rain, snow, departure time, and load weight. The route recommendation follows the supplied risk priority order.

**Hosted demo:** https://stormline-weather-routing-g14b.onrender.com  
**Health check:** https://stormline-weather-routing-g14b.onrender.com/api/health/

## What it does

- Accepts origin, destination, departure date/time, load weight, and a 10 / 25 / 50 mile forecast sampling interval.
- Geocodes the two submitted locations with Open-Meteo Geocoding (one lookup per field on form submission; no autocomplete).
- Requests up to three route alternatives from OSRM and draws every returned route on a Leaflet map. The upstream public OSRM service can return fewer than three distinct alternatives; the app reports that case and does not fabricate routes.
- Interpolates checkpoint coordinates along each route at the selected road-mile interval and estimates checkpoint ETAs from route distance and routing duration.
- Fetches hourly wind, rain, and snowfall forecasts from Open-Meteo in small batches.
- Applies the supplied risk bands at the nearest hourly forecast to each checkpoint ETA. The 0–48 hour slider shifts the planned departure, then recalculates checkpoint risk and map colors.
- Recommends a route by fewest Severe-or-No-Travel miles, fewest High miles, lowest distance-weighted average risk, then shortest routing duration.
- Shows route summaries, distances, duration, arrival estimates, weather coverage, risk mileage, and a scrollable checkpoint list.
- Returns clear errors for invalid input and common provider timeouts/failures.

## Architecture

```text
React + Vite + Leaflet
       │  POST /api/routes/
       ▼
Django JSON API ── Open-Meteo Geocoding
       │            Open-Meteo hourly forecast
       └────────── OSRM routing alternatives
                    OpenFreeMap vector tiles (OpenMapTiles and OpenStreetMap data)
```

The app is stateless and does not need a database. Django calculates all checkpoint weather and route scores. React updates the map and checkpoint labels as the forecast slider moves.

## Run locally (Windows PowerShell)

Prerequisites: Python 3.11+ and Node.js 20+.

Terminal 1 — API:

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:DJANGO_DEBUG='true'
$env:DJANGO_SECRET_KEY='local-development-only'
python manage.py runserver 127.0.0.1:8000
```

Terminal 2 — React:

```powershell
cd frontend
npm install
npm run dev
```

Open the local Vite URL printed in Terminal 2. Vite forwards `/api` requests to Django. The frontend also defaults to same-origin `/api` for a single-container deployment.

## Deploy as one web service

The root `Dockerfile` builds the Vite app, copies the static bundle into Django, and serves both UI and API through Gunicorn. Deploy the repository as a Docker web service on a host such as Render, Railway, or Fly.io. Set these environment variables in the host dashboard:

- `DJANGO_SECRET_KEY`: generate a unique long secret.
- `DJANGO_DEBUG=false`
- `DJANGO_ALLOWED_HOSTS`: your service host name(s), comma-separated.
- `OSRM_URL`: optional; defaults to the public OSRM demo router.

Do not use the public OSRM demo service for high-volume or production traffic. Replace it with a service/provider whose terms and capacity match your deployment. The OpenFreeMap public tile instance is provided as-is; review its terms and availability before relying on it for sustained use. Forecast/geocoding providers also have usage terms. The hosted demo runs on Render Free and may take a short time to wake after inactivity.

## Risk rules implemented

Risk for a checkpoint is the highest level across wind, rain, and snow. Boundaries follow the assignment ranges: e.g. wind 25 mph is Moderate, 35 is High, 45 is Severe; rain 0.10 in/hr is Moderate and 1.00 is Severe; snow 0.5 in/hr is Moderate and 3.00 is Severe. Greater than the top rain/snow threshold is No Travel. Wind ≥55 mph is No Travel at any load; 45–54 mph with load >30,000 lb is No Travel; 35–44 mph with load >40,000 lb is Severe.

Open-Meteo wind is requested in mph and rain in inches/hour. Its snowfall rate is returned in centimeters/hour and converted to inches/hour before applying the provided snow bands.

## Known limits to disclose in a walkthrough

- OSRM returns *up to* three alternatives; some origin/destination pairs may have fewer distinct routes. The UI reports this rather than inventing routes.
- OSRM's public driving profile is not truck-aware. Its ETA and route may not account for truck height, weight restrictions, commercial-road access, stops, traffic, or driver breaks. Load weight only affects the provided wind risk rules.
- Checkpoint ETA uses distance-proportional allocation of the route API's total duration; it is an estimate, not turn-by-turn travel time prediction.
- Forecast coverage depends on provider horizon and route length. Checkpoints outside available forecast times are labeled Unavailable and excluded from the route risk score; the UI displays forecast coverage.
- Weather observations/forecasts do not guarantee safe driving. This tool is a project prototype, not operational dispatch guidance.
- The 48-hour slider shifts the planned departure time; displayed checkpoint ETAs and weather categories shift together.

## Code walkthrough outline (5–8 min)

1. Enter two locations, a future departure, load weight, and spacing; submit to `/api/routes/`.
2. Explain the Django pipeline: geocode → route alternatives → checkpoint interpolation → batched weather forecasts → per-checkpoint risk → deterministic route ranking.
3. Compare the available route cards and show that every returned route/checkpoint is drawn; select a route to view its ETA/risk checkpoint list.
4. Move the forecast slider and click a checkpoint to inspect the shifted forecast and current risk.
5. Change load weight to demonstrate the wind-load rules, then try an invalid/unknown location to show error recovery.
6. Close with the limitations above, especially the non-truck-aware routing profile and provider alternative count.

## Project layout

```text
backend/                 Django API and routing/scoring service
frontend/                React, Vite, Leaflet UI
Dockerfile               Single-service production build
.env.example              Local configuration reference
```


## External service references

- [OSRM HTTP routing API](https://project-osrm.org/docs/v26.6.1/http)
- [Open-Meteo Forecast API](https://open-meteo.com/en/docs)
- [Open-Meteo Geocoding API](https://open-meteo.com/en/docs/geocoding-api)
- [OpenFreeMap quick start and map attribution](https://openfreemap.org/quick_start/)
- [OpenFreeMap terms](https://openfreemap.org/tos/)

For Render deployment, the repository includes `render.yaml`; create a new Blueprint from the GitHub repository and review the generated environment variables before the first deploy. See [Render Blueprint reference](https://render.com/docs/blueprint-spec) and [Render Docker guide](https://render.com/docs/docker).





