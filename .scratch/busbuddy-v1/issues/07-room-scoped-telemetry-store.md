# 07: Room-Scoped Dual-Adapter TelemetryStore (BroadcastChannel + Firestore Pairing Room)

**What to build:** Upgrade `TelemetryStore` to the full room-scoped dual-adapter architecture so solo visitors stay isolated in a local browser session (`BroadcastChannel` cross-tab sync) by default, while QR **Pairing Rooms** (`?room=CODE`) synchronize live phone-to-laptop **Telemetry Packets** and laptop-to-phone control commands (`Reset Demo`, `Dispatch Relief Bus`) via room-scoped Firebase Firestore when configured.

**Blocked by:** 04 (Edge Sensor Studio, Doorway Crossing Counter & Simulated Doorway), 06 (Transit Control Room, Fleet Alerts & Relief Bus Dispatch)

**Tier:** Complex

**Batch:** fleet-demo-sync

**Context7 APIs:** firebase

**Status:** ready-for-agent

- [ ] Unified `TelemetryStore` adapter interface supports local mode (`BroadcastChannel("busbuddy-local")` + root client store) by default so solo sessions never collide and side-by-side laptop tabs stay synced with zero cloud writes
- [ ] When `?room=CODE` is active and Firebase environment variables are configured, adapter switches to room-scoped Firestore documents at `rooms/{roomId}/buses/{busId}` and `rooms/{roomId}/control/state` (`{ resetEpoch, reliefBuses[] }`)
- [ ] Laptop `Reset Demo` increments `resetEpoch` and `Dispatch Relief Bus` updates `reliefBuses[]`, propagating cleanly to paired `/sensor` phones without being overwritten by the phone's next 3-second **Telemetry Packet**
- [ ] Missing Firebase environment variables or offline Firestore errors fall back seamlessly to the local `BroadcastChannel` adapter with zero broken screens
- [ ] Injected-transport seam tests verify room isolation, bidirectional control-state propagation, and keyless local fallback
