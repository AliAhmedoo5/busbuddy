# 04: Edge Sensor Studio, Doorway Crossing Counter & Simulated Doorway

**What to build:** Deliver the `/sensor` **Edge Sensor** Studio with a browser-local **Doorway Crossing** counter (`IN +1 / OUT -1`), an instant zero-permission Simulated Doorway mode, an always-dark hardware CCTV HUD showing live metrics and exact **Telemetry Packet** byte size, dynamic bus identity and route-replay speed controls, and touch-friendly Stage Override buttons streaming directly into `TelemetryStore`.

**Blocked by:** 01 (Project Bootstrap, Design System Shell & Live 4-Bus Corridor Map)

**Tier:** Complex

**Batch:** edge-sensor

**Context7 APIs:** None

**Status:** ready-for-agent

- [ ] Pure headless **Doorway Crossing** counter handles normalized centroid sequences with nearest-centroid matching, a `12%` dead-zone band, `1.2s` per-track cooldown, `Horizontal ↔ Vertical` orientation toggle, `Swap IN/OUT` toggle, overload clamping (`0..overloadClamp`), automatic terminal reversal reset, and manual Reset clearing `IN`/`OUT` counters
- [ ] `/sensor` renders an always-dark (`color-scheme: only dark`) `16:9` CCTV HUD framed by a `#FACC15` grab-bar accent, recessed Amber LED destination strip, electric-blue tripwire line with green `↑ IN` / red `↓ OUT` badges, live `IN`/`OUT`/`ONBOARD`/`FPS`/`km/h`, and exact `~240 B • 0 B video uploaded` meter
- [ ] Simulated Doorway is the default instant zero-permission input (`Normal | Rush Hour | Alighting` presets with pause and reset controls) fed through the real **Doorway Crossing** counter
- [ ] Dynamic **Corridor**, Bus ID, and direction selectors work alongside Live Route Replay speed presets (`Cruising | Traffic Jam | Stopped`)
- [ ] `44×44px` Stage Override pad (`+1`, `-1`, `+5`, `-5`, `Rush Hour +15`, `Reset`) updates live **Occupancy** immediately
- [ ] Compact `~240`-byte **Telemetry Packets** (`source: "live-sensor"`) publish every `3s` with immediate override/burst updates throttled to `≤ 1 packet/s` and `0` bytes of video uploaded
- [ ] Headless **Doorway Crossing** counter seam tests and rendered `/sensor` UI tests pass
