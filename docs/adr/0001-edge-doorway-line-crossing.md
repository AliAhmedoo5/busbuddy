# Edge Doorway Line-Crossing Counting

BusBuddy counts passengers locally in the browser using an overhead **Doorway Crossing** tripwire (`IN +1 / OUT -1`) and emits only compact ~240-byte **Telemetry Packets** (0 bytes of video uploaded). We add a 12% dead-zone band and 1.2s per-track cooldown to prevent hover jitter, Horizontal/Vertical and Swap IN/OUT toggles for any camera mount, and automatic terminal **Occupancy** reset to clear drift. By default, `/sensor` runs an instant interactive doorway simulation fed through the same tracker; `TensorFlow.js COCO-SSD` is lazy-loaded only when the user enables Webcam or Media Upload, running inference on a downscaled `320×240` buffer at ~8–10 Hz while rendering the HUD smoothly at 30fps.

## Considered Options

- **Server-side video streaming**: Rejected because uploading raw passenger video violates privacy and saturates Karachi mobile 4G bandwidth.
- **In-cabin aisle headcount**: Rejected because standing crowds of 50+ passengers cause severe occlusion and unreliable counts.
- **Bundled multi-MB CCTV MP4 on initial load**: Rejected because large downloads and model weights slow first paint and are fragile if the camera angle confuses `COCO-SSD`.

## Consequences

- Single-camera prototypes track one doorway and reset drift at terminals; production two-door buses sum front and rear **Edge Sensors**.
- First-time solo judges see real line-crossing immediately without granting webcam permissions or downloading ML weights.
