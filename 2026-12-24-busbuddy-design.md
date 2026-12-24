# BusBuddy — System Design Document

**Date:** 2026-12-24  
**Event:** CodeStorm, Hack Day Karachi (Saylani IT / Saylani Welfare, MLH, Google Cloud, Gemini, Antigravity, Devpost)  
**Track:** 🚌 Moving the city  
**Authoring Mode:** Solo builder + AI pair-programmer (overnight prototype)

---

## 1. Intent & The Why

Karachi commuters riding Peoples Bus Service (PBS) and Green Line BRT face a daily blindspot: they never know if a bus is 5 minutes or 40 minutes away, whether it is already packed to 80+ passengers (30 seated + 50 standing), or whether they should keep waiting or switch to a rickshaw or transfer route.

Purely crowd-sourced transit apps fail in Karachi because of the **cold-start problem**—without dozens of active riders tapping buttons along a corridor, the app shows an empty screen. **BusBuddy** eliminates cold-start by turning a low-cost camera + GPS unit mounted above the bus doorway into an automated **On-Bus Edge Sensor**, paired with a **Zero-Cold-Start Commuter App** and a **Transit Control Room**.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Complete 3-mode real-time system** in one web app: `/sensor` (On-Bus Edge Unit), `/commuter` (Passenger App), and `/control` (Transit Control Room).
- **Privacy-first edge counting:** Run person detection 100% locally in the browser on `/sensor` (`TensorFlow.js COCO-SSD`) and transmit only tiny ~200-byte JSON telemetry packets every 3–5 seconds—never raw video or passenger images.
- **Honest overcrowding handling:** Support overhead **Doorway Line-Crossing Counting** (`IN +1 / OUT -1`) and dual-capacity Karachi crowd tiers (`seatedCapacity: 30`, `maxCapacity: 75`) so 30 seated + 50 standing is modeled accurately.
- **Zero cold-start:** Curate real Karachi trunk corridors (Green Line BRT + Peoples Bus R1, R2, R3, R4, R9) with official fares and headways so `/commuter` works on Day 1 (`Scheduled Est.`), and upgrades automatically to `Live Verified` the moment `/sensor` streams telemetry.
- **Actionable "Wait vs. Switch" verdicts:** Compare live bus ETA + crowd tier + official fare against distance-based fair rickshaw estimates and multi-leg transfers.
- **Resilient, deterministic core + optional Gemini:** Everything works 100% without an AI API key; an optional Gemini endpoint powers a Roman Urdu / English natural-language route query bar.
- **Stage-ready live demo:** Work seamlessly across two devices (phone running `/sensor` + laptop running `/commuter` & `/control`) or on a single laptop via a persistent top Mode Switcher and Live Route Replay.

### Non-Goals
- Building physical Raspberry Pi / Jetson hardware or custom 4G SIM enclosures overnight.
- Integrating private ride-hailing APIs (Careem, InDrive, Yango).
- Mapping every informal minibus/qingqi route in Karachi.
- User authentication, accounts, ticketing, or payment processing.

### Anti-Goals (Failure Conditions Even If Code Runs)
- Showing an empty map or "No buses available" when no live sensor is connected.
- Uploading video frames to a server or claiming exact aisle headcounts through occluded standing crowds.
- Crashing or blocking core flows when Firebase keys, Gemini API keys, OSRM, or webcam permissions are unavailable.
- Depending on paid/billing-gated map APIs (e.g., Google Maps billing) or heavy local native builds.

---

## 3. Constraints & Decisions Made

- **Platform & Hosting:** Single-repo **Next.js (App Router) + Tailwind CSS** web application deployed via GitHub → **Vercel** (provides instant HTTPS required for mobile camera & GPS APIs, and avoids local heavy builds).
- **Real-Time Data Layer (*Builder Call — Confirmed for Production Demo*):**
  - **Primary (Vercel / 2-Device Live Demo):** **Firebase Firestore** (Google Cloud sponsor alignment + sub-second multi-device sync between phone `/sensor` and laptop `/commuter` & `/control`). Configuring a free Firebase Spark project on Vercel is required for cross-device sync.
  - **Keyless Fallback (Local / Single-Device Dev Only):** When Firebase environment variables are absent, the app falls back to a client-side `BroadcastChannel` + local in-memory API store so single-laptop / multi-tab local testing works with zero setup (not intended for cross-device serverless sync on Vercel).
- **Maps, Routing & Weather (Zero-Billing):**
  - Maps: **Leaflet + OpenStreetMap** tiles.
  - Road distance for fair rickshaw math: **OSRM** public API with automatic Haversine × road-factor fallback if OSRM times out.
  - Weather delay signal: **Open-Meteo API** (free, no key) for live Karachi precipitation/rain delay adjustments.
