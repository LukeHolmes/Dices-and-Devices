# AGENTS.md

## Cursor Cloud specific instructions

This is a single-file browser game (`index.html`) with no build step or runtime package dependencies. **Phase 7 (Vite split) is deferred** — do not merge or prioritize; game stays on monolith `index.html` until Luke says otherwise. Optional spike: branch `cursor/phase-7-vite-split-048e` / PR #44 (`docs/phase-7-module-split.md`). `package.json` provides dependency-free Node test commands. React 18, Babel, and Tailwind CSS are loaded from CDNs at runtime.

### Running the app

Serve the project root with any static HTTP server:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080/index.html` in Chrome.

### Lint / Test / Build

Run `npm run check` using Node 22+; no install is needed. **Phone portrait** (360×640, 390×844, 412×915) and **landscape phone** (844×390) layout/smoke checks are **non-blocking** by default (`PHONE_PORTRAIT_BLOCKING=0`). Set `PHONE_PORTRAIT_BLOCKING=1` to fail on those viewports again. **Blocking** layout/smoke viewports: 768×1024, 1024×768, 1366×768, 1920×1080. `npm run check:fast` prints a `phone (non-blocking)` warning section via `scripts/check-fast-report.cjs`. Pure rules live in the inline `gutterbones-rules` script and JSX remains in the Babel block. Tests execute production helpers and selected action bodies. Known-issue audit success means existing failures were reproduced, not fixed. See `docs/testing.md` for strict checks, limitations, and the browser checklist. There is no build or linter step.

### Key gotchas

- The app requires internet access to load CDN resources (React, Babel, Tailwind, Google Fonts). Without connectivity the page will not render.
- Opening `index.html` via `file://` may fail in some browsers due to CORS restrictions on CDN scripts; always use an HTTP server.
- **Persona art:** Operator portraits load from `assets/personas/` (`street-rat.png`, `hustler.png`, `enforcer.png`, `card-counter.png`, etc.) when you serve the project root. See `assets/README.md`.
- **Boss art:** Per-boss WebP portraits under `assets/art/bosses/` (`bouncer.webp`, `crooked-cop.webp`, `informant.webp`, `loan-shark.webp`, `junkie.webp`, `the-raid.webp`), set by `portraitSrc` in `index.html`. The older `assets/bosses/*.png` files are archived under `assets/_archive/legacy-png/` (moved, not deleted, GV-33 28 Dec 2026). Same serving rule as personas.
- **Playfield scene:** The dice lane uses `assets/art/scenes/alley-playfield.webp` as a layered background (see `#root-gutterbones .felt-surface` in `index.html`). Replace that file to reskin the alley.
- **Meta descent scene:** Operator lineup and Safehouse use `assets/art/scenes/stairwell-descent.webp` behind the global grain/vignette (`.meta-stairwell-backdrop`). Replace that file to reskin the descent framing.
- **Victory escape scene:** The win screen uses `assets/art/scenes/the-escape.webp` as `.victory-escape-backdrop` (full viewport under the ticket card and cash rain).
- **Shop counting cash:** The Back Alley shop uses `assets/art/scenes/counting-cash.webp` as `.shop-counting-cash-backdrop` behind the shop columns.
- **Busted / rap sheet:** The loss flow’s arrest record (`RAP_SHEET`) uses `assets/art/scenes/busted.webp` as `.rap-busted-backdrop` behind the manila card.
- **Gamble:** `assets/art/scenes/gamble-double-or-nothing.webp` as `.gamble-backdrop` during `GAMBLE`.
- **Carving / The Mod:** `assets/art/scenes/the-mod-bench.webp` as `.carving-mod-backdrop` during `CARVING`.
- **Boss intro:** Shared `assets/art/scenes/boss-turf-pressure.webp` as `.boss-intro-backdrop` under the turf-war card (plus dim layer and blinds). Lazy-loaded on first boss intro (not preloaded on title).
- **Story panels (Phase 4):** Arc E (Witness) uses `assets/panels/witness/*.webp` with captions from `gutterbones-story`; missing images skip silently. Run saves include `arcId` (default `witness`).
- **Archived legacy PNG art (GV-33, 28 Dec 2026):** 20 unused legacy PNGs (6 `assets/bosses/`, witness `r3.png` to `r8.png`, 8 `assets/scenes/`) were moved, not deleted, to `assets/_archive/legacy-png/`, keeping their relative paths. The game does not load them. The dice, persona, hand and witness prologue/r2/bust/victory PNGs stay where they are.
- **Audio:** Procedural Web Audio lives in `assets/audio/gutterbones-audio.js` (`window.GutterbonesAudio`). Settings persist under `gutterbones1977:settings:v1`.
- **Synergy chains:** Compounding chains use `SYNERGY_TUNING.enabled` in `index.html` (on by default after Phase 2). Juice: staggered breakdown (lifetime scales with chain events via `getScoreOverlayLifetimeMs`), dice-lane links, category stingers, slot-aware payout preview tint. Dev panel (Ctrl+Shift+D on localhost): **LOAD SYNERGY DEMO LANE** (blood ripple) and **LOAD MULTI-CHAIN DEMO** (ghost echo + wire feed) for chain stagger QA; breakdown lifetime scales with chain steps / depth via `getScoreOverlayLifetimeMs`. **Shop/path (Phase 3):** `nextShopTag` / `routeModifiers` from `GutterbonesRoutes.pathPickEffects`; tagged `generateShop`, build-biased slot, carve adjacency UI. **Tier-3 hardware (Phase 5):** Fuse Box, Mirror Rig, Debt Collector, Hot Streak Coil via Safehouse **Backroom Rig Shop**; Weighted Core +20 on Triad when chains enabled. **Blueprints / combo meter (Phase 6):** gamble blueprint flip, Fixer's Network, Run Intel combo HUD. **Build intel (Phase 7):** `analyzeBuild` uses hand-history `chainDepth` averages and `ITEM_ARCHETYPE_TAGS`; BUILD INTEL shows chain avg/peak; rap sheet tips are chain-aware. Plan: [`docs/plans/compounding-synergies-phased-implementation.md`](docs/plans/compounding-synergies-phased-implementation.md).
