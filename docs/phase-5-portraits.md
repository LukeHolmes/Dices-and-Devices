# Phase 5 — Roster portraits (Counter, Bouncer, Crooked Cop)

**Status:** Complete  
**Depends on:** Phase 4 on `main`  
**Goal:** No placeholder mugshots on core cast — every default persona and standard boss has `portraitSrc`.

## Changes

| Role | File | `index.html` |
|------|------|----------------|
| The Counter | `assets/personas/card-counter.png` | `PERSONAS.CARD_COUNTER.portraitSrc` |
| The Bouncer | `assets/art/bosses/bouncer.webp` (legacy `assets/bosses/bouncer.png` archived under `assets/_archive/legacy-png/`) | `BOSSES.BOUNCER.portraitSrc` |
| Crooked Cop | `assets/art/bosses/crooked-cop.webp` (legacy `assets/bosses/crooked-cop.png` archived under `assets/_archive/legacy-png/`) | `BOSSES.CROOKED_COP.portraitSrc` |

Placeholders ship until grindhouse art replaces files (same filenames — no code change).

## Verification

- `npm run check` — `Phase 5 roster portraits wired and on disk`
- Manual: `docs/testing.md` Phase 5 bullet

## Next

- **Phase 6a** — route/gamble UI clarity (no RNG change) — see `docs/phase-6a-gamble-routes-ui.md`
- Art pass: replace Counter / Bouncer / Crooked Cop PNGs per `docs/art-direction.md`
