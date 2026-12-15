import json
import math
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from functools import lru_cache

import requests
from django.http import JsonResponse

GEOCODING = "https://geocoding-api.open-meteo.com/v1/search"
OSRM = os.getenv("OSRM_URL", "https://router.project-osrm.org")
OPEN_METEO = "https://api.open-meteo.com/v1/forecast"
SEVERITY = {"Low": 0, "Moderate": 1, "High": 2, "Severe": 3, "No Travel": 4}


def health_view(_request):
    return JsonResponse({"status": "ok", "service": "weather-aware-routing"})


def parse_time(value):
    if not isinstance(value, str):
        raise ValueError("Departure date and time are required.")
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Departure must include a timezone.")
    return parsed.astimezone(timezone.utc)


@lru_cache(maxsize=512)
def geocode(query):
    response = requests.get(GEOCODING, params={"name": query, "count": 1, "language": "en", "format": "json"}, timeout=15)
    response.raise_for_status()
    results = response.json().get("results", [])
    if not results:
        raise ValueError(f"Could not find a location for '{query}'. Try a city, state, or postal address.")
    item = results[0]
    label = ", ".join(part for part in (item.get("name"), item.get("admin1"), item.get("country")) if part)
    return {"lat": float(item["latitude"]), "lon": float(item["longitude"]), "label": label or query}


