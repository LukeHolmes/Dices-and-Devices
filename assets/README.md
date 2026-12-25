# Static assets (served from repo root)

| Path | Used for |
|------|----------|
| `assets/personas/*.png` | Operator lineup, Case Files, RAP sheet mugshots |
| `assets/bosses/*.png` | Boss intro, banner, Run Intel, Case Files, Active Modifiers (`informant.png`, `loan-shark.png`, `junkie.png`, `the-raid.png`, …) |
| `assets/scenes/alley-playfield.png` | PLAY screen dice lane (`.felt-surface` background) |
| `assets/scenes/stairwell-descent.png` | LINEUP and SAFEHOUSE meta screens (full-viewport backdrop) |
| `assets/scenes/the-escape.png` | VICTORY screen (full-viewport backdrop behind ticket card) |
| `assets/scenes/counting-cash.png` | SHOP / Back Alley (full-viewport backdrop behind stock panels) |
| `assets/scenes/busted.png` | RAP_SHEET loss screen (arrest record backdrop) |
| `assets/scenes/gamble-double-or-nothing.png` | GAMBLE side action (backdrop behind flip panel) |
| `assets/scenes/the-mod-bench.png` | CARVING / The Mod (backdrop behind workbench UI) |
| `assets/art/scenes/boss-turf-pressure.webp` | Boss intro overlay (shared alley / heat backdrop; lazy-loaded on first boss intro). Legacy PNG may remain under `assets/scenes/` unused. |
| `assets/scenes/hand-closed.png`, `hand-open.png` | PLAY roll-hand throw overlay (768×768 RGBA; see `assets/scenes/HAND-ROLL-SPRITES.md`) |
| `assets/dice/die-1.png` … `die-6.png`, `die-blank.png`, `die-held.png` | PLAY lane standard bone faces (PNG dice art) |

Replace any generated placeholder with your own exports using the **same filename**.
