---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it (and its spec, if any) from the issue tracker, state its title, and honor its `Tier`, `Batch`, and `Context7 APIs` metadata before starting. If the reference is ambiguous, ask.

Before writing the first failing test, query Context7 MCP for every SDK listed in `Context7 APIs` (and any external library touched by the change) per `GEMINI.md`.

Call the Skill tool with "tdd" where possible, at pre-agreed or ticket-specified seams.

Run typechecking (`npx tsc --noEmit`) and targeted single test files regularly. Run the full Vitest suite once at the end of a Complex task, batch boundary, or when touching shared core modules (Karachi transit math, `TelemetryStore`, `/api/chat`, or edge doorway sensor pipeline).

For Complex, shared-core/security, or batch-end changes, call the Skill tool with "code-review" to review the work. For isolated Simple/Medium tickets, perform a focused `git diff` self-review against acceptance criteria instead of spawning review subagents.

Update the ticket's `Status:` to `done` (and check off verified acceptance criteria) before committing your work to the current branch.
