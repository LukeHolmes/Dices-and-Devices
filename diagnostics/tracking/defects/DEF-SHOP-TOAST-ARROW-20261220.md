# DEF-SHOP-TOAST-ARROW-20261220

| Field | Value |
| --- | --- |
| Status | **open** (fix deferred — separate draft PR after **#127** + **#128** land on `origin/main`) |
| Reported by | Gutterbones Visuals |
| First seen | `main` @ `f03c522f71635e06a27d652eaa2a8d251113f8af` |
| Symptom | Mechanic toast overlaps shop “Previous stock page” control at **390×844** and **1280×800**; centre `elementFromPoint` hits the toast; stock does not page. |
| Constraint | Fix toast hit-testing only (`pointer-events: none` on toast stack / mechanic rows). **Do not** change shop arrow box (**60×44**), hover/active/focus/disabled styling, or z-index (**#127**). |
| Planned test | `tests/shop-toast-arrow-pagination.test.cjs` @ 390×844 and 1280×800 after rebase onto post-#127/#128 `main`. |