# Room-Scoped Dual-Adapter Telemetry Store

Real-time sync is abstracted behind a `TelemetryStore` adapter that defaults solo visitors to a local browser session (`BroadcastChannel("busbuddy-local")` + persistent root client store, so side-by-side tabs on one laptop stay synced without touching the cloud). Only when a user explicitly opens a QR **Pairing Room** (`?room=CODE`)—and Firebase environment variables are configured—does the adapter sync via room-scoped Firebase Firestore documents (`rooms/{roomId}/buses/{busId}` plus a lightweight `rooms/{roomId}/control/state` doc carrying `{ resetEpoch, reliefBuses[] }` so laptop `Reset Demo` and `Dispatch Relief Bus` propagate cleanly back to a paired phone).

## Considered Options

- **Shared global Firestore bus documents**: Rejected because BusBuddy has no user login; two simultaneous Devpost judges opening the deployed URL would overwrite each other's live `R2-04` bus state.
- **Firestore-only with no local fallback**: Rejected because keyless local development and unconfigured deployments would break immediately instead of functioning cleanly.

## Consequences

- Solo judges never collide with each other on the deployed Vercel site.
- A judge scanning the QR pairing code turns their phone into a live **Edge Sensor** feeding only their own laptop's **Pairing Room**.
