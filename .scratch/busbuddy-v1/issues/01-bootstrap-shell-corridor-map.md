# 01: Project Bootstrap, Design System Shell & Live 4-Bus Corridor Map

**What to build:** Stand up the BusBuddy web application shell across `/`, `/sensor`, `/control`, and `/demo` with the verified 6-**Corridor** Karachi transit catalog, Obsidian Dark ↔ Daylight theme switching, optional `EN | EN+اردو` bilingual toggle, an in-memory local `TelemetryStore` running 4 live buses immediately at second 0, and a smooth MapLibre GL JS vector map on `/` with an offline transit canvas fallback.

**Blocked by:** None (can start immediately)

**Tier:** Complex

**Batch:** commuter-core

**Context7 APIs:** vite, react, tailwindcss, maplibre-gl, vitest

**Status:** ready-for-agent

- [ ] Vite + React 19 + TypeScript + Tailwind CSS v4 + Vitest + React Testing Library project setup runs cleanly (`npx tsc --noEmit` and `npx vitest run` pass)
- [ ] Tailwind CSS v4 external `@import url(...)` declarations strictly precede `@import "tailwindcss"`
- [ ] `DESIGN.md` tokens are implemented with a 1-click Obsidian Dark ↔ Daylight toggle syncing `<meta name="color-scheme">`, CSS tokens, and MapLibre `dark`/`positron` vector styles
- [ ] Optional `EN | EN+اردو` toggle (English default) renders RTL Urdu script subtitles cleanly using logical CSS properties
- [ ] Persistent root shell navigates across `/`, `/sensor`, `/control`, and `/demo` without dropping live simulation or store state
- [ ] Verified 6-**Corridor** Karachi catalog (`GL`, `R1`, `R2`, `R3`, `R4`, `R9`) includes ordered stops with Urdu names, terminal headsigns, `hasPinkBus` flags (`R2`, `R3`, `R9`), and fleet specs (`31` seated / `49` standing / `80` max, clamp `105` for PBS; `40` seated / `110` standing / `150` max, clamp `195` for Green Line)
- [ ] In-memory local `TelemetryStore` and 4-bus replay engine (`GL`, `R1`, `R2`, `R3`) animate buses smoothly on `/` at second 0 with marker interpolation between 3-second **Telemetry Packets**
- [ ] OpenFreeMap tile failures degrade cleanly to a local dark/light transit canvas grid with **Corridors** and buses still animating
- [ ] Headless catalog/store tests and initial rendered app shell seam tests pass
