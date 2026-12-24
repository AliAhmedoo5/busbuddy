# BusBuddy

## Adaptive Workflow & Efficiency Policy

Classify every task (or read its ticket `Tier`) before loading heavy skills or spawning subagents:

- **Simple** (copy tweaks, styling, config/chore, isolated UI/test fixes): Edit directly with minimal context. Skip `/grill-with-docs`, `/to-spec`, and `/code-review` subagents. Verify with `npx tsc --noEmit`, targeted Vitest file(s), and `git diff` self-review.
- **Medium** (single-module feature, UI view/component addition, extending an existing module): Brief inline plan -> `/tdd` -> implement -> update ticket `Status: done`. Verify with `npx tsc --noEmit`, affected Vitest file(s), and focused `git diff` self-review.
- **Complex** (new core modules, shared transit math, `TelemetryStore` / Firebase sync, `/api/chat` Gemini pipeline, edge doorway sensor pipeline, security-sensitive or cross-module changes): Use `/grill-with-docs` (only for unresolved decisions), `/to-spec`, `/to-tickets`, `/implement` (or `/implement-spec`), full Vitest suite, and independent `/code-review`.

### Execution Rules

- **Context-Affinity Batching**: Execute 2–4 related tickets sharing the same `Batch` seam in one session without `/clear` between them, keeping each ticket's acceptance criteria, verification, and commit independent. Run the full Vitest suite at batch boundaries (and immediately on shared transit math, `TelemetryStore`, `/api/chat`, or edge sensor pipeline changes).
- **Targeted Loading**: Read only the `docs/adr/` files and spec sections relevant to the current task. Do not re-explore unrelated modules when target files are known.
- **No Unnecessary Subagents**: One primary agent handles Simple, Medium, and single-seam tasks end-to-end. Reserve parallel `/code-review` subagents for Complex, shared-core/security, or batch-end reviews.

## Agent skills

### Coding standards & invariants

BusBuddy engineering guidelines, Context7 requirement, and hard project invariants live in `GEMINI.md`.

### Issue tracker

Local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default role strings (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.
