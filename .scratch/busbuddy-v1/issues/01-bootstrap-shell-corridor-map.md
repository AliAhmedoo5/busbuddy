# 01: Project Bootstrap, Design System Shell & Live 4-Bus Corridor Map

**What to build:** Stand up the BusBuddy web application shell across `/`, `/sensor`, `/control`, and `/demo` with the verified 6-**Corridor** Karachi transit catalog, Obsidian Dark ↔ Daylight theme switching, optional `EN | EN+اردو` bilingual toggle, an in-memory local `TelemetryStore` running 4 live buses immediately at second 0, and a smooth MapLibre GL JS vector map on `/` with an offline transit canvas fallback.

**Blocked by:** None (can start immediately)

**Tier:** Complex

**Batch:** commuter-core

**Context7 APIs:** vite, react, tailwindcss, maplibre-gl, vitest

**Status:** done

- [x] Vite + React 19 + TypeScript + Tailwind CSS v4 + Vitest + React Testing Library project setup runs cleanly (`npx tsc --noEmit` and `npx vitest run` pass)
- [x] Tailwind CSS v4 external `@import url(...)` declarations strictly precede `@import "tailwindcss"`
- [x] `DESIGN.md` tokens are implemented with a 1-click Obsidian Dark ↔ Daylight toggle syncing `<meta name="color-scheme">`, CSS tokens, and MapLibre `dark`/`positron` vector styles
- [x] Optional `EN | EN+اردو` toggle (English default) renders RTL Urdu script subtitles cleanly using logical CSS properties
- [x] Persistent root shell navigates across `/`, `/sensor`, `/control`, and `/demo` without dropping live simulation or store state
- [x] Verified 6-**Corridor** Karachi catalog (`GL`, `R1`, `R2`, `R3`, `R4`, `R9`) includes ordered stops with Urdu names, terminal headsigns, `hasPinkBus` flags (`R2`, `R3`, `R9`), and fleet specs (`31` seated / `49` standing / `80` max, clamp `105` for PBS; `40` seated / `110` standing / `150` max, clamp `195` for Green Line)
- [x] In-memory local `TelemetryStore` and 4-bus replay engine (`GL`, `R1`, `R2`, `R3`) animate buses smoothly on `/` at second 0 with marker interpolation between 3-second **Telemetry Packets**
- [x] OpenFreeMap tile failures degrade cleanly to a local dark/light transit canvas grid with **Corridors** and buses still animating
- [x] Headless catalog/store tests and initial rendered app shell seam tests pass

## Comments

- Implemented on `feat/busbuddy-v1`. Verified via `npx tsc --noEmit` and `npx vitest run` (2 files, 12 tests passing).
- Added `URL.createObjectURL` stub in `src/test/setup.ts` for jsdom compatibility with `maplibre-gl`.
- Skipped local `npm run build` per Global Rule 12 (remote CI/CD builds only).
