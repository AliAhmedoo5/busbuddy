# Gemini Native Audio with Token-Minimal Telegraph Replies

Voice input uses browser `MediaRecorder` (`audio/webm` on Chrome/Android, `audio/mp4` on iOS Safari, auto-capped at 12 seconds ≈ ≤384 tokens at 32 tok/s) sent as base64 `inlineData` to `/api/chat`, which calls `gemini-2.5-flash` via `@google/genai` in a **single fast round trip**. Gemini returns structured `{ action, language }` (extracting intent, origin, destination, stop, budget, and detected language `en | ur-roman | ur`); TypeScript then computes all routing, ETAs, fares, **Crowd Tiers**, and **Verdicts** deterministically (0 tokens) and formats the ≤35-word telegraph brief in the matching language (`maxOutputTokens: 120` on the Gemini extraction call), optionally read aloud via free browser `speechSynthesis`, with an instant deterministic keyless fallback that includes Urdu script stop/landmark aliases.

## Considered Options

- **Browser Web Speech API as primary**: Rejected because it fails on Firefox and many Safari setups and forces an `en-PK` vs `ur-PK` toggle that breaks Karachi Urdu + English code-switching.
- **Gemini Multimodal Live WebSocket audio**: Rejected due to higher quota burn, ephemeral token/proxy complexity, and fragility on hackathon Wi-Fi.
- **Letting Gemini compute routes, ETAs, and fares directly**: Rejected due to hallucination risk and excessive token cost.

## Consequences

- Commuters can speak natural mixed Urdu/English (*"Naya Nazimabad se Zaitoon Ashraf IT Park jana hai, R2 kitni bhari hai?"*) across modern mobile and desktop browsers with minimal token spend.
- Gemini never invents bus numbers, fares, or live **Occupancy** figures.
