# DEF-SHOP-TOAST-ARROW-20261220

| Field | Value |
| --- | --- |
| Status | **fixed** — draft PR [#131](https://github.com/LukeHolmes/Dices-and-Devices/pull/131) (`cursor/shop-toast-arrow-fix-0600` off `main` @ `b206ddc`) |
| Reported by | Gutterbones Visuals |
| First seen | `main` @ `f03c522f71635e06a27d652eaa2a8d251113f8af` (pre-existing) |
| Symptom | Mechanic toast overlaps the shop “Previous stock page” chevron at **390×844** and **1280×800**; `elementFromPoint` hits the toast and taps do not page stock. |
| Root cause | Mechanic toasts are `dismissible`, so stack items used `pointer-events: auto` while sitting at `z-index: 550` above shop pagination (`z-index: ~30`). |
| Fix | Shop-phase toast stack is `pointer-events: none`; dismiss control stays `pointer-events: auto`. Mechanic rows stay non-interactive except ✕. Added `data-layout-key` on stock chevrons. |
| Out of scope | Toast duration / timing constants, game rules, sim harness, art assets. |

## Verification

- `tests/shop-toast-arrow-pagination.test.cjs` @ 390×844 and 1280×800: mechanic toast visible, `elementFromPoint` at prev-arrow centre hits the arrow, click returns to STOCK 1/N.
- Artifacts: `/opt/cursor/artifacts/shop-toast-arrow-after-*.png`