# Starfix

By Aaroh Verma, University of Illinois Urbana-Champaign.

Find where a night-sky photo was taken, from the photo and the time it was taken. Starfix recognises the stars, works out which way is up from the horizon or from vertical edges on buildings, and turns that into latitude and longitude with an honest error estimate. The website runs entirely in the visitor's browser: no server, no accounts, and photos never leave the device.

## Quick start

```
python serve.py
```

This opens http://localhost:8000 (the site itself needs only plain Python; the training scripts need `pip install -r requirements.txt`). Drop in a night-sky photo, check the date, time and time zone, and press **Find location**. The original JPEG from your phone works best, because it carries the exact time, time zone and lens.

**Two ways in.** *Upload a photo*: the original HEIC or JPEG from an iPhone is best, because it carries the exact time and the phone's gravity reading, which tells Starfix which way is down to under a degree. *Take a photo* (camera icon): the page opens the phone's camera, collects light for a few seconds by stacking video frames, and records the time and the tilt sensor at that moment. The camera only works when the site is served over https (GitHub Pages and Netlify are).

Two test photos are in `site/test-photos`. The file names give the date, local time and UTC offset to enter.

## Folder layout

```
site/                       the website: upload this folder to any static host
  index.html                page layout and styles
  app.js                    interface: photo loading, EXIF (incl. HEIC and the iPhone gravity reading), marking, results
  capture.js                the "Take a photo" tab: camera, frame stacking, tilt sensor, time
  sky3d.js                  the animated background: the real catalogue stars, constellations and Milky Way in 3D
  solver.js                 navigation maths: 230-star catalog, precession, aberration, refraction,
                            star finding, camera fit, edge consensus, joint sky-ground adjustment
  platesolve.js             star-pattern recogniser, sky mask, trail filter, automatic horizon
                            and vertical-edge finders
  fallback.js               rough answers when there's no precise fix (the Moon, a rough region)
  ml.js                     runs the trained models in the browser (twin of model/starfix_ml.py)
  cities.js                 544 reference places for "X km NNE of ..."
  models/
    star_detector.json      trained neural network (235 KB)
    accuracy_model.json     trained gradient-boosted trees (285 KB)
    stars_extra.json        optional deeper catalogue, built with tools/build_catalog.py (not included)
  test-photos/              a real photo (Champaign, Illinois) and a simulated one (Grand Canyon)
model/                      Python: training and command-line tools
  starfix_ml.py             shared features and model inference
  train_star_detector.py    trains the star detector
  train_accuracy_model.py   trains the accuracy model
  detect_stars.py           runs the star detector on any photo
  heic_meta.py              reads time, GPS and the gravity vector from an iPhone HEIC/JPEG (no decoder needed)
  data/accuracy_trials.csv  40,000 simulated photos used to train the accuracy model
  reports/                  test results from the last training runs
tools/
  simulate_accuracy.js      makes the accuracy training data (needs Node.js)
  build_catalog.py          turns the HYG star database into site/models/stars_extra.json
experiments/                scripts and results behind the accuracy numbers below
  benchmark/                real-photo results (the photos and their positions are kept private)
serve.py                    local preview server
```

## How it locates a photo

