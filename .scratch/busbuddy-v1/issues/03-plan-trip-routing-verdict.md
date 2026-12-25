# 03: Plan Trip Multi-Leg Routing, Feeder Legs, Fair Rickshaw & Verdict

**What to build:** Deliver the `Plan Trip` commuter experience on `/` so commuters can choose any Karachi stop or off-corridor landmark (in English, Roman Urdu, or Urdu script) or click the *Naya Nazimabad → Zaitoon Ashraf IT Park* and *University Rd → Clifton* scenario chips to see direct or 1-transfer bus routes, honest **Feeder Legs**, official 2025/2026 slab fares, fair rickshaw comparisons, and an actionable `WAIT` / `BORDERLINE` / `SWITCH` **Verdict**.

**Blocked by:** 02 (At This Stop Live Arrival Board, Crowd Tiers & Geofenced ETAs)

**Tier:** Complex

**Batch:** commuter-core

**Context7 APIs:** None

**Status:** done

- [x] 10 curated Karachi landmarks (including *Naya Nazimabad*, *Zaitoon Ashraf IT Park*, *Saylani Head Office*, *KU*, *NED*, *FAST-NUCES*, *IBA Main*, *Saddar*, *Dolmen Mall Clifton*, and *Jinnah Hospital*) resolve across English, Roman Urdu, and Urdu script aliases to nearest trunk stop **Feeder Legs**
- [x] Direct and 1-transfer BFS router computes total door-to-door time including `4 min` transfer time and classifies **Feeder Legs** as walking (`≤ 0.8 km`) or local feeder rickshaw (`> 0.8 km`)
- [x] Official 2025/2026 fares apply accurately: PBS (`Rs. 80` for `≤ 15 km`, `Rs. 120` for `> 15 km`) and Green Line BRT distance slabs (`≤ 4 km: Rs. 15`, `4–8: Rs. 25`, `8–12: Rs. 35`, `12–16: Rs. 45`, `> 16: Rs. 55`)
- [x] Multi-leg **Crowd Tier** risk reports the worst (highest) tier across all bus legs, never averaged
- [x] Fair rickshaw engine queries OSRM with a `2.5s` timeout falling back to `Haversine × 1.3`, applies a `1.2×` multiplier during peak hours (`08:00–10:30` & `17:00–20:30` PKT, Mon–Sat) or rain, clamps `low = max(150, round((100 + 35·km) × mult))` and `high = max(170, round((100 + 45·km) × mult))`, and renders a 1-line breakdown
- [x] **Verdict** engine outputs `WAIT` (`≤ 15 min` wait and not `Packed / Overloaded`, showing PKR saved vs. rickshaw), `SWITCH` (`Packed / Overloaded` or `> 20 min` wait), or `BORDERLINE` otherwise
- [x] `/` `Plan Trip` tab works in a swipeable/collapsible mobile bottom sheet on `< 640px` and a floating side panel on desktop, with *Naya Nazimabad → Zaitoon Ashraf IT Park* and *University Rd → Clifton* scenario chips wired end-to-end
- [x] Headless routing/fare/rickshaw/**Verdict** seam tests and rendered `Plan Trip` UI tests pass

## Comments

- Implemented on `feat/busbuddy-v1`. Verified via `npx tsc --noEmit` and `npx vitest run` (6 files, 37 tests passing).
- Adjusted initial replay seed positions for `GL-02` and `R2-04` so the flagship *Naya Nazimabad → Zaitoon Ashraf IT Park* route uses live `GL-02` and `R2-04` telemetry rather than falling back to scheduled estimates.
