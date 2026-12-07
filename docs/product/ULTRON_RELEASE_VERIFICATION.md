# ULTRON AI V1 — Release Verification & QA Assessment

**Date:** December 2026  
**Target Branch:** `main` (`repair/v1-release-verification`)  
**Release Readiness Verdict:** **READY WITH DOCUMENTED LIMITATIONS** *(Local container lacks a Java runtime required to start the local Firebase Firestore Emulator JAR; CI workflow `.github/workflows/ci.yml` provisions Temurin Java 21 via `actions/setup-java@v4` and executes `npm run test:firestore:emulator` as a mandatory gate.)*

---

## 1. Automated Verification Summary

1. **Hermetic Regression & Unit Test Suites (`npm test`) — EXECUTED & PASSED**:
   - `tests/v1-release-blocker-repair.test.ts`: Verifies the 4 approved V1 chat models (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b`), 6 executable V1 capabilities, HMAC-SHA256 approval tokens, and task store checksum integrity.
   - `tests/firestore-rules-dirty-dozen.test.ts`: Fast static & predicate model verification suite for the 12 Dirty Dozen security rule vectors in `firestore.rules.test.ts`. *(Explicitly documented as a static predicate check, not a substitute for the Firestore Emulator test suite.)*
   - `tests/ultron-v1-transformation.test.ts`: End-to-end verification of:
     - **Phase B (`SerializedRateLimitQueue` & Nominatim Compliance)**: Concurrent request serialization (`>= minIntervalMs` spacing), FIFO ordering, queued `AbortSignal` cancellation without breaking subsequent requests, provider failure recovery, zero-rate cache hits, in-flight duplicate query deduplication, and invalid/placeholder `User-Agent` rejection.
     - **Phase C (Routing Provenance & Map Presentation)**: Google Routes API verified road routing (`provenance: 'verified_provider_route'`), `OpenSourceRoutingProvider` (`OSRM_BASE_URL`) verified road routing and unsupported `transit` mode handling, honest geodesic straight-line fallback (`provenance: 'estimated_geodesic'` with zero fabricated road multipliers or fake turn steps), server-only `GOOGLE_MAPS_API_KEY` enforcement, and `normalizeMapPayload` stripping unverified ratings from OpenStreetMap places.
     - **Phase E (Caller-Scoped Skill Lifecycle & Security)**: Caller-partitioned persistent skill store (`getCallerSkillRegistry`), cross-user isolation (`userA` vs. `userB`), `ownerId` spoofing rejection (`403`), malicious script/prompt-injection rejection (`400`), SHA-256 integrity hash verification, update + rollback lifecycle, optimistic concurrency conflict (`409 SKILL_CONCURRENCY_CONFLICT`), and persistence across disk reload.
2. **Real Firebase Firestore Emulator Suite (`npm run test:firestore:emulator`) — CONFIGURED IN REPO & CI / BLOCKED LOCALLY BY MISSING JAVA RUNTIME**:
   - `firebase.json` and `tests/firestore-rules-emulator.ts` (using `@firebase/rules-unit-testing`) test all collections (`users`, `userSettings`, `threads`, `threads/{threadId}/messages`, `customRoles`, `savedSkills`, `publicShares`, and unknown collection default-deny), including `creditsRemaining == 25` enforcement, cross-user denial, unverified email denial, and orphaned message prevention.
   - Local execution inside the AI Studio Linux container is **BLOCKED** because no `java` binary/JRE is installed in the container image (`firebase-tools` requires Java to launch the local Firestore emulator JAR).
   - `.github/workflows/ci.yml` installs Temurin Java 21 (`actions/setup-java@v4`) and runs `npm run test:firestore:emulator` on every push and pull request.
3. **ESLint & TypeScript Typechecking (`npm run lint`, `npm run typecheck`) — EXECUTED & PASSED**:
   - Zero ESLint or TypeScript errors across client (`src/*`), server (`server.ts`, `server/*`), and test suites (`tests/*`).
4. **Production Build & Code Splitting (`npm run build` / `compile_applet`) — EXECUTED & PASSED**:
   - Client and server bundles compile cleanly with dedicated lazy-loaded chunks for `InteractiveMapCard`, `PromptEnhancerModal`, and `VisualRegionSearchModal`.

---

## 2. Location & Maps Scenario Verification Matrix

| Scenario | Prompt / Condition | Verified Outcome |
| :--- | :--- | :--- |
| **A. Nearby Discovery** | *"Find good restaurants near Connaught Place"* | Detects `nearby_search` for `"restaurants"` near `"Connaught Place"`, returns places with coordinates, distances, and `© OpenStreetMap contributors` attribution (no fabricated ratings on OSM cards). |
| **B. City Discovery** | *"Best hospitals in Delhi"* | Returns AIIMS New Delhi, Sir Ganga Ram Hospital, Indraprastha Apollo, and Max Super Speciality with verified addresses and coordinates. |
| **C. Route Question (Geodesic Fallback vs. Verified Road Provider)** | *"How far is Noida from Gurgaon and what is the best way to travel?"* | When `GOOGLE_MAPS_API_KEY` or `OSRM_BASE_URL` is configured, returns `provenance: 'verified_provider_route'` with actual road geometry and duration. When unconfigured, returns `provenance: 'estimated_geodesic'` with exact Haversine straight-line distance (`~30.9 km (straight-line geodesic)`), `durationMinutes: null`, dashed geodesic line indicator, and **"Open directions in Google Maps"** handoff link. |
| **D. Travel Planning** | *"Plan a one-day itinerary in Jaipur with map locations"* | Returns Amber Fort, Hawa Mahal, City Palace, and Jantar Mantar with synchronized numbered markers (`1`–`4`) and place cards. |
| **E. Location Comparison** | *"Compare three cafes near Indiranagar for working with a laptop"* | Detects location comparison intent and provides place coordinates + comparison follow-up chips. |
| **F. Location Permission Denied** | User declines browser geolocation | No silent tracking; displays calm notice and enables manual city/address search inside `InteractiveMapCard`. |
| **G. Ambiguous Location** | *"Find pharmacies near me"* without GPS coordinates | Sets `requiresLocationClarification: true` and prompts the user to share location or enter a city/neighborhood. |
| **H. Provider Unavailable** | `GOOGLE_MAPS_API_KEY` and `OSRM_BASE_URL` not set | Automatically falls back to `OpenStreetMapProvider` with honest `estimated_geodesic` provenance and zero crash. |
| **I–L. Map Interaction, Privacy & Attribution** | Marker selection, manual city override, attribution display | Clicking a marker highlights the synchronized place card; `© OpenStreetMap contributors` attribution is always rendered. |
