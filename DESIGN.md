# BusBuddy — Design System (`DESIGN.md`)

**Visual Direction:** D1 + D2 Karachi Bus Hybrid  
**Domain Docs:** [GLOSSARY.md](./GLOSSARY.md) · [Design Spec](./docs/superpowers/specs/2026-12-25-busbuddy-design.md)  
**Web Standards:** Enhanced with Modern Web Guidance (contrast, `color-scheme`, container queries, `dvh`, safe-area insets, accessibility, reduced motion)

---

## 1. Identity & Aesthetic Direction

Grounded in Karachi's real **Peoples Bus Service (PBS)** exterior crimson livery + amber LED front destination boards and **Green Line BRT** Breeze emerald stations + Wavetec RTPI platform displays.

- **Default Appearance — Obsidian Dark Asphalt:** High-contrast civic telemetry aesthetic tuned for night/indoor hackathon projection and glanceable outdoor legibility.
- **1-Click Dark ↔ Daylight Toggle:** Switches both CSS design tokens (via `<meta name="color-scheme">` and `light-dark()`) and MapLibre GL JS vector styles (`openfreemap.org/styles/dark` ↔ `openfreemap.org/styles/positron`).
- **Always-Dark Hardware Surfaces:** Recessed **Amber LED Matrix Boards** and the **Edge Sensor CCTV Monitor HUD** MUST remain dark even when the page is switched to Daylight Mode (`color-scheme: only dark`).

---

## 2. Color Tokens & Contrast Guarantees

### Surface & Neutral Palette

| Token | Dark (Obsidian Asphalt) | Daylight | Usage |
|---|---|---|---|
| `--surface-canvas` | `#0B0E11` | `#F5F7FA` | App shell background |
| `--surface-card` | `#131820` | `#FFFFFF` | Route cards, KPI tiles, side panel, bottom sheet |
| `--surface-interactive` | `#1C2330` | `#E8EDF4` | Chips, secondary buttons, hover/active rows |
| `--border-hairline` | `#263040` | `#CBD5E1` | Crisp `1px` borders on cards/badges (never shadow-only) |
| `--text-primary` | `#F3F6FA` | `#0F172A` | Primary headings, labels, body |
| `--text-secondary` | `#9AA6B8` | `#475569` | Metadata, helper text, subtitles |

### Fleet Livery & Hardware Accents

| Token | Hex | Text Color | Usage & WCAG Note |
|---|---|---|---|
| `--fleet-green-line` | `#009B55` | `#FFFFFF` | Full-bleed **Green Line BRT** card headers (`>= 19px` bold) |
| `--fleet-green-line-badge` | `#007A43` | `#FFFFFF` | Normal-size emerald badges/pills (`>= 4.5:1` contrast) |
| `--fleet-pbs-red` | `#D92332` | `#FFFFFF` | Full-bleed **Peoples Bus Service** (`R1–R9`) headers (`>= 4.9:1`) |
| `--fleet-pink-bus` | `#DB2777` | `#FFFFFF` | `Pink Bus Route` pill on `R2`, `R3`, `R9` (`>= 4.6:1`) |
| `--led-surface` | `#0A0D10` | — | Always-dark recessed LED matrix background |
| `--led-bezel` | `#272214` | — | Subtle recessed LED housing border |
| `--led-amber` | `#FBBF24` | on `#0A0D10` | Glowing amber ETA countdown & destination strip |
| `--led-amber-dim` | `#F59E0B` | on `#0A0D10` | Secondary LED labels & urgency border |
| `--grab-bar-yellow` | `#FACC15` | `#0B0E11` | Subtle bus grab-bar accent frame around CCTV monitor |
| `--tripwire-blue` | `#38BDF8` | — | Electric-blue doorway tripwire line inside CCTV HUD |

### Seat-Anchored Crowd Tier Semantic Tokens (Never Color Alone)

Every **Crowd Tier** badge MUST combine color + explicit icon/glyph + segmented occupancy bar + vehicle silhouette + text label (WCAG 1.4.1 Use of Color):

