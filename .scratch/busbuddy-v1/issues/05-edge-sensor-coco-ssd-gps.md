# 05: On-Device Webcam & Media Upload Vision (COCO-SSD) + Real Device GPS

**What to build:** Extend `/sensor` so operators can switch from Simulated Doorway to live Webcam or uploaded Photo/Video using lazy-loaded on-device `TensorFlow.js COCO-SSD` detection (with zero video uploaded and clean fallback on error) and opt into Real Device GPS speed with an indoor off-corridor safeguard.

**Blocked by:** 04 (Edge Sensor Studio, Doorway Crossing Counter & Simulated Doorway)

**Tier:** Complex

**Batch:** edge-sensor

**Context7 APIs:** @tensorflow/tfjs, @tensorflow-models/coco-ssd

**Status:** ready-for-agent

- [ ] `TensorFlow.js` and `COCO-SSD` are lazy-loaded only when the user selects My Webcam or Upload Photo/Video (no ML download on initial page load)
- [ ] On-device inference runs on a downscaled `320×240` offscreen buffer at `~8–10 Hz` while the HUD renders smoothly at `30fps`, feeding detected person centroids into the existing **Doorway Crossing** counter with `0` bytes of video uploaded
- [ ] My Webcam mode supports rear/front camera toggle and iOS Safari-safe inline playback (`playsInline muted autoPlay`)
- [ ] Denied webcam permissions or model load failures display a clear inline recovery notice and allow instant switch back to Simulated Doorway or Stage Overrides
- [ ] Real Device GPS mode computes live speed from `coords.speed × 3.6`, falling back to Haversine distance over `Δt` when speed is `null`, and displaying `0 km/h (At Rest)` when stationary
- [ ] When `real-gps` coordinates are `> 2 km` away from the active **Corridor** polyline, the bus marker stays pinned to its last polyline position and displays `GPS Speed Only (Indoor)` while keeping live device speed
- [ ] Stubbed webcam/model/geolocation seam tests verify detection feed integration, error recovery, and indoor GPS safeguard behavior
