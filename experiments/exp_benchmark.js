/* Real-photo benchmark: runs the website's fully automatic pipeline on every photo in a manifest and
   compares the star fix with the phone's GPS position, which the solver never sees.

     python experiments/make_manifest.py PHOTOS [--truth truth.csv] > experiments/benchmark/manifest.json
     (serve the site:  cd site && python -m http.server 8765)
     node experiments/exp_benchmark.js experiments/benchmark/manifest.json http://localhost:8765/ [--lens] \
          > experiments/results/benchmark.json
     python experiments/benchmark_report.py

   No human input is used: horizon, vertical edges, star identities and lens are all found automatically,
   exactly as the website does before the visitor touches anything. For each photo it also runs the
   baselines on the same detections:
     - "level":      horizon assumed level (no joint terrain estimate)          [photos with a horizon]
     - "noConsensus": every candidate vertical edge used, no robust consensus    [photos without a horizon]
     - "twoEdges":   only the two longest edges, as a person marking by hand would typically do
     - "noExifLens": recognition without the EXIF focal length (with --lens; slower)
*/
"use strict";
const { chromium } = require("playwright"); const fs = require("fs");

(async () => {
  const args = process.argv.slice(2), lens = args.includes("--lens"), noGravity = args.includes("--no-gravity");
  const [manifestPath, url] = args.filter(a => !a.startsWith("--"));
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")).filter(e => e.usable);
  const b = await chromium.launch(), page = await b.newPage();
  await page.route("**/*", r => /localhost|127\.0\.0\.1/.test(r.request().url()) ? r.continue() : r.abort());
  await page.goto(url);
  const results = [];
  for (const e of manifest) {
    const t0 = Date.now();
    const data = "data:image/jpeg;base64," + fs.readFileSync(e.file).toString("base64");
    let out;
    try {
      out = await page.evaluate(async ({ data, e, lens, noGravity }) => {
        const S = window.Starfix, ML = window.StarfixML, P = window.StarfixPattern;
        window.__models = window.__models || {
          det: await (await fetch("models/star_detector.json")).json(), acc: await (await fetch("models/accuracy_model.json")).json() };
        if (!window.__extra) { window.__extra = 1; const r = await fetch("models/stars_extra.json"); if (r.ok) S.addStars((await r.json()).stars); }
        const { det: model, acc } = window.__models;
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = data; });
        const sc = Math.min(1, 2000 / Math.max(img.width, img.height)), W = Math.round(img.width * sc), H = Math.round(img.height * sc);
        const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"); g.drawImage(img, 0, 0, W, H);
        const gray = S.toGray(g.getImageData(0, 0, W, H)), sky = P.skyMask(gray, W, H);
        const raw = S.detectStars(gray, W, H, 2000, sky.frac > 0.1 ? sky.isSky : undefined).stars;
        const kept = raw.filter(d => { const f = ML.patchFeatures(gray, W, H, d.x, d.y); return !f || ML.mlpForward(model, f) >= model.threshold; });
        let dets = kept.length >= 8 ? kept : raw.slice(0, 250);
        const tr = P.removeTrails(dets, W, H); dets = tr.dets.slice(0, 300);
        const hz = P.detectHorizon(gray, W, H), horizon = hz && hz.length >= 3 ? hz : [];
        const jd = S.jdFromDate(new Date(e.utc)), cat = S.catalogOfDate(jd, []);
        const recog = async f35 => P.recognize(dets, W, H, cat, { f35, belowHorizon: P.belowFn(horizon, 6) });
        const r = await recog(e.f35 || null);
        const o = { W, H, raw: raw.length, afterDetector: kept.length, trails: tr.removed, horizonFound: horizon.length >= 3,
          recognised: !!r.ok, nIds: r.ok ? r.ids.length : 0, constellations: r.ok ? r.constellations : [] };
        if (lens && e.f35) { const r2 = await recog(null); o.recognisedNoExifLens = !!r2.ok; }
        if (!r.ok) return o;
        // phone gravity (iPhone AccelerationVector from the original file), unless disabled
        const gravity = e.accel && !noGravity ? S.gravityFromAccel(e.accel, e.orientation || 6) : null;
        let verticals = [], verticalsNoPrior = [];
        if (!horizon.length) {
          const s0 = S.solve({ W, H, jd, ids: r.ids, detections: dets, horizon: [], verticals: [] });
          if (s0.ok) {
            const used = s0.matches.filter(m => m.used).map(m => cat.get(m.key)).filter(Boolean).map(c => c.v);
            const fv0 = P.findVerticals(gray, W, H, s0.cam, sky, used);
            if (fv0 && fv0.lines.length >= 3) verticalsNoPrior = fv0.lines;
            const fv = gravity ? P.findVerticals(gray, W, H, s0.cam, sky, used, { zPrior: S.gravityZenith(s0.cam, gravity) }) : fv0;
            if (fv && fv.lines.length >= 3) verticals = fv.lines;
          }
        }
        o.source = horizon.length ? "horizon" : verticals.length ? "edges" : gravity ? "gravity" : "none";
        o.horizonPts = horizon.map(p => [p.x, p.y]);
        o.nVerticals = verticals.length;
        o.verticalLines = verticals.map(l => [[l[0].x, l[0].y], [l[1].x, l[1].y]]);
        const htype = e.horizonType || "flat";
        const truth = e.truth, x2 = f => ML.accuracyFeatures(f);
        const run = extra => {
          const s = S.solve(Object.assign({ W, H, jd, ids: r.ids, detections: dets, horizon, verticals, horizonType: htype,
            timeSigmaSec: e.timeSigmaSec || 2, tapSigmaPx: 1.2, f35: e.f35 || null, gravity }, extra));
          if (!s.ok || s.lat == null || s.lon == null) return null;
          const x = x2(s.features), sig = m => Math.exp(ML.gbtPredict(m, x) + acc.euler) * m.scale;
          const sN = sig(acc.north_south), sE = sig(acc.east_west);
          const dN = (s.lat - truth.lat) * 111.2, dE = (s.lon - truth.lon) * 111.32 * Math.cos(truth.lat * Math.PI / 180);
          return { lat: s.lat, lon: s.lon, errKm: S.haversineKm(truth.lat, truth.lon, s.lat, s.lon), errN: dN, errE: dE, sigN: sN, sigE: sE,
            within2: Math.abs(dN) <= 2 * sN && Math.abs(dE) <= 2 * sE, nUsed: s.nUsed, rmsArcmin: s.rmsArcmin,
            kept: s.keptVerticals ? s.keptVerticals.length : undefined, f35: s.cam.f / Math.hypot(W, H) * 43.27, camAlt: s.pointing.alt, rejectedCue: s.rejectedCue || null };
        };
        if (o.source === "none") return o;
        o.full = run({});
        if (gravity) {   // the same photo without the phone's gravity, and with gravity alone
          o.noGravity = horizon.length || verticalsNoPrior.length ? run({ gravity: null, verticals: verticalsNoPrior }) : null;
          o.gravityOnly = run({ horizon: [], verticals: [] });
        }
        if (o.source === "horizon") o.level = run({ assumeLevel: true });
        if (o.source === "edges") {
          o.noConsensus = run({ noConsensus: true });
          const len = l => Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y);
          o.twoEdges = run({ verticals: verticals.slice().sort((a, b) => len(b) - len(a)).slice(0, 2) });
        }
        return o;
      }, { data, e, lens, noGravity });
    } catch (err) { out = { error: String(err).slice(0, 300) }; }
    out.name = e.name; out.camera = e.camera || null; out.f35Exif = e.f35 || null; out.utc = e.utc; out.truth = e.truth;
    out.horizonType = e.horizonType || null; out.seconds = (Date.now() - t0) / 1000;
    results.push(out);
    const f = out.full;
    process.stderr.write(`${e.name}: ${out.error ? "ERROR " + out.error : !out.recognised ? "not recognised" : !f ? "recognised, no vertical (" + out.source + ")" : f.errKm.toFixed(1) + " km via " + out.source} [${out.seconds.toFixed(0)} s]\n`);
  }
  console.log(JSON.stringify(results));
  await b.close();
})();
