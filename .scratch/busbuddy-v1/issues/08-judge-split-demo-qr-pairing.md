# 08: Judge Split-Screen Demo & QR Pairing Room Modal

**What to build:** Deliver the `/demo` Split-Screen Judge Demo placing the live **Edge Sensor** Studio side-by-side with the reactive Commuter App, plus a native `<dialog>` QR **Pairing Room** modal that generates a scannable pairing link to turn any phone into an isolated live **Edge Sensor** feeding the viewer's laptop.

**Blocked by:** 03 (Plan Trip Multi-Leg Routing, Feeder Legs, Fair Rickshaw & Verdict), 04 (Edge Sensor Studio, Doorway Crossing Counter & Simulated Doorway), 07 (Room-Scoped Dual-Adapter TelemetryStore (BroadcastChannel + Firestore Pairing Room))

**Tier:** Medium

**Batch:** fleet-demo-sync

**Context7 APIs:** None

**Status:** ready-for-agent

- [ ] `/demo` renders a desktop-first split-screen view (stacking cleanly on narrow screens via container queries) with live `/sensor` on the left and reactive `/` Commuter App on the right
- [ ] Triggering **Doorway Crossings**, Stage Overrides, or speed changes in the left pane visibly updates Commuter ETAs, **Crowd Tiers**, and **Verdicts** in the right pane in real time
- [ ] `Pair Phone` CTA opens a native `<dialog>` (`showModal()`) QR **Pairing Room** modal displaying a scannable `?room=KHI-XXXX&bus=R2-04&cam=live` QR code, copy-link button, and explicit sync-mode indicator (`Firebase Pairing Room` vs. `Local BroadcastChannel`)
- [ ] Opening `/sensor` with `?room=...&bus=...&cam=live` query parameters automatically joins that **Pairing Room** and pre-fills the selected bus identity and live camera input
- [ ] `Reset Demo` clears session state cleanly across both panes and active **Pairing Room** control state
- [ ] Rendered `/demo` and QR **Pairing Room** modal seam tests pass
