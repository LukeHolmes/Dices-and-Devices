# Static assets (served from repo root)

| Path | Used for |
|------|----------|
| `assets/personas/*.png` | Operator lineup, Case Files, RAP sheet mugshots |
| `assets/art/bosses/*.webp` | Boss intro, banner, Run Intel, Case Files, Active Modifiers (`informant.webp`, `loan-shark.webp`, `junkie.webp`, `the-raid.webp`, …) |
| `assets/art/scenes/alley-playfield.webp` | PLAY screen dice lane (`.felt-surface` background) |
| `assets/art/scenes/stairwell-descent.webp` | LINEUP and SAFEHOUSE meta screens (full-viewport backdrop) |
| `assets/art/scenes/the-escape.webp` | VICTORY screen (full-viewport backdrop behind ticket card) |
| `assets/art/scenes/counting-cash.webp` | SHOP / Back Alley (full-viewport backdrop behind stock panels) |
| `assets/art/scenes/busted.webp` | RAP_SHEET loss screen (arrest record backdrop) |
| `assets/art/scenes/gamble-double-or-nothing.webp` | GAMBLE side action (backdrop behind flip panel) |
| `assets/art/scenes/the-mod-bench.webp` | CARVING / The Mod (backdrop behind workbench UI) |
| `assets/art/scenes/boss-turf-pressure.webp` | Boss intro overlay (shared alley / heat backdrop; lazy-loaded on first boss intro). The legacy PNG is archived under `assets/_archive/legacy-png/assets/scenes/`. |
| `assets/scenes/hand-closed.png`, `hand-open.png` | PLAY roll-hand throw overlay (768×768 RGBA; see `assets/scenes/HAND-ROLL-SPRITES.md`) |
| `assets/dice/die-1.png` … `die-6.png`, `die-blank.png`, `die-held.png` | PLAY lane standard bone faces (PNG dice art) |

Archived (GV-33, 28 Dec 2026): 20 unused legacy PNGs (6 boss, witness r3 to r8, 8 scene PNGs) were moved, not deleted, to `assets/_archive/legacy-png/`, keeping their relative paths. They are not loaded by the game.

Replace any generated placeholder with your own exports using the **same filename**.