| Crowd Tier | PBS (`31/80`) | Green Line (`40/150`) | Color | Required Non-Color Pairing |
|---|---|---|---|---|
| **Seats Free** | `0–27` | `0–36` | `#10B981` | Open-seat glyph + green bar + `Seats Free` |
| **Standing Room** | `28–53` | `37–89` | `#F59E0B` | Standing-figure glyph + amber bar + `Standing Room` |
| **Crowded** | `54–68` | `90–127` | `#F97316` | Dense-crowd glyph + orange bar + `Crowded` |
| **Packed / Overloaded** | `69+` | `128+` | `#EF4444` | Warning triangle + red bar + `Overloaded (+X)` if `> maxCapacity` |

### Theme & Forced Colors Architecture

```css
:root {
  color-scheme: light dark;
  --surface-canvas: light-dark(#F5F7FA, #0B0E11);
  --surface-card: light-dark(#FFFFFF, #131820);
  --text-primary: light-dark(#0F172A, #F3F6FA);

  &:has(> head > meta[name="color-scheme"][content="dark"]) {
    color-scheme: dark;
  }
  &:has(> head > meta[name="color-scheme"][content="light"]) {
    color-scheme: light;
  }
}

.hardware-led,
.sensor-hud {
  color-scheme: only dark;
  background-color: #0A0D10;
  color: #FBBF24;
}
```

- Provide `@media (prefers-color-scheme: dark)` fallbacks alongside `light-dark()`.
- Wrap dynamic foreground colors in `contrast-color()` inside `@supports (color: contrast-color(red))` with static WCAG-passing fallbacks.
- Maintain `1px` borders on all cards, pills, and alert items so `@media (forced-colors: active)` preserves hierarchy.

---

## 3. Typography & Bilingual LTR/RTL

| Role | Font Family | Scale & Style |
|---|---|---|
| **Display / Headings** | `Space Grotesk` | `clamp(1.125rem, 1rem + 0.8vw, 1.5rem)`, `700`, `-0.02em`, `text-wrap: balance` |
| **Body / UI** | `Inter` | `0.875rem–1rem`, unitless `line-height: 1.5`, `text-wrap: pretty` |
| **LED / Telemetry / Fares** | `JetBrains Mono` | `0.75rem–1.5rem`, `600–700`, `font-variant-numeric: tabular-nums` |

- Use `rem` (never `px`) for font sizes so browser zoom and OS text-scale preferences work cleanly up to 200%.
- Use `min-block-size` (never fixed `height`) on buttons, tabs, badges, and cards containing text so WCAG 1.4.12 text spacing never clips.
- Optional Urdu toggle (`EN | EN+اردو`, English default): wrap Urdu stop/landmark subtitles in `<span lang="ur" dir="rtl">بلوچ کالونی</span>` and use CSS logical properties (`margin-inline-start`, `padding-inline`, `text-align: start`) so LTR and RTL align cleanly.

---

## 4. Layout, Form-Factor & Responsive Rules

- **Viewport Sizing:** Use `100dvh` / `100dvw` for full-bleed map views and mobile bottom sheets so mobile browser toolbars never crop content.
- **Safe-Area Insets:** Pad fixed headers, mobile bottom sheets, Gemini voice dock, and mobile sensor action bars with `env(safe-area-inset-*)` and matching `scroll-padding-bottom`.
- **Touch Targets:** Minimum `24×24px` desktop; minimum `44×44px` on `@media (pointer: coarse)` (mobile phones and paired QR camera controls).
- **Container Queries:** Declare named `container-type: inline-size` on Route Cards, Edge Sensor HUD, and Split-Screen panes so the exact same components adapt smoothly across `/`, `/sensor`, and `/demo`.
- **Media Stability:** Reserve `aspect-ratio: 16 / 9` on the **Edge Sensor** CCTV canvas to prevent CLS.
- **Semantics & Accessibility:**
  - Single `<h1>` per view; proper landmarks (`<header>`, `<nav aria-label="Primary">`, `<main>`, `<aside>`).
  - Use native `<dialog>` (`showModal()`) for the **Pairing Room** QR modal.
  - Use debounced `aria-live="polite"` for live ETA/Verdict updates and `role="alert"` for critical **Fleet Alerts**.
