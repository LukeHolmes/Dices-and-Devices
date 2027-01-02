# Gold features: on by default (GOLD-22)

Luke, 2 Jan 2027: "All Gold features". The Gold presentation switches are now **on by default on every host**,
production (auditrelease.vercel.app) included. This fixes the v1.0 audit finding that Gold params were ignored on the
public host. Each switch can still be turned off on its own.

| Switch | Default | Turn off | Turn on | Stored override |
|---|---|---|---|---|
| oneMoreRun | on | `?oneMoreRun=0` | `?oneMoreRun=1` | localStorage `oneMoreRun` = `'0'` / `'1'` |
| goldDebrief | on | `?goldDebrief=0` | `?goldDebrief=1` | localStorage `goldDebrief` |
| goldGuidance | on | `?goldGuidance=0` | `?goldGuidance=1` | localStorage `goldGuidance` |
| goldReceipt | on | `?goldReceipt=0` | `?goldReceipt=1` | localStorage `goldReceipt` |
| goldShopMatch | on | `?goldShopMatch=0` | `?goldShopMatch=1` | localStorage `goldShopMatch` |
| goldDiscovery | on | `?goldDiscovery=0` | `?goldDiscovery=1` | localStorage `goldDiscovery` |
| goldProgress | on | `?goldProgress=0` | `?goldProgress=1` | localStorage `goldProgress` |
| goldFlavour | on | `?goldFlavour=0` | `?goldFlavour=1` | localStorage `goldFlavour` |
| goldLayoutFixes | on | `?goldLayoutFixes=0` | `?goldLayoutFixes=1` | localStorage `goldLayoutFixes` |
| goldAmbient | on | `?goldAmbient=0` | `?goldAmbient=1` | none (the ambient script stays storage-free) |
| night | on | `?night=0` | `?night=1` | none (night never read storage) |
| goldIdentity | **off** (opt-in) | `?goldIdentity=0` | `?goldIdentity=1` on localhost / branch previews, needs goldDiscovery | `gbGoldIdentityEnabled` = `'1'` |
| goldCleanGetaway | **off** (opt-in) | `?goldCleanGetaway=0` | `?goldCleanGetaway=1` on localhost / branch previews, needs goldDiscovery | `gbGoldCleanGetawayEnabled` = `'1'` |
| ghostEchoPreSwap | **off** (opt-in) | as before | as before | as before |

Rules for the default-on switches: a query value wins over storage; `=0` is off, `=1` is on; any other query value
falls through to storage, then to the default (on). The switches only change presentation. Rules, odds, caps, quotas,
shop prices, scoring and the protected animation timings are unchanged.

To get the old Gold-off behaviour, add every `=0`:
`?oneMoreRun=0&goldDebrief=0&goldGuidance=0&goldReceipt=0&goldShopMatch=0&goldDiscovery=0&goldProgress=0&goldFlavour=0&goldLayoutFixes=0&goldAmbient=0&night=0`

Note: because goldDiscovery is on by default, the opt-in extras (goldIdentity, goldCleanGetaway) no longer need
`goldDiscovery=1` as well on review hosts; `goldDiscovery=0` still disables both.