- **On-Device Vision:** **TensorFlow.js (`@tensorflow-models/coco-ssd`)** running locally inside `/sensor`.
- **Optional Gemini Integration:** Next.js API route `/api/parse-query` using `gemini-2.5-flash` (when `GEMINI_API_KEY` is present) to parse Roman Urdu / English commuter queries into `{ originStopId, destinationStopId, maxBudgetPkr }`. Falls back cleanly to deterministic fuzzy stop matching when no key is set.
- **Persistent Single-Tab Demo State (*Builder Call*):** Route replay emitters and the 4-bus fleet simulator live in a **persistent root-layout client context** (not page-local state), so switching between `/sensor`, `/commuter`, and `/control` in the same browser tab keeps buses moving and streaming without unmounting or triggering false Stale Sensor alerts.

---

## 4. Approaches Considered

1. **Pure Crowd-Sourced Transit Tracker (`BusPulse`) — Rejected:** Relies on commuters tapping check-in buttons; fails on Day 1 with an empty screen and cannot reliably measure 75-person crowding.
2. **Surplus Food Rescue Platform (`DastarkhwanOS`, Food & Welfare track) — Deferred:** Strong Saylani Welfare alignment and clean operational loop, but the builder chose to go deep on `🚌 Moving the city` around the on-bus edge sensor concept.
3. **BusBuddy 3-Mode Edge-to-Commuter System — Selected:** Combines automated on-bus doorway counting + GPS telemetry, zero-cold-start curated Karachi transit routes, "Wait vs. Switch" decision engine, and a Fleet Control Room into one cohesive, live-demoable system.

---

## 5. System Architecture & Screens

### 5.1 Telemetry Data Contract (~220 bytes every 3s)

```json
{
  "busId": "R1-04",
  "routeId": "R1",
  "direction": "outbound",
  "lat": 24.9012,
  "lng": 67.0785,
  "speedKmh": 32,
  "passengers": 58,
  "seatedCapacity": 30,
  "maxCapacity": 75,
  "countingMode": "doorway",
  "source": "live-sensor",
  "timestamp": 1735065600000
}
```

