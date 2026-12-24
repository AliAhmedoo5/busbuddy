# 10: Cross-View App Seam Verification, Accessibility & Resilience Audit

**What to build:** Complete BusBuddy's topmost **Rendered 4-View App Seam** integration tests across `/`, `/sensor`, `/control`, and `/demo`, verify `DESIGN.md` accessibility and responsive contracts, confirm every fallback in the 6-dependency resilience matrix, and validate a clean TypeScript check, full test suite, and production build.

**Blocked by:** 05 (On-Device Webcam & Media Upload Vision (COCO-SSD) + Real Device GPS), 08 (Judge Split-Screen Demo & QR Pairing Room Modal), 09 (Multimodal Gemini Voice & Text Assistant (/api/chat + Commuter Dock))

**Tier:** Medium

**Batch:** assistant-polish

**Context7 APIs:** None

**Status:** ready-for-agent

- [ ] Rendered 4-view integration tests exercise full cross-view journeys over an in-memory `TelemetryStore`: **Edge Sensor** overrides → Commuter **Verdict** shift → Control Room **Fleet Alert** → `Dispatch Relief Bus` → `Reset Demo`
- [ ] Accessibility and responsive checks verify `100dvh`, safe-area insets, `44×44px` coarse-pointer touch targets, always-dark LED/HUD surfaces in Daylight Mode, non-color-only **Crowd Tier** badges, single `<h1>` per view, `aria-live="polite"` / `role="alert"`, `prefers-reduced-motion`, and container queries
- [ ] Resilience matrix verification confirms graceful fallbacks for all 6 external dependencies: OSRM timeout, Open-Meteo error, OpenFreeMap blocked tiles, Gemini missing-key/`429`/timeout, Webcam/`COCO-SSD` error, and missing Firebase config
- [ ] `npx tsc --noEmit`, full `npx vitest run`, and production `npm run build` all pass with zero errors
