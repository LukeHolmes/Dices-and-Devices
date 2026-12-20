# DEF-SHOP-TOAST-ARROW-20261220

## Current (main @ rebase)

| Field | Value |
| --- | --- |
| Status | **fixed** — draft PR [#131](https://github.com/LukeHolmes/Dices-and-Devices/pull/131) (`cursor/shop-toast-arrow-fix-0600` off `main` @ `d32d8b7`) |
| Reported by | Gutterbones Visuals |
| First seen | `main` @ `f03c522f71635e06a27d652eaa2a8d251113f8af` (pre-existing) |
| Symptom | Mechanic toast overlaps the shop “Previous stock page” chevron at **390×844** and **1280×800**; `elementFromPoint` hits the toast and taps do not page stock. |
| Root cause | Mechanic toasts are `dismissible`, so stack items used `pointer-events: auto` while sitting at `z-index: 550` above shop pagination (`z-index: ~30`). |
| Fix (CSS-only) | **No changes to the byte-locked `text/babel` block.** In the `<style>` block only: `#root-gutterbones[data-phase="SHOP"] .toast-stack-root { pointer-events: none }`, direct child rows forced `pointer-events: none`, and `[data-layout-key="toast-dismiss"] { pointer-events: auto }` so ✕ stays tappable. |
| Out of scope | Toast duration / timing constants, game rules, sim harness, art assets, stock chevron `data-layout-key` hooks. |

### Verification

- Babel block inner content is byte-identical to `main` @ `d32d8b7`; sha256 prefix (first 16 hex, per `tests/helpers/game.cjs` `block('<script type="text/babel">')` slice) is `7e25a16aaec956ef` on both.
- `tests/shop-toast-arrow-pagination.test.cjs` @ 390×844 and 1280×800: mechanic toast visible, `elementFromPoint` at prev-arrow centre hits `button[aria-label="Previous stock page"]`, click returns to STOCK 1/N.
- Artifacts: `/opt/cursor/artifacts/shop-toast-arrow-*.png`

### CSS-only coverage (mechanic toast)

Mechanic rows still render with Tailwind `pointer-events-auto` when `dismissible`, but SHOP-scoped CSS overrides row hit targets to `none` except the dismiss control. No JSX/className branch on `item.kind === 'mechanic'` is required.

---

## Historical record (`cursor/stuck-shop-loop-diag-20261220-0600`, commit d2a1004)

| Field | Value |
| --- | --- |
| Status | **open** (fix deferred — separate draft PR after **#127** + **#128** land on `origin/main`) |
| Reported by | Gutterbones Visuals |
| First seen | `main` @ `f03c522f71635e06a27d652eaa2a8d251113f8af` |
| Symptom | Mechanic toast overlaps shop “Previous stock page” control at **390×844** and **1280×800**; centre `elementFromPoint` hits the toast; stock does not page. |
| Constraint | Fix toast hit-testing only (`pointer-events: none` on toast stack / mechanic rows). **Do not** change shop arrow box (**60×44**), hover/active/focus/disabled styling, or z-index (**#127**). |
| Planned test | `tests/shop-toast-arrow-pagination.test.cjs` @ 390×844 and 1280×800 after rebase onto post-#127/#128 `main`. |