1. **Find the sky.** A sky mask keeps only the dark, smooth part of the photo. Lit buildings, roofs and trees otherwise produce hundreds of false stars.
2. **Find the stars.** A small blur (a matched filter) brings faint stars above the noise. Every point of light is measured to about 0.1 px, the trained detector removes junk, and a geometric filter removes satellite and aircraft trails (8 or more points on one straight line).
3. **Recognise the pattern.** Triangles of bright stars are matched by shape against an index of catalog triangles, over a range of lens focal lengths (or the photo's own, from EXIF). Each candidate is checked against the whole field and scored by how unlikely that many matches would be by chance.
4. **Fit the camera.** Pointing, focal length and lens distortion are solved by least squares. Misfits are rejected and fainter catalog stars are matched automatically.
5. **Find straight up.** From the phone's own gravity reading when the original file or the camera tab provides it (it also vets the horizon and edges below, rejecting any that disagree by more than about 3.5°). From the horizon (found automatically, adjustable), or, with no horizon, from vertical edges on buildings and poles: once the stars fix the camera, every truly vertical edge must point at the zenith. Edges that lie in almost the same plane (both sides of one door frame) count once, and a zenith must be backed by at least three distinct planes, so a door frame plus a roofline can't fake one. A consensus step throws out edges that aren't truly vertical, such as sloped roofs.
6. **Joint adjustment.** Camera, zenith and the height of the terrain on the horizon are solved together. Atmospheric refraction lifts low stars by a known amount, which gives a second "level" that hills don't fool.
7. **Position and ±.** Where straight up points among the stars at the photo's moment gives latitude and longitude. The trained accuracy model sets the ±.
8. **When there's no precise fix:** the photo file's GPS tag if it has one; otherwise a rough region combining what's left (stars above the horizon, a roughly upright photo, the time zone, the Moon).

## Accuracy

All numbers come from the scripts in `experiments/` and `tools/`.

### Real photos (14 phone photos, three sites around Champaign, Illinois)

Taken 12–23 Nov 2026 at an apartment (looking up past the building, no horizon), the Middle Fork River dark-sky park (open field) and the Illini Union (twilight, Moon). Times to the minute, true positions from the addresses. The photos themselves are not included, for privacy.

| | Before the real-photo fixes | After |
|---|---|---|
| Skies recognised | 11 of 14 | 11 of 14 |
| Median error, all 10 fixes | 146 km | 115 km |
| Median error, building edges (5 photos) | 185 km | **53 km** |
| True spot inside the stated 2-sigma region | 6 of 10 | **10 of 10** |

The fixes came from looking at these same photos, so the "after" numbers are optimistic until confirmed on new photos.

### Original files with the phone's gravity reading

13 of the photos as original HEIC files: exact times to 0.01 s, and GPS used only as the answer key. Details in `experiments/benchmark/gravity_results.md`.

| | Without gravity | With gravity |
|---|---|---|
| Fixes | 9 | **10** (one photo had no horizon or edges; gravity alone gave 6 km) |
| Median error | 120 km | **64 km** |
| Worst error | 614 km | **112 km** |
| True spot inside the stated 2-sigma region | 8 of 9 | **10 of 10** |

Gravity alone, ignoring horizon and edges, gave a median of 80 km.

### Simulation (40,000 photos, simulator v3, clock exact to 2 s)

Simulator v3 gives half the trials a phone gravity reading (0.65° noise, 3% outliers). Median error: 55 km with gravity plus horizon or edges, 102 km with gravity only, 117 km without gravity. The table below is from simulator v2 (no gravity).

| Source of "up" | Median error | 90% of fixes within |
|---|---|---|
| Sea horizon | 10 km | 21 km |
| Flat land horizon (half hidden by foreground) | 42 km | 414 km |
| Vertical edges on buildings, no horizon | 45 km | 2,700 km |
| Hills | 110 km | 413 km |
| Mountains | 255 km | 657 km |

Simulator v2 adds the two things the real photos showed: land horizons raised by nearby grass, people or cars, and horizontal building lines (rooflines, balconies) mixed in with the vertical edges. Both make the numbers worse than the first simulation, and closer to reality.

**Clock accuracy matters most for longitude.** Four minutes of clock error is one degree. Median error over all simulated photos: 79 km with an exact clock, 87 km to 2 minutes, 153 km to 10 minutes, 531 km to an hour.

**More edges, better fix.** With no horizon: 2 edges 310 km, 3 edges 89 km, 8–12 edges 26 km, 13–20 edges 21 km (median).

**Full pipeline on 60 rendered photos** (phone main camera, flat horizon, exact clock, 0–400 hot pixels, 0–3 satellite trails): sky recognised in 60 of 60, median error 1.3 km. With the trained detector switched off, only 22 of 60 were recognised.

**Lens:** recognised 95–100% of the time with phone lenses (13–26 mm equivalent), 85–90% at 24 mm, about half the time at 35 mm, and 20–35% at 50 mm.

## Deeper star catalogue (optional)

The site indexes the 230 brightest stars. For more matched stars per photo, download the HYG database (https://www.astronexus.com/downloads/catalogs/hygdata_v42.csv.gz, CC BY-SA 4.0, ~14 MB) and run:

```
python tools/build_catalog.py hygdata_v42.csv.gz --mag 5.5
```

This writes `site/models/stars_extra.json` (about 2,800 stars). After the pattern is recognised, fainter stars are named only where exactly one point of light sits at the predicted spot. Without the file the site behaves as before.

## The trained models

There is no public collection of night-sky photos labelled with where they were taken, so both models learn from simulated photos built with real star positions and realistic cameras, noise and terrain.

### Star detector (neural network)

Decides whether each point of light is a real star or junk: hot pixels, noise spikes, street lights, plane and satellite trails, bright edges of trees and buildings.

- **Trained on:** 300,000 rendered points of light, half real stars (sharp, blurry, trailed, out of focus, saturated, faint down to signal-to-noise 3) and half junk. Random sensor noise, sky glow and JPEG compression make them look like phone photos.
- **Model:** scikit-learn MLP, 129 inputs, hidden layers of 128 and 64.
- **Held-out results (60,000 examples):** 96.5% accuracy, ROC AUC 0.995. Real stars kept 96.3%; hot pixels rejected 96.9%, noise 99.4%, ground lights 94.3%, trails 97.1%, edges 98.2%.
- **Retrain:** `python model/train_star_detector.py` (about 12 minutes on a 2-core machine). `--n 60000` takes about 2 minutes and is less accurate.

### Accuracy model (gradient-boosted trees)

Turns the solver's own diagnostics into the ± shown on the site, learned from how wrong the solver actually was on simulated photos.

- **Trained on:** 40,000 simulated photos (simulator v2) run through the real solver, with random places, times, cameras (13–35 mm, tilted 10–88° up), atmosphere, horizons of six types with realistic terrain (half of land horizons hidden behind foreground), or 2–20 vertical edges (15% not truly vertical, plus roofline decoys in 40% of trials), and clock errors.
- **Model:** two scikit-learn gradient-boosted regressors (north–south and east–west), 400 trees each, calibrated so about 93% of fixes fall inside the 2-sigma ellipse.
- **Held-out results (8,000 photos):** the true location falls inside 2 sigma 93.1% of the time in both directions; the old hand-tuned factors manage only 81.6% (N–S) and 85.8% (E–W) on the same photos. Rank correlation with the actual error 0.74 vs 0.62 (N–S), 0.72 vs 0.62 (E–W).
- **Retrain:** `node tools/simulate_accuracy.js --n 40000 --out model/data/accuracy_trials.csv` (about 2 minutes), then `python model/train_accuracy_model.py` (about 1 minute). The data set is included, so you can retrain without Node.

Both training scripts write straight into `site/models/`, so the website uses the new model on the next page load.

## Try the detector from the command line

```
python model/detect_stars.py path/to/photo.jpg
```

Saves `photo_stars.png` with green circles on stars and red crosses on everything rejected.

## Reproduce the experiments

Each script prints how to run it at the top. They need Node.js; `exp_detector.js` also needs Playwright and the site served locally.

| Script | What it measures |
|---|---|
| `experiments/exp_recognition.js` | Star-pattern recognition by lens, with and without the focal length |
| `experiments/exp_ablations.js` | Joint fit vs a level horizon; edge consensus vs using every edge |
| `experiments/make_scenes.js` + `render_scenes.py` + `exp_detector.js` | Full pipeline on rendered photos, detector on and off |
| `experiments/make_manifest.py` + `exp_benchmark.js` + `benchmark_report.py` | Real-photo benchmark (see below) |

Results are saved in `experiments/results/`.

### Real-photo benchmark

Put original phone photos (straight from the camera, with location services on) in a folder. The phone's GPS tag is used only as the answer key; the solver never sees it.

```
python experiments/make_manifest.py my_photos > experiments/benchmark/manifest.json
cd site && python -m http.server 8765        # in a second terminal
node experiments/exp_benchmark.js experiments/benchmark/manifest.json http://localhost:8765/ --lens > experiments/results/benchmark.json
python experiments/benchmark_report.py
```

Photos without EXIF data can be added through `--truth truth.csv` (columns `file,lat,lon,utc,time_sigma_sec,note`). The report writes `benchmark_table.tex`, `figures/fig_benchmark.pdf` and `benchmark_stats.json` to `experiments/results/`, and compares the full method with three baselines on the same photos: horizon assumed level, every edge used without consensus, and only the two longest edges.

## Limits

- Needs the capture time and its UTC offset for longitude.
- Needs either a visible horizon or at least three truly vertical edges for a precise fix.
- Narrow lenses (35 mm and up) often show too few catalog stars to recognise.
- Tested on 14 real photos so far, all near Champaign; the fixes were designed on those same photos.
- A horizon hidden behind nearby grass, people or cars can't be corrected from the image; the ± widens instead.
- Moonlit twilight and blurred hand-held shots often can't be recognised.
