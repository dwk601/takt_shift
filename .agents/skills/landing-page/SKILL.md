---
name: landing-page
description: Covers takt_shift's public landing page, client-only WebGPU hero, /workspace route split, and route-aware application chrome.
---

# Public landing and workspace shell

The public product entry point is `/`. The scheduling sandbox lives at `/workspace` and its child routes, and is open to everyone without credentials. Keep this split explicit in route files and links.

## Public landing

- `src/routes/index.tsx` is public and has no loader, `loadSandbox()`, `getSessionUserId()`, or session reads of any kind.
- The one call to action is an "Open workspace" router Link to `/workspace` for everyone — no "Sign in", no "Checking session", no signed-out arm. The workspace needs no credentials.
- Keep the hero in the first viewport. Use the existing Geist faces and semantic CSS tokens from `src/styles.css`.
- The landing is a focused product entry point, not a second product dashboard or a collection of marketing sections.

## WebGPU hero

- `src/components/landing/hero-scene.tsx` is a client-only leaf. Three.js WebGPU and TSL must be loaded dynamically inside the browser effect; SSR must never initialize or touch WebGPU.
- Detect `navigator.gpu` before creating a renderer. If it is absent or `renderer.init()` rejects, show the styled static fallback and never leave a broken canvas.
- Build one factory or schedule scene, not a stock geometry demo. Keep the scene self-contained and use TSL through `three/tsl` for node materials where useful.
- Stop the animation loop on unmount, dispose every geometry and material, remove the canvas and event listeners, and guard every asynchronous continuation against an unmounted component.
- Honor `prefers-reduced-motion` by keeping the scene static when requested. Follow the third-party WebGPU guidance at `.agents/skills/webgpu-threejs-tsl/` and the design guidance at `.agents/skills/design-taste-frontend/`.

## Chrome and route boundaries

- `/` and `/sign-in` use minimal chrome: brand link and shared presentation controls only. Do not render the full workspace navigation or any Sign in / Sign out control in the header — the workspace is public and sign-in is never required.
- `/workspace/*` uses the full `AppNav`. Workspace navigation links must stay under `/workspace`.
- Preserve `ReviewBoundaryContext`, the root header `inert` and `aria-hidden` behavior, and the human-only approval click boundary.
- Register `PublicWebMcpBootstrap` only from hydrated, writable workspace routes. The landing and read-only revision pages must not bootstrap mutating tools.

## Verification

Regenerate routes after route moves with `npm run generate-routes`. Then run `npm run check` and `npx tsc --noEmit`. Inspect both light and dark token modes, anonymous navigation, WebGPU fallback, and reduced motion before shipping.