def haversine(a, b):
    lat1, lon1 = math.radians(a[1]), math.radians(a[0])
    lat2, lon2 = math.radians(b[1]), math.radians(b[0])
    dlat, dlon = lat2-lat1, lon2-lon1
    x = math.sin(dlat/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin(dlon/2)**2
    return 3958.8 * 2 * math.atan2(math.sqrt(x), math.sqrt(1-x))


def checkpoint_positions(coords, interval, route_miles):
    lengths = [haversine(coords[i], coords[i+1]) for i in range(len(coords)-1)]
    shape_distance = sum(lengths)
    if shape_distance <= 0:
        return []
    # Scale polyline geodesic distances to the routing API's road-mile total.
    lengths = [segment * route_miles / shape_distance for segment in lengths]
    total = sum(lengths)
    marks, distance = [], interval
    while distance < total:
        marks.append(distance)
        distance += interval
    marks.append(total)
    out, seg_i, base = [], 0, 0.0
    for mark in marks:
        while seg_i < len(lengths)-1 and base + lengths[seg_i] < mark:
            base += lengths[seg_i]
            seg_i += 1
        part = 0 if lengths[seg_i] == 0 else min(1, max(0, (mark-base)/lengths[seg_i]))
        a, b = coords[seg_i], coords[seg_i+1]
        out.append({"distanceMiles": mark, "coordinate": [a[0]+(b[0]-a[0])*part, a[1]+(b[1]-a[1])*part]})
    return out


def inches_per_hour(value_cm):
    return (value_cm or 0) / 2.54


def classify(wind, rain, snow, load):
    w = "Low" if wind < 25 else "Moderate" if wind < 35 else "High" if wind < 45 else "Severe" if wind < 55 else "No Travel"
    r = "Low" if rain < .10 else "Moderate" if rain < .25 else "High" if rain < .50 else "Severe" if rain <= 1.00 else "No Travel"
    s = "Low" if snow < .5 else "Moderate" if snow < 1.0 else "High" if snow < 2.0 else "Severe" if snow <= 3.0 else "No Travel"
    if wind >= 55 or (wind >= 45 and load > 30000):
        w = "No Travel"
    elif 35 <= wind < 45 and load > 40000:
        w = "Severe"
    worst = max((w, r, s), key=lambda label: SEVERITY[label])
    return {"risk": worst, "windRisk": w, "rainRisk": r, "snowRisk": s}


def weather_batch(points):
    batches = [points[i:i+15] for i in range(0, len(points), 15)]
    def fetch(batch):
        params = {
            "latitude": ",".join(str(p[1]) for p in batch),
            "longitude": ",".join(str(p[0]) for p in batch),
            "hourly": "wind_speed_10m,rain,snowfall",
            "wind_speed_unit": "mph", "precipitation_unit": "inch", "timezone": "GMT",
            "forecast_days": 7,
        }
        resp = requests.get(OPEN_METEO, params=params, timeout=25)
        resp.raise_for_status()
        body = resp.json()
        return body if isinstance(body, list) else [body]
    with ThreadPoolExecutor(max_workers=4) as pool:
        raw = sum(pool.map(fetch, batches), [])
    if len(raw) != len(points):
        raise RuntimeError("Weather provider returned an unexpected number of checkpoint forecasts.")
    return raw


def nearest_hour_index(times, stamp):
    value = (stamp + timedelta(minutes=30)).replace(minute=0, second=0, microsecond=0).strftime("%Y-%m-%dT%H:%M")
    try:
        return times.index(value)
    except ValueError:
        return None


def routes_view(request):
    if request.method != "POST":
        return JsonResponse({"error": "Use POST to plan a route."}, status=405)
    try:
        body = json.loads(request.body or "{}")
        origin_text = str(body.get("origin", "")).strip()
        destination_text = str(body.get("destination", "")).strip()
        interval = int(body.get("sampleMiles", 25))
        load = float(body.get("loadWeight", 0))
        departure = parse_time(body.get("departure"))
        if len(origin_text) < 2 or len(destination_text) < 2:
            raise ValueError("Enter both an origin and a destination.")
        if origin_text.casefold() == destination_text.casefold():
            raise ValueError("Origin and destination must be different.")
        if interval not in (10, 25, 50):
            raise ValueError("Weather sample spacing must be 10, 25, or 50 miles.")
        if not math.isfinite(load) or not 0 <= load <= 100000:
            raise ValueError("Load weight must be between 0 and 100,000 lb.")
        if departure < datetime.now(timezone.utc)-timedelta(hours=1):
            raise ValueError("Departure time must be in the future.")

        with ThreadPoolExecutor(max_workers=2) as pool:
            origin_f = pool.submit(geocode, origin_text)
            dest_f = pool.submit(geocode, destination_text)
            origin, destination = origin_f.result(), dest_f.result()
        coords = f"{origin['lon']},{origin['lat']};{destination['lon']},{destination['lat']}"
        response = requests.get(f"{OSRM}/route/v1/driving/{coords}", params={"alternatives": 3, "steps": "true", "overview": "full", "geometries": "geojson"}, timeout=25)
        response.raise_for_status()
        route_data = response.json()
        if route_data.get("code") != "Ok" or not route_data.get("routes"):
            raise ValueError("The routing provider could not find a drivable route for these places.")
        routes = route_data["routes"][:3]
        features = []
        for i, route in enumerate(routes):
            distance = route["distance"] / 1609.344
            features.append({"provider": route, "checkpoints": checkpoint_positions(route["geometry"]["coordinates"], interval, distance), "id": f"route-{i+1}"})
        all_points = [p["coordinate"] for r in features for p in r["checkpoints"]]
        forecasts = weather_batch(all_points) if all_points else []
        forecast_i, results = 0, []
        for ix, item in enumerate(features):
            route = item["provider"]
            distance = route["distance"] / 1609.344
            duration_seconds = route["duration"]
            cps = []
            severe_miles = high_miles = weighted_risk = covered = 0.0
            for j, point in enumerate(item["checkpoints"]):
                forecast = forecasts[forecast_i]; forecast_i += 1
                hours_from_start = point["distanceMiles"] / distance * (duration_seconds / 3600) if distance else 0
                eta = departure + timedelta(hours=hours_from_start)
                hourly = forecast.get("hourly", {})
                times = hourly.get("time", [])
                wind_series = hourly.get("wind_speed_10m", [])
                rain_series = hourly.get("rain", [])
                snow_series = hourly.get("snowfall", [])
                hi = nearest_hour_index(times, eta)
                available = hi is not None and hi < min(len(wind_series), len(rain_series), len(snow_series))
                if available:
                    wind = float(wind_series[hi] or 0); rain = float(rain_series[hi] or 0); snow = inches_per_hour(float(snow_series[hi] or 0))
                    risks = classify(wind, rain, snow, load)
                    weather = {"windMph": round(wind,1), "rainInPerHour": round(rain,2), "snowInPerHour": round(snow,2)}
                else:
                    risks = {"risk":"Unavailable","windRisk":"Unavailable","rainRisk":"Unavailable","snowRisk":"Unavailable"}
                    weather = None
                next_dist = item["checkpoints"][j+1]["distanceMiles"] if j+1 < len(item["checkpoints"]) else point["distanceMiles"]
                segment_miles = max(0, next_dist-point["distanceMiles"])
                if j == 0: segment_miles = min(interval, point["distanceMiles"])
                if available:
                    covered += segment_miles
                    severity = SEVERITY[risks["risk"]]
                    weighted_risk += severity * segment_miles
                    if risks["risk"] in ("Severe", "No Travel"): severe_miles += segment_miles
                    if risks["risk"] == "High": high_miles += segment_miles
                cps.append({"distanceMiles":round(point["distanceMiles"],1), "coordinate":point["coordinate"], "eta":eta.isoformat(), "risk":risks["risk"], "riskFactors":risks, "weather":weather, "forecastHourly": {"time":times, "windMph":wind_series, "rainInPerHour":rain_series, "snowCmPerHour":snow_series} if times else None})
            avg = weighted_risk/covered if covered else None
            summary = route.get("legs", [{}])[0].get("summary", "Suggested road route") or "Suggested road route"
            results.append({"id":item["id"], "label":f"Route {ix+1}", "summary":summary, "distanceMiles":round(distance,1), "durationSeconds":round(duration_seconds), "durationText":f"{int(duration_seconds//3600)}h {int((duration_seconds%3600)//60)}m", "arrival":(departure+timedelta(seconds=duration_seconds)).isoformat(), "geometry":route["geometry"], "checkpoints":cps, "severeMiles":round(severe_miles,1), "highMiles":round(high_miles,1), "averageRisk":round(avg,2) if avg is not None else None, "weatherCoverage":round(covered/distance*100) if distance and covered else 0})
        valid = [r for r in results if r["averageRisk"] is not None]
        recommended = min(valid, key=lambda r:(r["severeMiles"],r["highMiles"],r["averageRisk"],r["durationSeconds"]))["id"] if valid else None
        notice = "The routing service returned fewer than three alternatives for this trip." if len(results)<3 else None
        return JsonResponse({"origin":origin,"destination":destination,"departure":departure.isoformat(),"loadWeight":load,"sampleMiles":interval,"routes":results,"recommendedRouteId":recommended,"notice":notice})
    except ValueError as exc:
        return JsonResponse({"error":str(exc)},status=400)
    except requests.Timeout:
        return JsonResponse({"error":"A routing or weather service timed out. Please try again."},status=504)
    except requests.RequestException:
        return JsonResponse({"error":"A map, geocoding, or weather service is temporarily unavailable. Please try again."},status=502)
    except (TypeError, KeyError, json.JSONDecodeError):
        return JsonResponse({"error":"Please check all fields and try again."},status=400)
    except Exception:
        return JsonResponse({"error":"Route planning failed unexpectedly. Please try again."},status=500)

