# Legacy persona portraits

The five operators now have their own 600×800 WebP portraits in [`assets/art/personas/`](../art/personas/) (served from the project root, e.g. `python3 -m http.server`). `PORTRAIT_ART.personas` in `index.html` maps each operator to these files:

| Current portrait (relative to repo root) | Persona | Legacy file in this folder |
|------------------------------------------|---------|----------------------------|
| `assets/art/personas/street-rat.webp` | The Street Rat | `street-rat.png` |
| `assets/art/personas/hustler.webp` | The Hustler | `hustler.png` |
| `assets/art/personas/enforcer.webp` | The Enforcer | `enforcer.png` |
| `assets/art/personas/card-counter.webp` | The Counter | `card-counter.png` |
| `assets/art/personas/grinder.webp` | The Grinder | none |

The Counter and The Grinder each have their own current portrait. The Counter no longer uses a tinted Street Rat placeholder.

The four legacy PNGs in this folder are 720×480 landscape images retained only as the `PERSONAS[].portraitSrc` fallback for an operator without a `PORTRAIT_ART` entry. The legacy `card-counter.png` is still a duplicate of the legacy `hustler.png`; this does not affect the current WebP portraits. All five current operators resolve to their WebP portrait.

If the selected portrait is missing or fails to load, the UI shows the colored silhouette fallback. It does not switch to the legacy PNG when a WebP image fails.

Recommended for new portraits: 3:4 head-and-shoulders, grindhouse comic style per `docs/art-direction.md`. See [`scripts/art/README.md`](../../scripts/art/README.md) for how the WebP files are derived and [`assets/art/RUNTIME-PROVENANCE.json`](../art/RUNTIME-PROVENANCE.json) for provenance.
