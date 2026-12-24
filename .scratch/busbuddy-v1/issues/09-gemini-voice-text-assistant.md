# 09: Multimodal Gemini Voice & Text Assistant (/api/chat + Commuter Dock)

**What to build:** Deliver the token-minimal multimodal voice and text assistant combining a single-round-trip `POST /api/chat` endpoint (plus matching Vite dev middleware), deterministic TypeScript transit computation and `≤ 35`-word telegraph replies, an instant keyless/error fallback across English, Roman Urdu, and Urdu script, and the persistent Commuter Voice & Text Dock that auto-syncs the map and route cards.

**Blocked by:** 03 (Plan Trip Multi-Leg Routing, Feeder Legs, Fair Rickshaw & Verdict)

**Tier:** Complex

**Batch:** assistant-polish

**Context7 APIs:** @google/genai, vite

**Status:** ready-for-agent

- [ ] Vercel serverless `POST /api/chat` and matching Vite dev middleware accept optional base64 `MediaRecorder` audio (`audio/webm` or `audio/mp4`, auto-capped at `12s`) or text alongside the compact stop/landmark dictionary
- [ ] Calls `gemini-2.5-flash` via `@google/genai` (`maxOutputTokens: 120`) in a single round trip returning structured `{ action: { mode, originId, destinationId, stopId, maxBudgetPkr }, language: "en" | "ur-roman" | "ur" }`
- [ ] Deterministic TypeScript computes all routing, ETAs, fares, **Crowd Tiers**, and **Verdicts** (`0` tokens) and formats a `≤ 35`-word telegraph brief in the detected language so Gemini never invents transit numbers
- [ ] Missing `GEMINI_API_KEY`, `429` rate limit, or `> 4s` timeout falls back instantly to a deterministic `≤ 35`-word responder matching English, Roman Urdu, and Urdu script aliases
- [ ] Persistent Commuter Voice & Text Dock offers a `44×44px` mic trigger (`12s` cap), text input, telegraph brief output, optional browser `speechSynthesis` toggle, and automatic map + route card synchronization
- [ ] Direct `/api/chat` handler seam tests (injectable `@google/genai` stub + missing-key / `429` / timeout cases) and Voice Dock UI tests pass