### 5.2 Shared Transit Model, Bidirectional Corridors & Crowd Tiers
- **Curated Bidirectional Corridors (*Builder Call*):** **Green Line BRT** + **Peoples Bus R1, R2, R3, R4, R9** are modeled as **bidirectional** (`outbound` and `inbound`) with ordered stop arrays (`id`, `name`, `lat`, `lng`, `transferRoutes[]`), official flat/slab fares (PKR), and baseline peak/off-peak headways (minutes).
  - Including `direction` in every telemetry packet ensures accurate directional ETAs (only matching buses heading toward the commuter's destination), prevents false Bus Bunching alerts when opposite-direction buses pass each other, and enables clean turnaround at terminal stops in Live Route Replay.
- **Dual-Capacity Crowd Tiers** (default `seatedCapacity = 30`, `maxCapacity = 75`):
  - `0–25`: **Seats Free** (Green)
  - `26–45`: **Standing Room** (Yellow)
  - `46–65`: **Crowded** (Orange)
  - `66+`: **Packed / Overloaded** (Red)
- **Geofencing & Live ETA Calculation:**
  - When a bus is within `100m` of a stop on its route and `speedKmh < 5`, status becomes `At Stop: <Stop Name>`.
  - Otherwise, map the bus GPS to its current route segment in its active `direction` and compute remaining distance along the ordered stop sequence to each downstream stop.
  - `ETA (min) = (remainingDistanceKm / effectiveSpeedKmh) * 60 + rainBufferMin`, where `effectiveSpeedKmh = max(speedKmh, 15)` so a brief traffic light stop doesn't show `∞ min`.

### 5.3 Mode 1: On-Bus Edge Unit (`/sensor`)
- **Inputs:**
  - **Camera Feed + COCO-SSD Overlay:** Live webcam feed (front/rear camera toggle on mobile) OR select/upload a sample bus image if no camera is available. Draws bounding boxes locally on `<canvas>`.
  - **Counting Modes:**
    - *Doorway Line-Crossing Mode (Default):* Draws a virtual horizontal doorway line across the camera canvas. Tracks person centroids across frames: crossing top→bottom increments `passengers + 1`; bottom→top decrements `passengers - 1` (clamped `0..95`).
    - *Cabin Snapshot Mode:* Directly sets `passengers` to the current detected person count in frame.
    - *Demo Override Controls:* Quick `+5`, `-5`, `+1`, `-1`, and `Reset` buttons so the presenter can simulate a 75-person rush-hour boarding stop on stage instantaneously.
  - **Location Modes:**
    - *Live Route Replay (Default for Demo):* Drives the selected `busId` smoothly along its real Karachi route polyline at realistic speeds (20–45 km/h), pausing 10s at each stop and flipping `outbound ↔ inbound` at terminals. Runs in the persistent root-layout context so navigating tabs doesn't kill the trip.
    - *Real Device GPS:* Uses `navigator.geolocation.watchPosition` for real-world field testing.
- **Output:** Fires `POST /api/telemetry` every 3 seconds (and displays the live ~220-byte JSON payload + byte size badge + "0 bytes video uploaded" privacy indicator).

### 5.4 Mode 2: Commuter App (`/commuter`)
- **Top Bar:** Mode Switcher (`Commuter` | `Bus Sensor` | `Control Room`) + live Karachi weather pill (`Open-Meteo`).
- **Search & Query Panel:**
  - Standard **Origin Stop → Destination Stop** dropdowns + optional max budget (PKR).
  - **Optional Roman Urdu / English Search Bar** (e.g., *"University Road se Clifton, budget 200"*), powered by `/api/parse-query` (Gemini when configured, deterministic keyword/stop fallback otherwise).
- **Live Map (Leaflet):**
  - Renders selected route polyline(s), stop pins, and moving live bus markers color-coded by crowd tier with directional badges.
  - Clicking a bus or stop shows live occupancy (`58 / 75 — Crowded`), speed, direction, and last-updated timestamp.
- **Route & "Wait vs. Switch" Verdict Card:**
  - Finds direct bus routes or 1-transfer routes (e.g., `R1 → Numaish → Green Line`) using the curated transit graph, automatically matching the correct `outbound`/`inbound` direction.
  - Shows **Data Freshness Badge:** `Live Verified (Xs ago)` when a live sensor is active on that route/direction, or `Scheduled Est.` (headway-based) when no live sensor is running.
  - Calculates **Fair Rickshaw Comparison:** `OSRM` distance × Karachi petrol-adjusted per-km formula (+ peak/rain multiplier) → outputs a transparent range (e.g., `Rs. 260–320`).
  - **Verdict Rule:**
    - `WAIT`: Bus ETA `<= 15 min` AND crowd tier is not `Packed` → highlights PKR saved vs. rickshaw.
    - `SWITCH`: Bus is `Packed` (`>= 66/75`) OR ETA `> 20 min` → recommends nearest transfer or fair-fare rickshaw alternative with time saved.
    - `BORDERLINE`: 15–20 min wait or `Crowded` → shows both options side-by-side so the commuter chooses comfort vs. cost.

### 5.5 Mode 3: Transit Control Room (`/control`)
- **Fleet Map & Live Bus Table:** Shows all active simulated/live buses (`Bus ID`, `Route & Direction`, `Status / Current Stop`, `Speed`, `Occupancy X/75`, `Crowd Tier`, `Last Heartbeat`). Includes a one-click **"Spawn Fleet Demo (4 Buses)"** toggle (persisted in root-layout context) so the control room looks alive across multiple Karachi corridors simultaneously.
- **Automated Fleet Alerts:**
  - **Overcrowding Alert:** Triggered when any bus reaches `>= 85%` of `maxCapacity` (`>= 64/75`) → recommends dispatching a relief bus on that corridor.
  - **Bus Bunching Alert:** Triggered when 2 buses on the **same route and same direction** are within `< 800m` of each other → flags headway gap downstream.
  - **Stale Sensor Alert:** Triggered if a previously active bus has no heartbeat for `> 30s`.
- **Live Telemetry Packet Stream:** Compact real-time log showing the latest ~220-byte JSON packets arriving from buses, reinforcing the low-bandwidth privacy architecture.

---

## 6. What's Left to the Builder

- Exact Tailwind visual design, color tokens, typography, and responsive mobile/desktop layout polish.
- Curating accurate latitude/longitude coordinates and stop sequences for the 6 Karachi trunk routes (Green Line + R1, R2, R3, R4, R9) in a clean TypeScript data module.
- Exact centroid-tracking heuristic for the Doorway Line-Crossing counter in `/sensor` (simple nearest-centroid frame-to-frame matching is sufficient).
- Exact Firestore collection/document schema details and local `BroadcastChannel`/in-memory fallback implementation.
- Exact Gemini prompt wording for `/api/parse-query` and deterministic fallback parser rules.
