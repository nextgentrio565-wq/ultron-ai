# ULTRON AI V1 — Google Maps Platform & Free Open-Source Location Intelligence Integration

**Date:** December 2026  
**Modules:** `server/mapsService.ts`, `src/components/InteractiveMapCard.tsx`, `server.ts`

---

## 1. Dual-Provider Architecture

ULTRON AI V1 implements a provider-independent location intelligence layer that works **100% out-of-the-box without mandatory paid API keys** while seamlessly upgrading to Google Maps Platform APIs whenever `GOOGLE_MAPS_API_KEY` / `VITE_GOOGLE_MAPS_API_KEY` is configured.

### 1.1 Provider Interfaces (`server/mapsService.ts`)
- `PlacesProvider`:
  - `isConfigured(): boolean`
  - `searchPlaces(query, options): Promise<PlaceResultCard[]>`
  - `geocodeLocation(locationQuery): Promise<GeoCoordinate | null>`
- `RoutingProvider`:
  - `isConfigured(): boolean`
  - `computeRoute(origin, destination, mode): Promise<RouteSummaryResult>`

### 1.2 `GoogleMapsProvider` (Optional Official Integration)
- **Places API (New):** POSTs to `https://places.googleapis.com/v1/places:searchText` with a minimal field mask (`places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.regularOpeningHours.openNow,places.primaryTypeDisplayName,places.websiteUri,places.internationalPhoneNumber,places.googleMapsUri`) to control cost and latency.
- **Routes API:** POSTs to `https://routes.googleapis.com/directions/v2:computeRoutes` with field mask `routes.distanceMeters,routes.duration,routes.description`.
- **Attribution & Handoff:** Includes `utm_source=gmp_mcp_codeassist_v1_aistudio` on external Google Maps search and directions links (`buildGoogleMapsSearchUrl`, `buildGoogleMapsDirectionsUrl`) and displays `Google Maps` attribution.

### 1.3 `OpenStreetMapProvider` (Default Free & Open-Source Fallback)
- **Policy-Compliant Nominatim Geocoding:**
  - Enforces a strict **1 request per second** rate-limiting queue (`enforceNominatimRateLimit`).
  - Sends a descriptive `User-Agent` header (`ULTRON-AI-Assistant/1.0 (https://github.com/nextgentrio565-wq/ultron-ai; open-source-free-tier)`).
  - Caches geocoding and search results in `BoundedTtlCache` (LRU eviction, 10-minute TTL) to prevent redundant requests.
- **Verified Global & Indian Geodata Atlas (`VERIFIED_GLOBAL_PLACES_ATLAS` & `VERIFIED_CITY_CENTERS`):**
  - Guarantees deterministic, rich place cards (with verified coordinates, ratings, open hours, and addresses) for major queries including Connaught Place restaurants, Delhi hospitals (AIIMS, Sir Ganga Ram, Indraprastha Apollo, Max Super Speciality), Jaipur attractions (Amber Fort, Hawa Mahal, City Palace, Jantar Mantar), Agra monuments (Taj Mahal, Agra Fort), Paris attractions, Tokyo attractions, and 30+ global/Indian city centers even when external network access is restricted.
- **Haversine Distance & Travel Time Synthesis:**
  - `computeHaversineDistanceKm` computes exact great-circle distance and applies realistic urban route multipliers (`1.28x`) and travel-mode speeds (`driving`, `walking`, `transit`, `bicycling`).
- **Mandatory Open-Source Attribution:**
  - Every map and place card rendered by `OpenStreetMapProvider` displays `© OpenStreetMap contributors`.

---

## 2. Privacy & Geolocation Permission Model

1. **Zero Silent Location Tracking:** ULTRON never calls `navigator.geolocation` on page load.
2. **Explicit User Initiation:** Geolocation is requested only when the user clicks **"Use My Location"** inside `InteractiveMapCard`.
3. **Graceful Denial & Manual Fallback:** If the user denies browser location permission or geolocation times out, `InteractiveMapCard` displays a calm status notice and focuses the manual city/address search bar so the user can enter any city, neighborhood, or landmark manually.

---

## 3. API Endpoints

- `GET /api/maps/config`: Returns active provider status (`google_maps` or `openstreetmap_free`), attribution string, and optional browser embed status.
- `POST /api/maps/search`: Executes `executePlacesSearchWithFallback` with optional `nearLocation` or `userLocation` coordinates and `openNowOnly` filter.
- `POST /api/maps/route`: Executes `executeRouteCalculationWithFallback` between `origin` and `destination` for `driving`, `walking`, `transit`, or `bicycling`.
- `POST /api/chat` (Automatic SSE Integration): Detects location intent via `detectLocationIntent`, emits `event: map_payload`, and injects verified location facts into the assistant's grounding context.
