# 02: At This Stop Live Arrival Board, Crowd Tiers & Geofenced ETAs

**What to build:** Deliver the `At This Stop` commuter experience on `/` so selecting any stop (or clicking the *At Baloch Colony Stop* scenario chip) displays incoming buses with explicit `Towards <Terminal>` headsigns, direction filtering, geofenced arrival status, live weather-adjusted amber LED ETAs, non-color-only seat-anchored **Crowd Tier** cards, `Pink Bus Route` pills, and clear data freshness indicators.

**Blocked by:** 01 (Project Bootstrap, Design System Shell & Live 4-Bus Corridor Map)

**Tier:** Complex

**Batch:** commuter-core

**Context7 APIs:** None

**Status:** done

- [x] Pure arrival engine reports geofenced `At Stop: <Stop Name>` when distance to an active stop is `< 100m` and speed is `< 5 km/h`
- [x] Polyline ETA calculation uses `effectiveSpeedKmh = max(speedKmh, 15)` plus Open-Meteo `rainBufferMin` (`0 mm: 0`, `0.1–2.0 mm: +3`, `> 2.0 mm: +6`) with a cached clear-weather fallback (`0 min`) on error
- [x] Seat-anchored **Crowd Tier** classification enforces exact thresholds (`Seats Free`, `Standing Room`, `Crowded`, `Packed / Overloaded`) and displays `Overloaded (+X)` whenever **Occupancy** exceeds `maxCapacity`
- [x] Source freshness distinguishes `Live Verified (Xs ago)` (`live-sensor` within `≤ 30s`), `Simulated Live` (`demo-replay`), and `Scheduled Est.` (unsimulated **Corridors** `R4` and `R9` from baseline headways)
- [x] `/` `At This Stop` tab and *At Baloch Colony Stop* scenario chip render `Towards <Terminal>` headsigns and an `All | Outbound | Inbound` direction filter
- [x] Recessed Amber LED ETA badges (`color-scheme: only dark` even in Daylight Mode) show `05 MIN` style countdowns switching to urgency seconds (e.g., `IN 45S`) under 2 minutes
- [x] Every **Crowd Tier** card pairs color with an icon glyph, segmented **Occupancy** bar, vehicle silhouette (2-section articulated for Green Line vs. single-deck for PBS), and text label (never color alone)
- [x] `Pink Bus Route` pill renders on `R2`, `R3`, and `R9`, and live Karachi weather pill appears in the top bar
- [x] Headless transit arrival/weather/Crowd Tier seam tests and rendered `At This Stop` UI tests pass

## Comments

- Implemented on `feat/busbuddy-v1`. Verified via `npx tsc --noEmit` and `npx vitest run` (4 files, 25 tests passing).
