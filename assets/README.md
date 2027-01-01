# Static assets (served from repo root)

| Path | Used for |
|------|----------|
| `assets/art/personas/*.webp` | Operator lineup, Case Files, RAP sheet mugshots: `street-rat.webp`, `hustler.webp`, `enforcer.webp`, `card-counter.webp`, `grinder.webp` (600×800; `PORTRAIT_ART.personas`) |
| `assets/personas/*.png` | Legacy 720×480 operator portraits, kept only as `PERSONAS[].portraitSrc` for an operator without a `PORTRAIT_ART` entry (see [personas/README.md](personas/README.md)) |
| `assets/art/bosses/*.webp` | Boss intro, banner, Run Intel, Case Files, Active Modifiers (`informant.webp`, `loan-shark.webp`, `junkie.webp`, `the-raid.webp`, …) |
| `assets/art/scenes/alley-playfield.webp` | PLAY screen dice lane (`.felt-surface` background) |
| `assets/art/scenes/stairwell-descent.webp` | LINEUP and SAFEHOUSE meta screens (full-viewport backdrop) |
| `assets/art/scenes/nightclub-backroom.webp` | SAFEHOUSE backroom (full-viewport backdrop) |
| `assets/art/scenes/the-escape.webp` | VICTORY screen (full-viewport backdrop behind ticket card) |
| `assets/art/scenes/counting-cash.webp` | SHOP / Back Alley (full-viewport backdrop behind stock panels) |
| `assets/art/scenes/busted.webp` | RAP_SHEET loss screen (arrest record backdrop) |
| `assets/art/scenes/gamble-double-or-nothing.webp` | GAMBLE side action (backdrop behind flip panel) |
| `assets/art/scenes/the-mod-bench.webp` | CARVING / The Mod (backdrop behind workbench UI) |
| `assets/art/scenes/boss-turf-pressure.webp` | Boss intro overlay (shared alley / heat backdrop; lazy-loaded on first boss intro). The legacy PNG is archived under `assets/_archive/legacy-png/assets/scenes/`. |
| `assets/art/scenes/victory-ticket-dawn-832.webp` | VICTORY ticket artwork (PNG of the same name is the fallback) |
| `assets/art/look-and-feel/hand-front-spritesheet.webp`, `hand-front-spritesheet@2x.webp` | PLAY roll-hand throw overlay |
| `assets/scenes/hand-closed.png`, `hand-open.png` | PLAY roll-hand throw overlay fallback (768×768 RGBA; see `assets/scenes/HAND-ROLL-SPRITES.md`) |
| `assets/art/dice/die-1.webp` … `die-6.webp`, `die-blank.webp`, `die-held.webp` | PLAY lane standard bone faces (WebP dice art, `DICE_ART`) |
| `assets/dice/*.png` | Legacy PNG dice art; the game loads the WebP dice above |

Archived (GV-33, 28 Dec 2026): 20 unused legacy PNGs (6 boss, witness r3 to r8, 8 scene PNGs) were moved, not deleted, to `assets/_archive/legacy-png/`, keeping their relative paths. They are not loaded by the game.

Replace any generated placeholder with your own exports using the **same filename**.

See [scripts/art/README.md](../scripts/art/README.md) for the WebP derivation steps and [art/RUNTIME-PROVENANCE.json](art/RUNTIME-PROVENANCE.json) for provenance. Bundled fonts and their licences are listed in [fonts/README.md](fonts/README.md).