- **Motion:** Compositor-only transitions (`opacity`, `transform`) gated behind `@media (prefers-reduced-motion: no-preference)`. Zero flashes `> 3 Hz`. Include visible pause/reset controls for simulated doorway playback.

---

## 5. Component Inventory

1. **Top Navigation Bar:** `BusBuddy KARACHI` dual Red/Green bus badge, 4 route tabs (`Commuter` | `Edge Sensor` | `Control Room` | `Judge Split`), live Karachi weather pill, `EN | EN+اردو` toggle, Dark/Daylight toggle, `Pair Phone` QR CTA, and `Reset Demo`.
2. **Fleet Livery Route Card:** Full-bleed header in Green Line Emerald (`#009B55`) or PBS Crimson (`#D92332`), optional `Pink Bus Route` pill (`#DB2777`), recessed Amber LED ETA box (`05 MIN` / `07 MIN`, switching to `IN 45S` when `< 2 min`), vehicle silhouette (2-section articulated for GL `40/150`; single-deck for PBS `31/80`), segmented **Crowd Tier** bar + icon, fare slab badge, and **Verdict** strip (`WAIT` / `BORDERLINE` / `SWITCH` + fair rickshaw comparison).
3. **Edge Sensor CCTV HUD:** Always-dark recessed Amber LED destination strip (`R2-04 • BALOCH COLONY → INDUS`), 16:9 doorway viewfinder framed by `#FACC15` yellow grab-bar accent, electric-blue tripwire line (`Horizontal ↔ Vertical`, `Swap IN/OUT`), green `↑ IN` / red `↓ OUT` badges, live HUD counters (`IN`, `OUT`, `ONBOARD`, `FPS`, `km/h`), camera source tabs (`Simulated Doorway` | `My Webcam` | `Upload Media`), Stage Override buttons (`+1`, `-1`, `+5`, `-5`, `Rush Hour +15`, `Reset`), and privacy footer (`238 B Telemetry Packet • 0 B video uploaded`).
4. **Gemini Voice & Text Dock:** Persistent compact dock with `44×44px` mic trigger (`MediaRecorder` 12s cap), text input (English / Roman Urdu / Urdu script), query chip, and concise ≤35-word telegraph brief.
5. **Control Room Triage & Fleet Deck:** 4-tile Global KPI Strip (`Active Buses`, `Total Live Riders`, `Open Fleet Alerts`, `Corridor Health`), 70% MapLibre fleet map (6 bidirectional corridors, stale buses dimmed to 50%), 30% **Fleet Alerts** inbox (`Overcrowding` → `Dispatch Relief Bus`, `Bus Bunching` → `Hold Trailing Bus`, `Stale Sensor`), accessible **Live Fleet Table**, and compact **Telemetry Packet** stream log.
6. **QR Pairing Room Modal:** Native `<dialog>` rendering scannable `?room=KHI-XXXX&bus=R2-04&cam=live` QR code with copy-link action and sync mode note (`Firebase Pairing Room` vs `Local BroadcastChannel`).

---

## 6. 4-View Blueprint

- **`/` — Commuter App (Mobile-First):** Full-bleed vector map with collapsible bottom sheet (`At This Stop` | `Plan Trip`), 3 scenario chips, **Feeder Leg** indicator, Fleet Livery cards, **Verdict**, and sticky Gemini Voice Dock.
- **`/sensor` — Edge Sensor Studio & Paired Phone HUD:** Always-dark CCTV viewfinder, dynamic **Corridor** / **Bus ID** / direction selector, `Real GPS` vs `Route Replay` speed (`GPS Speed Only (Indoor)` safeguard), tripwire toggles, `44×44px` Stage Override pad, and live packet byte meter.
- **`/control` — Transit Control Room (Desktop-First):** KPI strip, 70/30 map + actionable **Fleet Alerts** inbox, Live Fleet Table, and Telemetry Packet stream.
- **`/demo` — Judge Split-Screen Demo (Desktop-First):** Left 50% live **Edge Sensor** Studio + right 50% reactive **Commuter App** + **QR Pairing Room** trigger.
