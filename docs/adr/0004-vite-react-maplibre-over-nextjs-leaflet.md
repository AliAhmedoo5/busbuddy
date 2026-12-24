# Vite + React + MapLibre Over Next.js + Leaflet

BusBuddy is built with **Vite + React 19 + TypeScript + Tailwind CSS v4 + Vercel Serverless `/api/chat.ts`** (mirrored by a lightweight Vite dev middleware so `npm run dev` runs in one command) and **MapLibre GL JS + OpenFreeMap** free vector tiles (`dark` and `positron` styles), replacing the earlier Next.js App Router + Leaflet proposal.

## Considered Options

- **Next.js App Router + Leaflet raster tiles**: Rejected because ~95% of BusBuddy relies on strictly client-side APIs (WebGL maps, `TensorFlow.js`, `getUserMedia`, `<canvas>`, `MediaRecorder`, `BroadcastChannel`), making SSR boundaries friction-heavy with slower builds; Leaflet raster tiles look blurry and lack crisp 60fps vector styling and instant dark/light theme switching.

## Consequences

- Zero SSR hydration mismatches, instant HMR, fast Vercel builds, and effortless persistence of camera and fleet simulation state while switching between views.
- Crisp 60fps vector Karachi maps with zero API keys, billing, or watermarks.
