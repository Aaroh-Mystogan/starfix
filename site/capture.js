/* Starfix camera tab: take the photo inside the page, so the exact time and the phone's tilt
   sensor are recorded at the moment of capture (uploads through apps lose both).

   - Live camera via getUserMedia (needs https). A web page gets video frames, not night mode, so
     the page stacks several seconds of frames, aligned on the brightest points, to bring out faint
     stars (like a night mode done in the page).
   - Gravity from the motion sensor: DeviceOrientation beta/gamma (standardised across browsers)
     averaged over the capture, checked against DeviceMotion accelerationIncludingGravity.
   - Time from the phone's network-synced clock at the middle of the capture.
   - Optional, with explicit consent: the GPS position, saved with the photo into a file the person
     can send to help train and test Starfix. GPS is never used to compute the answer. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const D2R = Math.PI / 180;
  const cs = { stream: null, video: null, motion: [], orient: [], listening: false, busy: false, lastFile: null, lastMeta: null };

  function setMsg(t, err) { const m = $("capMsg"); m.textContent = t; m.className = "status" + (err ? " err" : ""); }

  // ---------- tabs ----------
  function showTab(which) {
    const up = which === "upload";
    $("tabUpload").setAttribute("aria-pressed", String(up)); $("tabCamera").setAttribute("aria-pressed", String(!up));
    $("drop").hidden = !up; $("capture").hidden = up;
    if (up) stop();
  }

  // ---------- sensors ----------
  function onOrient(e) { if (e.beta != null && e.gamma != null) cs.orient.push({ t: performance.now(), beta: e.beta, gamma: e.gamma }); if (cs.orient.length > 4000) cs.orient.splice(0, 2000); }
  function onMotion(e) { const g = e.accelerationIncludingGravity; if (g && g.x != null) cs.motion.push({ t: performance.now(), x: g.x, y: g.y, z: g.z }); if (cs.motion.length > 4000) cs.motion.splice(0, 2000); }
  async function startSensors() {
    // iOS asks once; this must run inside the tap that started the camera
    for (const E of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) {
      if (E && typeof E.requestPermission === "function") { try { await E.requestPermission(); } catch (_) {} }
    }
    if (!cs.listening) { addEventListener("deviceorientation", onOrient); addEventListener("devicemotion", onMotion); cs.listening = true; }
  }
  // "up" in the phone's portrait frame (x right, y toward the top edge, z out of the screen) from
  // beta/gamma (W3C Z-X'-Y'' angles): third row of Rz(a) Rx(b) Ry(g)
  const upFromAngles = (b, g) => [-Math.cos(b * D2R) * Math.sin(g * D2R), Math.sin(b * D2R), Math.cos(b * D2R) * Math.cos(g * D2R)];
  const nrm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  function gravityBetween(t0, t1) {
    const o = cs.orient.filter(s => s.t >= t0 && s.t <= t1), m = cs.motion.filter(s => s.t >= t0 && s.t <= t1);
    if (!o.length && !m.length) return null;
    let up = null, spreadDeg = null;
    if (o.length) {
      const ups = o.map(s => upFromAngles(s.beta, s.gamma)); up = nrm(ups.reduce((a, u) => [a[0] + u[0], a[1] + u[1], a[2] + u[2]], [0, 0, 0]));
      spreadDeg = Math.sqrt(ups.reduce((a, u) => a + Math.acos(Math.min(1, u[0] * up[0] + u[1] * up[1] + u[2] * up[2])) ** 2, 0) / ups.length) / D2R;
    }
    if (m.length) {   // accelerationIncludingGravity points up when still (spec); some browsers flip it, so take the sign that agrees
      let a = nrm(m.reduce((s, v) => [s[0] + v.x, s[1] + v.y, s[2] + v.z], [0, 0, 0]));
      if (up && a[0] * up[0] + a[1] * up[1] + a[2] * up[2] < 0) a = a.map(x => -x);
      if (!up) up = a; else up = nrm([up[0] + a[0], up[1] + a[1], up[2] + a[2]]);
    }
    // device portrait frame -> display camera frame of the back camera (x right, y down, z out of the lens)
    let x = -up[0], y = up[1], z = up[2];                       // "down" = -up, then (x, -y, -z)
    const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    if (ang === 90) [x, y] = [y, -x]; else if (ang === 270 || ang === -90) [x, y] = [-y, x]; else if (ang === 180) [x, y] = [-x, -y];
    return { down: nrm([x, y, z]), spreadDeg, samples: o.length + m.length, screenAngle: ang, verified: ang === 0 };
  }

  // ---------- camera ----------
  async function start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setMsg("This browser can't open the camera from a web page. Use the Upload tab instead.", true); return; }
    if (!isSecureContext) { setMsg("The camera only works when this page is opened over https.", true); return; }
    $("camStart").disabled = true;
    await startSensors();
    try {
      cs.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } } });
    } catch (e) { $("camStart").disabled = false; setMsg("Camera permission was not given, so the camera can't be used. You can still upload a photo.", true); return; }
    const track = cs.stream.getVideoTracks()[0];
    try {   // longer exposures where the browser allows it (mostly Android Chrome); iPhone ignores this
      const cap = track.getCapabilities ? track.getCapabilities() : {};
      const adv = {};
      if (cap.exposureMode && cap.exposureMode.includes("manual")) adv.exposureMode = "manual";
      if (cap.exposureTime) adv.exposureTime = cap.exposureTime.max;
      if (cap.iso) adv.iso = cap.iso.max;
      if (cap.focusMode && cap.focusMode.includes("manual") && cap.focusDistance) { adv.focusMode = "manual"; adv.focusDistance = cap.focusDistance.max; }
      if (Object.keys(adv).length) await track.applyConstraints({ advanced: [adv] });
    } catch (_) {}
    const v = $("camVideo"); v.srcObject = cs.stream; await v.play().catch(() => {});
    cs.video = v; $("camLive").hidden = false; $("camShoot").disabled = false; $("camStart").hidden = true;
    setMsg(cs.orient.length || cs.motion.length || typeof DeviceOrientationEvent === "undefined" ? "Point at the sky, hold the phone still (or rest it on something), then tap Capture." : "Point at the sky and tap Capture. (Motion sensor not reporting yet: on iPhone allow Motion & Orientation access when asked.)");
    tickTilt();
  }
  function stop() { if (cs.stream) cs.stream.getTracks().forEach(t => t.stop()); cs.stream = null; $("camLive").hidden = true; $("camStart").hidden = false; $("camStart").disabled = false; }
  function tickTilt() {
    if (!cs.stream) return;
    const g = gravityBetween(performance.now() - 500, performance.now());
    if (g) { const alt = Math.asin(Math.max(-1, Math.min(1, -g.down[2]))) / D2R; $("camTilt").textContent = (alt >= 0 ? `Camera ${Math.round(alt)}° above level` : `Camera ${Math.round(-alt)}° below level`); }
    requestAnimationFrame(tickTilt);
  }

  // ---------- capture: stack frames aligned on bright points ----------
  function brightPoints(lum, W, H, n) {
    const step = 2, pts = [];
    for (let y = 3; y < H - 3; y += step) for (let x = 3; x < W - 3; x += step) {
      const v = lum[y * W + x]; if (v < 40) continue;
      let peak = true; for (let dy = -2; dy <= 2 && peak; dy++) for (let dx = -2; dx <= 2; dx++) if (lum[(y + dy) * W + x + dx] > v) { peak = false; break; }
      if (peak) pts.push([x, y, v]);
    }
    pts.sort((a, b) => b[2] - a[2]); return pts.slice(0, n);
  }
  function shiftBetween(ref, pts) {
    if (!ref.length || !pts.length) return [0, 0];
    const votes = new Map();
    for (const [x, y] of pts.slice(0, 25)) for (const [rx, ry] of ref.slice(0, 25)) {
      const dx = Math.round((rx - x) / 2), dy = Math.round((ry - y) / 2); if (Math.abs(dx) > 40 || Math.abs(dy) > 40) continue;
      const k = dx + "," + dy; votes.set(k, (votes.get(k) || 0) + 1);
    }
    let best = "0,0", bv = 0; for (const [k, c] of votes) if (c > bv) { bv = c; best = k; }
    const [dx, dy] = best.split(",").map(Number); return bv >= 3 ? [dx * 2, dy * 2] : [0, 0];
  }
  async function shoot() {
    if (!cs.video || cs.busy) return;
    cs.busy = true; $("camShoot").disabled = true;
    const v = cs.video, W = v.videoWidth, H = v.videoHeight;
    const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d", { willReadFrequently: true });
    const dur = Number($("camSecs").value) * 1000, sum = new Float32Array(W * H * 3), cnt = new Uint16Array(W * H);
    const t0 = performance.now(), wall0 = Date.now(); let ref = null, frames = 0;
    const sw = Math.max(1, Math.round(W / 640)), smallW = Math.floor(W / sw), smallH = Math.floor(H / sw);
    while (performance.now() - t0 < dur) {
      await new Promise(r => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(() => r()) : requestAnimationFrame(() => r())));
      g.drawImage(v, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data;
      // alignment on a reduced copy
      const lum = new Float32Array(smallW * smallH);
      for (let y = 0; y < smallH; y++) for (let x = 0; x < smallW; x++) { const i = ((y * sw) * W + x * sw) * 4; lum[y * smallW + x] = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; }
      const pts = brightPoints(lum, smallW, smallH, 40);
      let [dx, dy] = ref ? shiftBetween(ref, pts) : [0, 0]; if (!ref) ref = pts;
      dx *= sw; dy *= sw;
      for (let y = 0; y < H; y++) { const ys = y - dy; if (ys < 0 || ys >= H) continue;
        for (let x = 0; x < W; x++) { const xs = x - dx; if (xs < 0 || xs >= W) continue; const i = (ys * W + xs) * 4, o = y * W + x; sum[o * 3] += d[i]; sum[o * 3 + 1] += d[i + 1]; sum[o * 3 + 2] += d[i + 2]; cnt[o]++; } }
      frames++; $("camProg").value = Math.min(1, (performance.now() - t0) / dur);
    }
    const t1 = performance.now(), wall1 = Date.now();
    // mean of the stack, then stretch so faint stars stand out (sky background to black, highlights kept)
    const out = g.createImageData(W, H), mean = new Float32Array(W * H * 3);
    for (let o = 0; o < W * H; o++) { const n = cnt[o] || 1; mean[o * 3] = sum[o * 3] / n; mean[o * 3 + 1] = sum[o * 3 + 1] / n; mean[o * 3 + 2] = sum[o * 3 + 2] / n; }
    const sample = []; for (let i = 0; i < mean.length; i += 3 * 97) sample.push(mean[i] * 0.3 + mean[i + 1] * 0.59 + mean[i + 2] * 0.11); sample.sort((a, b) => a - b);
    const bg = sample[Math.floor(sample.length * 0.3)] || 0, top = Math.max(bg + 8, sample[Math.floor(sample.length * 0.995)] || 255);
    for (let o = 0; o < W * H; o++) for (let k = 0; k < 3; k++) { const x = Math.max(0, (mean[o * 3 + k] - bg) / (top - bg)); out.data[o * 4 + k] = Math.min(255, 255 * Math.sqrt(x)); }
    for (let o = 0; o < W * H; o++) out.data[o * 4 + 3] = 255;
    g.putImageData(out, 0, 0);
    const gravity = gravityBetween(t0, t1);
    const utcMs = Math.round((wall0 + wall1) / 2);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.95));
    const file = new File([blob], "starfix-capture-" + new Date(utcMs).toISOString().replace(/[:.]/g, "-") + ".jpg", { type: "image/jpeg" });
    cs.lastFile = file;
    cs.lastMeta = { utcMs, utc: new Date(utcMs).toISOString(), frames, seconds: (t1 - t0) / 1000, width: W, height: H, gravity, userAgent: navigator.userAgent, starfix: "capture-1" };
    stop(); cs.busy = false;
    setMsg(`Captured ${frames} frames over ${cs.lastMeta.seconds.toFixed(1)} s${gravity ? `; gravity from ${gravity.samples} sensor readings (steadiness ±${(gravity.spreadDeg || 0).toFixed(2)}°)` : "; no motion sensor readings"}.`);
    if ($("camShare").checked) await recordGps();
    $("camAgain").hidden = false;
    window.StarfixApp.loadPhoto(file, { utcMs, gravity: gravity ? { down: gravity.down } : null });
  }

  // ---------- optional contribution ----------
  async function recordGps() {
    if (!navigator.geolocation) return;
    await new Promise(res => navigator.geolocation.getCurrentPosition(p => {
      cs.lastMeta.gps = { lat: p.coords.latitude, lon: p.coords.longitude, accuracyM: p.coords.accuracy, altitude: p.coords.altitude };
      $("camSave").hidden = false; res();
    }, () => { setMsg("Location wasn't shared, so nothing will be saved for training. The fix still works.", true); res(); }, { enableHighAccuracy: true, timeout: 15000 }));
  }
  async function saveContribution() {
    if (!cs.lastFile || !cs.lastMeta || !cs.lastMeta.gps) return;
    const img = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(cs.lastFile); });
    const blob = new Blob([JSON.stringify({ ...cs.lastMeta, image: img }, null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = cs.lastFile.name.replace(/\.jpg$/, ".starfix.json");
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  window.addEventListener("DOMContentLoaded", () => {
    $("tabUpload").addEventListener("click", () => showTab("upload"));
    $("tabCamera").addEventListener("click", () => showTab("camera"));
    $("camStart").addEventListener("click", start);
    $("camShoot").addEventListener("click", shoot);
    $("camAgain").addEventListener("click", () => { $("camAgain").hidden = true; $("camSave").hidden = true; showTab("camera"); start(); });
    $("camSave").addEventListener("click", saveContribution);
  });
  window.StarfixCapture = { gravityBetween, upFromAngles };
})();
