# BusBuddy — System Design Document

**Date:** 2026-12-25  
**Supersedes:** [2026-12-24-busbuddy-design.md](file:///e:/Projects/busbuddy/2026-12-24-busbuddy-design.md)  
**Event:** CodeStorm, Hack Day Karachi (Saylani IT / Saylani Welfare, MLH, Google Cloud, Gemini, Antigravity, Devpost)  
**Track:** 🚌 Moving the city  
**Domain Docs:** [GLOSSARY.md](file:///e:/Projects/busbuddy/GLOSSARY.md) · [ADR-0001](file:///e:/Projects/busbuddy/docs/adr/0001-edge-doorway-line-crossing.md) · [ADR-0002](file:///e:/Projects/busbuddy/docs/adr/0002-room-scoped-dual-adapter-telemetry.md) · [ADR-0003](file:///e:/Projects/busbuddy/docs/adr/0003-gemini-native-audio-telegraph-assistant.md) · [ADR-0004](file:///e:/Projects/busbuddy/docs/adr/0004-vite-react-maplibre-over-nextjs-leaflet.md)

---

## 1. Intent & The Why

Karachi commuters riding Peoples Bus Service (PBS) and Green Line BRT face a daily blindspot: they never know if a bus is 5 minutes or 40 minutes away, whether it is already packed well past seating capacity (31 seated + 49 standing on a Red Bus; 40 seated + 110 standing on Green Line), or whether they should wait or switch to a transfer or rickshaw.

Purely crowd-sourced transit apps fail on Day 1 because of the **cold-start problem**. **BusBuddy** eliminates cold-start by pairing a privacy-first doorway **Edge Sensor** (emitting compact ~240-byte **Telemetry Packets** with 0 bytes of video uploaded) with a zero-cold-start **Commuter App**, a **Transit Control Room**, and a 1-click **Judge Split-Screen Demo** with live QR **Pairing Room** phone-as-camera support.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Complete 4-view real-time web app** on one URL: `/` (Commuter App), `/sensor` (**Edge Sensor** Studio), `/control` (Transit Control Room), and `/demo` (Split-Screen Judge Demo).
- **Privacy-first edge counting:** Overhead **Doorway Crossing** (`IN +1 / OUT -1`) runs 100% locally in the browser and emits ~240-byte **Telemetry Packets** every 3s—never raw video or passenger images.
- **Verified Karachi transit truth:** Real fleet capacities (PBS Red Bus `31 seated / 49 standing / 80 max`; Green Line BRT `40 seated / 110 standing / 150 max`), official 2025/2026 slab fares, bidirectional **Corridors** (`Green Line`, `R1`, `R2`, `R3`, `R4`, `R9`), and honest **Feeder Legs** for off-corridor landmarks like *Naya Nazimabad* and *Zaitoon Ashraf IT Park*.
- **Dynamic, zero-hardcode sensor telemetry:** Live bus identity selector, real device GPS speed (`coords.speed × 3.6` with Haversine `Δt` fallback) or dynamic route replay physics, measured camera `FPS`, and cumulative `IN`/`OUT` counts.
- **Token-minimal multimodal Gemini voice & text assistant:** Native audio input (`MediaRecorder` → `inlineData`, 12s cap) understands mixed Urdu/English code-switching; deterministic TypeScript computes all transit math (0 tokens); Gemini returns a ≤35-word telegraph brief (`maxOutputTokens: 120`) while auto-syncing the map and route cards.
- **Solo-judge & multi-judge safe:** Isolated local session per visitor by default; 1-scan QR **Pairing Room** (`?room=CODE`) for true phone ↔ laptop live sync without cross-visitor collisions.

### Non-Goals
- Building physical Raspberry Pi / Jetson hardware or custom 4G enclosures overnight.
- Integrating private ride-hailing APIs (Careem, InDrive, Yango).
- Mapping every informal minibus/qingqi route in Karachi.
- User accounts, login, ticketing, or payment processing.

### Anti-Goals (Failure Conditions Even If Code Runs)
- Showing an empty map or "No buses available" when no external sensor is connected.
- Uploading video frames to a server or claiming exact aisle headcounts through occluded standing crowds.
- Two simultaneous judges overwriting each other's live bus state on the deployed Vercel site.
- Hardcoding static speed, FPS, or passenger values on the **Edge Sensor** HUD.
- Crashing when `GEMINI_API_KEY`, Firebase keys, `OSRM`, `Open-Meteo`, `OpenFreeMap`, or webcam permissions are unavailable.

---

## 3. Approaches Considered

1. **Pure Crowd-Sourced Tracker (`BusPulse`) — Rejected:** Fails on Day 1 with an empty screen and cannot reliably measure 80–150 passenger crowding.
2. **Surplus Food Rescue (`DastarkhwanOS`) — Deferred:** Strong welfare alignment, but the project committed deeply to `🚌 Moving the city`.
3. **v1 Next.js + Leaflet + Web Speech Spec — Upgraded:** Replaced after evaluating client-side WebGL/`TensorFlow.js`/`MediaRecorder` friction, blurry raster tiles, and Firefox/Safari/Urdu code-switching limitations in Web Speech API (see [ADR-0003](file:///e:/Projects/busbuddy/docs/adr/0003-gemini-native-audio-telegraph-assistant.md) and [ADR-0004](file:///e:/Projects/busbuddy/docs/adr/0004-vite-react-maplibre-over-nextjs-leaflet.md)).
4. **BusBuddy 4-View Vite + React + MapLibre + Native Gemini Audio — Selected:** Fast, zero-SSR client stack, 60fps vector maps, QR-paired dynamic phone **Edge Sensor**, and room-isolated multi-judge reliability.

---

## 4. Visual Theme & UX Personality (D1 + D2 Karachi Bus Hybrid)

Grounded in Karachi's real **Peoples Bus Service** exterior livery + amber LED front boards and **Green Line BRT** Breeze stations + Wavetec RTPI platform displays:

- **Default Theme — Obsidian Dark Asphalt:** Background `#0B0E11`, elevated slate panels `#131820`, hairline borders, crisp tabular monospace numerals.
- **1-Click Dark ↔ Daylight Toggle:** Switches both CSS design tokens and MapLibre GL JS vector styles (`openfreemap.org/styles/dark` ↔ `openfreemap.org/styles/positron`).
- **Bold Fleet Livery Headers (D2):** Full-bleed card headers in **Green Line Breeze Emerald (`#009B55`)** and **Peoples Bus Crimson Red (`#D92332`)**, plus an informational **`Pink Bus Route`** pill (`#EC4899`) on `R2`, `R3`, and `R9`.
- **Recessed Amber LED Matrix Boards (D1):** Glowing amber dot-matrix typography (`#F59E0B` / `#FBBF24` on `#0A0D10`) for the `/sensor` bus destination strip (`R2-04 • BALOCH COLONY → INDUS`) and RTPI ETA countdown badges (`05 MIN`, switching to live urgency seconds `< 2 min`, e.g., `IN 45S`).
- **Adaptive Fleet Accents:** Selecting a Red Bus or Green Line bus shifts active inspector/sensor border accents accordingly.
- **Cabin Silhouettes & Grab-Bar Frame:** 2-section articulated silhouette for Green Line (`40/150`) vs. single-bus silhouette for PBS (`31/80`), paired with a subtle yellow bus-grab-bar accent framing the CCTV **Edge Sensor** monitor.
- **Optional Bilingual Toggle (`EN | EN+اردو`):** English is default; Urdu script stop/hub subtitles (`نمائش`, `بلوچ کالونی`) appear cleanly only when toggled on (never forced).
- **Responsive Priority:**
  - `/commuter` (`/`): **Mobile-first** — full-bleed map with swipeable/collapsible bottom sheet on `< 640px`, sleek floating side panel on desktop.
  - `/demo` & `/control`: **Desktop-first** — cleanly stacked vertically on narrow screens.
- **Pre-Code Design Step:** Generate an editable design system (`DESIGN.md`) and key screens via **Google Stitch (`StitchMCP`)** after this spec is approved and before running `writing-plans`.

---

## 5. Tech Stack & Architecture

- **Frontend:** **Vite + React 19 + TypeScript + Tailwind CSS v4** (zero SSR conflicts with WebGL/Canvas/Webcam/ML). Persistent root-level context holds live fleet replay, **Pairing Room** connection, and active **TelemetryStore** so navigating between views never drops streams.
- **Serverless API:** Vercel Serverless Function `api/chat.ts` (official `@google/genai` SDK using `gemini-2.5-flash`), mirrored by a lightweight Vite dev server middleware so `npm run dev` works in a single command.
- **Mapping:** **MapLibre GL JS + OpenFreeMap** free vector tiles (`dark` & `positron` — zero API keys, zero billing, zero watermarks), with smooth client-side marker interpolation between 3s telemetry updates.
- **On-Device Vision:** Lazy-loaded **TensorFlow.js (`@tensorflow-models/coco-ssd`)** on `/sensor` only when Webcam or Upload Media is selected.
- **Real-Time Sync (`TelemetryStore` adapter):**
  - Default: isolated local browser session (`BroadcastChannel` + client store).
  - Cross-device QR **Pairing Room** (`?room=CODE`): Firebase Firestore at `rooms/{roomId}/buses/{busId}` when Firebase env vars are configured.
- **External Zero-Billing Signals:** **OSRM** public routing API (road distance for rickshaw math) and **Open-Meteo** API (live Karachi precipitation/rain buffer).

---

## 6. Verified Karachi Transit Data Model

### 6.1 Fleet Specifications & Official Fares (2025/2026)

| Fleet | Vehicle Reference | `seatedCapacity` | `standingCapacity` | `maxCapacity` | Overload Clamp | Official Fare (PKR) |
|---|---|---:|---:|---:|---:|---|
| **Peoples Bus Service (`R1`, `R2`, `R3`, `R4`, `R9`)** | 12m Higer / King Long (SMTA/NRTC) | **31** | **49** | **80** | **105** | **Rs. 80** (≤15 km) / **Rs. 120** (>15 km) |
| **Green Line BRT (`GL`)** | 18m Foton AUV BJ6180 articulated | **40** | **110** | **150** | **195** | **Rs. 15–55** (distance slab) |

- `hasPinkBus: true` on `R2`, `R3`, and `R9`.
- **Green Line BRT Slab Table (*Builder Call — approximate official range*):** `≤4 km: Rs. 15`, `4–8 km: Rs. 25`, `8–12 km: Rs. 35`, `12–16 km: Rs. 45`, `>16 km: Rs. 55`.
- **Baseline Headways (minutes, *Builder Call*):** `GL: 6`, `R1: 12`, `R2: 12`, `R3: 15`, `R4: 18`, `R9: 20` during peak hours (`+5 min` off-peak).

### 6.2 Bidirectional Corridors & Landmarks
- **6 Curated Bidirectional Corridors:** `GL` (Surjani ↔ Numaish), `R1` (Khokhrapar ↔ Dockyard), `R2` (Power House ↔ Indus Hospital, via Baloch Colony), `R3` (Power House ↔ Nasir Jump, via Five Star & Nursery/FTC), `R4` (Power House ↔ Keamari), `R9` (Gulshan-e-Hadeed ↔ Tower).
- Each stop: `{ id, name, urduName, lat, lng, transferCorridors[] }`. Each **Corridor** specifies ordered stops and explicit `outboundTerminal` / `inboundTerminal` names for **`Towards <Terminal>`** headsigns.
- **Curated Karachi Landmark Index (with **Feeder Legs**):** Maps off-corridor places using English, Roman Urdu, and Urdu script aliases to nearest trunk stops:
  - *Naya Nazimabad* (`نیا ناظم آباد`) → nearest trunk hubs: *Sakhi Hasan* / *Five Star Chowrangi* (~3.5 km feeder).
  - *Zaitoon Ashraf IT Park* (`زیتون اشرف آئی ٹی پارک`) → nearest stop: *Baloch Colony* (~0.3 km / 3 min walk).
  - Plus *Saylani Head Office*, *Karachi University (KU)*, *NED University*, *FAST-NUCES*, *IBA Main*, *Saddar*, *Dolmen Mall Clifton*, and *Jinnah Hospital*.

---

## 7. Exact Calculations & Algorithms

### 7.1 Seat-Anchored Crowd Tier Formula
Prevents misclassifying standing riders as `Seats Free` on high-capacity articulated buses:

- **Seats Free (Green):** `occupancy <= Math.floor(0.90 * seatedCapacity)`  
  *(PBS: `0–27` | Green Line: `0–36`)*
- **Standing Room (Yellow):** `occupancy <= Math.floor(seatedCapacity + 0.45 * standingCapacity)`  
  *(PBS: `28–53` | Green Line: `37–89`)*
- **Crowded (Orange):** `occupancy <= Math.floor(0.85 * maxCapacity)`  
  *(PBS: `54–68` | Green Line: `90–127`)*
- **Packed / Overloaded (Red):** `occupancy > Math.floor(0.85 * maxCapacity)`  
  *(PBS: `69+` | Green Line: `128+`)* — displays explicit **`Overloaded (+X)`** badge whenever `occupancy > maxCapacity`.

### 7.2 Geofencing, Live ETA & Indoor GPS Safeguard
- If distance from bus GPS to a stop on its active **Corridor** is `< 100m` AND `speedKmh < 5`, status is `At Stop: <Stop Name>`.
- **Indoor / Off-Corridor GPS Safeguard (*Builder Call*):** When a paired phone is in `real-gps` mode and its coordinates are `> 2 km` away from the selected **Corridor** polyline (e.g., sitting indoors at the hackathon venue), snap the bus marker to its last position along the **Corridor** polyline and label it **`GPS Speed Only (Indoor)`** while still using real device `coords.speed × 3.6` (with Haversine `Δt` fallback). When within `≤ 2 km`, project onto the nearest segment normally.
- Otherwise, project the bus onto its current segment in its active `direction` (`outbound` or `inbound`), sum remaining polyline distance to each downstream stop, and compute:
  - `effectiveSpeedKmh = Math.max(speedKmh, 15)` (avoids `∞ min` at red traffic lights)
  - `rainBufferMin` (*Builder Call*, from Open-Meteo precipitation mm/h): `0 mm = 0 min`, `0.1–2.0 mm = +3 min`, `>2.0 mm = +6 min`.
  - `ETA (min) = (remainingDistanceKm / effectiveSpeedKmh) * 60 + rainBufferMin`
- Data freshness & source enum (*Builder Call*): `"source": "live-sensor" | "demo-replay" | "scheduled"`. Active `/sensor` (simulated doorway, webcam, upload, or QR-paired phone) emits `"live-sensor"` → **`Live Verified (Xs ago)`** when received within `≤ 30s`. The 4 default background fleet buses emit `"demo-replay"` (`Simulated Live`), and unsimulated corridors (`R4`, `R9`) show **`Scheduled Est.`** from baseline headways until a bus is active on them.

### 7.3 Multi-Leg Routing, Fair Rickshaw & Verdict
- **Routing:** Direct and 1-transfer BFS over **Corridor** transfer hubs (e.g., *Numaish*, *Nursery*, *Tower*, *Board Office*).
- **Total Door-to-Door Time:** `feederMin + leg1Wait + leg1Ride + 4 min transfer + leg2Wait + leg2Ride + lastMileWalkMin`.
- **Total Bus Cost:** `sum(busSlabFares) + feederRickshawEst` (when a **Feeder Leg** is `> 0.8 km`).
- **Multi-Leg Crowd Risk:** Uses the **worst (highest)** **Crowd Tier** across all bus legs (never averaged).
- **Fair Rickshaw Estimate (2025/2026 Karachi Calibration):**
  - Road distance from `OSRM` public API (2.5s timeout → `Haversine × 1.3` fallback).
  - `isPeakHour` (*Builder Call*): `08:00–10:30` and `17:00–20:30` PKT (`UTC+5`), Mon–Sat.
  - `multiplier = (isPeakHour || isRaining) ? 1.2 : 1.0`.
  - `low = Math.max(150, Math.round((100 + km * 35) * multiplier))`
  - `high = Math.max(170, Math.round((100 + km * 45) * multiplier))`
  - Shows a 1-line transparent breakdown (e.g., `9.2 km road • Clear • Fair range Rs. 420–510`).
- **Verdict Rule:**
  - `WAIT`: total bus wait `<= 15 min` AND worst **Crowd Tier** is not `Packed / Overloaded` → displays PKR saved vs. rickshaw.
  - `SWITCH`: worst **Crowd Tier** is `Packed / Overloaded` OR total wait `> 20 min` → recommends next bus / transfer / fair-fare rickshaw.
  - `BORDERLINE`: total wait `15–20 min` OR worst **Crowd Tier** is `Crowded` → shows both options side-by-side.

### 7.4 Doorway Crossing Tracker
- Virtual electric-blue tripwire line across the camera `<canvas>`:
  - Default **Horizontal** (`↑ IN` above line, `↓ OUT` below line — matching the approved CCTV reference layout).
  - 1-click **Horizontal ↔ Vertical** toggle (so desktop judges sitting in front of a laptop webcam can lean/walk left ↔ right).
  - 1-click **Swap IN/OUT** direction toggle.
- Frame-to-frame nearest-centroid person tracking with a **12% dead-zone band** around the line and **1.2s per-track cooldown** to prevent hover double-counting.
- Tracks cumulative `boardedCount` (`IN`), `alightedCount` (`OUT`), and clamped `occupancy` (`0..overloadClamp`).
- Automatically resets **Occupancy** drift when a bus reaches a terminal stop and flips `outbound ↔ inbound` (*Builder Call:* manual Reset also clears `IN`/`OUT` counters for clean demo restarts).

---

## 8. Telemetry Packet Contract (~240 bytes, 0 bytes video)

```json
{
  "busId": "R2-04",
  "routeId": "R2",
  "routeName": "Peoples Red Bus",
  "fleetType": "pbs",
  "direction": "outbound",
  "destinationLabel": "Indus Hospital",
  "lat": 24.8615,
  "lng": 67.0718,
  "speedKmh": 34,
  "gpsSource": "route-replay",
  "boardedCount": 18,
  "alightedCount": 6,
  "occupancy": 52,
  "seatedCapacity": 31,
  "maxCapacity": 80,
  "countingMode": "doorway",
  "fps": 15,
  "source": "live-sensor",
  "timestamp": 1735065600000
}
```

Emitted every **3 seconds** (and immediately on manual stage override or **Doorway Crossing** burst *Builder Call: throttled to max 1 burst packet/sec to stay light on Firestore*).

---

## 9. All 4 Views & Key User Flows

### 9.1 `/` — Commuter App (Mobile-First)
- **Top Bar:** `BusBuddy` dual Red/Green badge, view tabs (`Commuter` | `Edge Sensor` | `Control Room` | `Judge Split`), live Karachi weather pill (`Open-Meteo`), `EN | EN+اردو` toggle, Dark/Daylight toggle, **`Reset Demo`**, and highlighted **`Pair Phone`** + **`▶ Judge Split`** CTAs.
- **Instant Live Map:** 4 simulated buses already gliding smoothly on second 0 across `GL`, `R1`, `R2`, and `R3`.
- **3 One-Click Scenario Chips:** *"Naya Nazimabad → Zaitoon Ashraf IT Park"*, *"University Rd → Clifton"*, *"At Baloch Colony Stop"*.
- **2-Tab Search Panel:**
  - **At This Stop:** Live arrival board showing every incoming bus with **`Towards <Terminal>`** headsign, direction filter (`All | Outbound | Inbound`), horizontal amber ETA pills, visual cabin **Crowd Tier** bar, and `Live Verified` vs `Scheduled Est.` badge.
  - **Plan Trip:** Origin → Destination (supports both stops and off-corridor landmarks with explicit **Feeder Legs**), total fare vs. fair rickshaw breakdown, worst-case **Crowd Tier**, and **`WAIT / BORDERLINE / SWITCH`** **Verdict**.
- **Token-Minimal Gemini Voice & Text Assistant (*Builder Call — Single-Trip Extract + TS Brief*):**
  - Hold/tap mic (`MediaRecorder`, auto-capped at **12s**) or type in English / Roman Urdu / Urdu script.
  - Calls `POST /api/chat` with optional audio `inlineData` and the compact stop/landmark dictionary.
  - Gemini (`gemini-2.5-flash`, `maxOutputTokens: 120`) runs **1 fast round trip** returning structured `{ action: { mode, originId, destinationId, stopId, maxBudgetPkr }, language: "en" | "ur-roman" | "ur" }`.
  - TypeScript then runs deterministic routing, ETAs, fares, **Crowd Tier**, and **Verdict** (0 tokens, zero hallucination!), **auto-updates the Map & Route Card**, renders a concise ≤35-word telegraph brief in the detected language, and optionally reads it aloud via free browser `speechSynthesis`.

### 9.2 `/sensor` — Edge Sensor Studio & QR-Paired Phone Camera
- **CCTV HUD (Matching User Reference):** Glowing amber LED strip (`R2-04 • BALOCH COLONY → INDUS`), top-left `PEOPLE COUNTING | IN: X | OUT: Y | ONBOARD: Z/80`, top-right `CAM-01 | <live> FPS | <live> km/h`, electric-blue tripwire line with green `↑ IN` / red `↓ OUT` badges, yellow grab-bar border accent, and live footer showing exact packet byte size (`238 B • 0B video uploaded`).
- **3 Switchable Camera Inputs:**
  1. **Simulated Doorway (Default):** Instant zero-permission animated overhead doorway fed through the real line-crossing tracker (`Normal | Rush Hour | Alighting` flow presets).
  2. **My Webcam (1-Click):** Lazy-loads `COCO-SSD` on a `320×240` offscreen buffer (~8–10 Hz inference, 30fps HUD); supports rear/front camera toggle and `playsInline muted autoPlay` for iOS Safari.
  3. **Upload Photo / Video:** Runs lazy-loaded `COCO-SSD` + tripwire on any local clip/image.
- **Dynamic Bus Identity & Speed Controls:**
  - Select **Corridor**, **Bus ID**, and **Direction** (pre-filled when opened via QR pairing link `?room=CODE&bus=R2-04&cam=live`).
  - **Real Device GPS Mode:** Reads `coords.speed × 3.6` (`km/h`), falling back to Haversine distance/`Δt` when `coords.speed` is `null`; shows `0 km/h (At Rest)` when stationary.
  - **Live Route Replay Mode:** Variable acceleration/braking/stop-dwell physics with live `Cruising | Traffic Jam | Stopped` speed override.
- **Quick Stage Overrides:** `+1`, `-1`, `+5`, `-5`, `Rush Hour (+15)`, and `Reset`.

### 9.3 `/control` — Transit Control Room (Desktop-First)
- **Global KPI Strip:** Active Buses, Total Live Riders, Open **Fleet Alerts**, System On-Time/Headway Health.
- **70% MapLibre Live Fleet Map / 30% Actionable Triage Inbox:** Smooth gliding directional bus markers; stale buses dimmed to 50% opacity.
- **Automated Fleet Alerts:**
  - **Overcrowding Alert** (`occupancy > 85% of maxCapacity`) → 1-click **`Dispatch Relief Bus`** spawns a live `R2-RELIEF` (or `<route>-RELIEF`) bus onto the **Corridor** at `0/maxCapacity Seats Free` (*Builder Call:* capped at 1 relief bus per corridor per active demo session).
  - **Bus Bunching Alert** (`2 buses on same Corridor and same direction within < 800m`) → recommends holding the trailing bus.
  - **Stale Sensor Alert** (no heartbeat for `> 30s`).
- **Fleet Table & Compact Live Telemetry Packet Log** reinforcing the ~240-byte privacy-first stream.

### 9.4 `/demo` — Split-Screen Judge Demo & QR Pairing
- Left panel: Live `/sensor` **Edge Sensor** (CCTV HUD, camera controls, live speed/GPS, JSON byte readout).
- Right panel: Live `/commuter` (map, route cards, **Verdict**, Gemini voice dock) reacting in real time to every **Doorway Crossing** and speed change.
- **QR Phone-as-Bus-Camera Modal:** Generates a scannable QR code (`?room=KHI-XXXX&bus=R2-04&cam=live`). Room sync uses `rooms/{roomId}/buses/{busId}` plus a lightweight `rooms/{roomId}/control/state` document (`{ resetEpoch, reliefBuses[] }`) so clicking `Reset Demo` or `Dispatch Relief Bus` on the laptop cleanly propagates to a paired phone instead of being overwritten by its next 3s packet (*Builder Call*). In keyless local mode, `BroadcastChannel("busbuddy-local")` syncs across separate tabs on the same laptop while clearly noting cross-device QR sync requires Firebase config.

---

## 10. Resilience & Graceful Degradation Matrix

| Dependency | Failure / Timeout Trigger | Guaranteed Fallback |
|---|---|---|
| **OSRM Routing** | `> 2.5s` timeout or network error | `Haversine × 1.3` road distance estimate |
| **Open-Meteo Weather** | Timeout or error | Cached `"Karachi • Clear"` (`rainBufferMin = 0`) |
| **OpenFreeMap Tiles** | Offline / blocked tile host | Local dark/light transit canvas grid so **Corridors** & live buses still animate smoothly |
| **Gemini `/api/chat`** | Missing key, `429`, or `> 4s` timeout | Instant deterministic `≤ 35-word` responder using exact live telemetry + Urdu script aliases |
| **Webcam / `COCO-SSD`** | Permission denied or load error | Clean inline message + instant switch back to Simulated Doorway or Stage Overrides |
| **Firebase Firestore** | Missing env vars / offline | Isolated local `BroadcastChannel` + client store (no broken screens) |

---

## 11. What's Left to the Builder

- Exact folder/file layout and React component decomposition under `src/`.
- Accurate Karachi latitude/longitude polyline coordinates for the 6 **Corridors** (`GL`, `R1`, `R2`, `R3`, `R4`, `R9`) and the 10 curated landmarks.
- Exact `MediaRecorder` MIME detection helper and Vite dev middleware mirroring `api/chat.ts`.
- Exact Firestore security rules (scoped to `rooms/{roomId}/buses/{busId}` — author via `firestore-rules-author` subagent if deploying rules to Firebase).
- Exact Tailwind v4 CSS token definitions, micro-interaction timings, and Google Stitch (`StitchMCP`) design import.
