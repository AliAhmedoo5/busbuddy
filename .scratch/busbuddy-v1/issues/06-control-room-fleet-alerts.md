# 06: Transit Control Room, Fleet Alerts & Relief Bus Dispatch

**What to build:** Deliver the desktop-first `/control` Transit Control Room giving dispatchers a live KPI strip, a 70% fleet map that dims stale buses, a 30% actionable **Fleet Alert** inbox (with 1-click relief bus dispatch), an accessible Live Fleet Table, and a compact **Telemetry Packet** stream.

**Blocked by:** 02 (At This Stop Live Arrival Board, Crowd Tiers & Geofenced ETAs)

**Tier:** Medium

**Batch:** fleet-demo-sync

**Context7 APIs:** maplibre-gl

**Status:** done

- [x] Pure **Fleet Alert** engine detects Overcrowding (`occupancy > 85%` of `maxCapacity`), Bus Bunching (`2` buses on the same **Corridor** and direction within `< 800m`), and Stale Sensor (`> 30s` since last heartbeat)
- [x] `/control` renders a Global KPI strip (`Active Buses`, `Total Live Riders`, `Open Fleet Alerts`, `Corridor Health`)
- [x] 70% MapLibre fleet map shows directional live bus markers across the 6 **Corridors** and dims stale buses (`> 30s`) to 50% opacity
- [x] 30% actionable **Fleet Alert** inbox announces critical alerts via `role="alert"` and displays a hold-trailing-bus recommendation on Bus Bunching alerts
- [x] 1-click `Dispatch Relief Bus` on Overcrowding alerts spawns `<route>-RELIEF` at `0/maxCapacity` (`Seats Free`) on that **Corridor**, strictly capped at 1 relief bus per **Corridor** per active session
- [x] Accessible Live Fleet Table and compact **Telemetry Packet** stream log display live video-free metrics across the fleet
- [x] Headless **Fleet Alert** seam tests and rendered `/control` UI tests pass
