# Real photos with the phone's tilt sensor

Original HEIC files, exact capture times, GPS as the answer key only. Produced by `experiments/exp_benchmark.js` with `manifest_originals.json`.

| Photo | Up from | With gravity (km) | Without gravity (km) | Gravity only (km) |
|---|---|---|---|---|
| IMG_0758 | horizon | 75.5 ✓ | 139.6 ✓ | 88.2 |
| IMG_0762 | horizon | 104.3 ✓ | 613.9 ✗ | 104.3 |
| IMG_0772 | horizon | 70.9 ✓ | 66.8 ✓ | 204.1 |
| IMG_0773 | horizon | 83.3 ✓ | 120.5 ✓ | 74.0 |
| IMG_3373 | not recognised | — | — | — |
| IMG_3374 | not recognised | — | — | — |
| IMG_3375 | horizon | 56.1 ✓ | 105.3 ✓ | 64.9 |
| IMG_3397 | edges | 51.6 ✓ | 38.6 ✓ | 71.0 |
| IMG_3398 | edges | 36.7 ✓ | 36.4 ✓ | 65.5 |
| IMG_3442 | gravity | 6.2 ✓ | — | 6.2 |
| IMG_3590 | not recognised | — | — | — |
| IMG_3591 | edges | 18.0 ✓ | 164.1 ✓ | 86.0 |
| IMG_3593 | edges | 111.8 ✓ | 199.1 ✓ | 90.0 |

Median / max error: with gravity 63.5 / 111.8 km (10 fixes, 10/10 inside 2σ); without gravity 120.5 / 613.9 km (9 fixes, 8/9 inside 2σ); gravity only 80.0 / 204.1 km.
✓ = true position inside the stated 2σ region.
