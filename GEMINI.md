# BusBuddy — Agent Coding Guidelines

Concise engineering contract for building and maintaining BusBuddy.

## 1. Documentation First (Context7 MCP)

Before writing or modifying code that uses any external library, framework, or SDK (`maplibre-gl`, React 19, Vite, Tailwind CSS v4, `@google/genai`, TensorFlow.js / `@tensorflow-models/coco-ssd`, Firebase), query **Context7 MCP** (`resolve-library-id` → `query-docs`) against the installed version. Verify imports, options, and API signatures from fetched docs rather than relying on memory.

## 2. Usability & Correctness Judgment

Pause and evaluate every piece of code as you write it:

- **Judge usability first:** Confirm the behavior works for real commuters and live demo judges—accurate Karachi domain math, dynamic live telemetry (zero hardcoded sensor readouts), and graceful offline/API fallbacks.
- **Keep it right and minimal:** When an approach feels brittle, confusing, or redundant, simplify or replace it immediately rather than patching around it.
- **Verify changes directly:** Run relevant checks/tests before declaring work done.

## 3. Modular, Reusable Functions (Fast & Durable)

Build small, cohesive units instead of long continuous blocks of inline code:

- **Extract reusable functions and hooks:** Put shared transit math, formatting, polyline interpolation, validation, and state helpers into single-source-of-truth modules so edits propagate cleanly and pure functions stay easy to unit-test.
- **Compose small UI primitives:** Reuse shared components across `/`, `/sensor`, `/control`, and `/demo` rather than duplicating markup.
- **Design for durable speed:** Minimize unnecessary re-renders, keep map/canvas animation loops lightweight, and guard external requests (`OSRM`, `Open-Meteo`, `/api/chat`) with explicit timeouts and deterministic fallbacks.

## 4. Context Pointers

- **Domain vocabulary:** [GLOSSARY.md](GLOSSARY.md) — consult when naming types, UI labels, or docs.
- **Architecture & algorithms:** [docs/superpowers/specs/2026-12-25-busbuddy-design.md](docs/superpowers/specs/2026-12-25-busbuddy-design.md) and [docs/adr/](docs/adr/) — consult before changing telemetry schemas, routing, fares, or crowd formulas.
- **Visual tokens & Stitch screens:** [DESIGN.md](DESIGN.md) and [docs/stitch/](docs/stitch/) — consult before implementing or styling UI views.
- **Adaptive workflow, batching & issue tracking:** [AGENTS.md](AGENTS.md) — consult for Simple/Medium/Complex tiers, Context-Affinity Batching, and ticket conventions.

## 5. Key Project Invariants

- **Tailwind CSS v4 import order:** Place external `@import url(...)` strictly before `@import "tailwindcss";`.
- **Privacy-first edge counting:** Keep doorway person counting 100% on-device; transmit only compact (~240 B) Telemetry Packets with 0 bytes of video uploaded.
- **Always-dark hardware surfaces:** Keep recessed Amber LED matrix boards and the Edge Sensor CCTV HUD locked to `color-scheme: only dark` even in Daylight Mode.
