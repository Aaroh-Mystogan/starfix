/* Starfix background: the real sky in 3D.
   The 230 catalogue stars Starfix navigates by, placed at their true positions on the celestial sphere,
   with constellation figures and the Milky Way along its real galactic plane, viewed from the inside.
   The sphere turns with the sidereal day (sped up), tilts with the pointer, scroll and phone tilt, and
   a near layer of dust drifts past at true depth for parallax. Respects prefers-reduced-motion. */
(() => {
  "use strict";
  const S = window.Starfix; if (!S || !S.CATALOG) return;
  const cv = document.getElementById("sky3d"); if (!cv) return;
  const g = cv.getContext("2d", { alpha: false });
  const D2R = Math.PI / 180;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- seeded random ----------
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const vec = (raDeg, decDeg) => { const a = raDeg * D2R, d = decDeg * D2R; return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]; };
  const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };

  // ---------- catalogue stars ----------
  const TINT = [[255, 214, 170], [255, 236, 205], [255, 250, 240], [226, 236, 255], [196, 214, 255]];
  const stars = S.CATALOG.map(s => {
    const t = TINT[hash(s.name) % TINT.length];
    return { name: s.name, con: s.con, v: vec(s.ra, s.dec), mag: s.mag, r: Math.max(0.7, 3.4 - 0.62 * s.mag), col: t, tw: rnd() * 6.28, tws: 0.6 + rnd() * 1.6 };
  });
  const byName = new Map(stars.map(s => [s.name, s]));

  // ---------- faint field and Milky Way (galactic plane -> equatorial J2000) ----------
  const GAL = [[-0.0548755604, 0.4941094279, -0.8676661490], [-0.8734370902, -0.4448296300, -0.1980763734], [-0.4838350155, 0.7469822445, 0.4559837762]];
  const galToEq = (l, b) => { const x = Math.cos(b) * Math.cos(l), y = Math.cos(b) * Math.sin(l), z = Math.sin(b);
    return [GAL[0][0] * x + GAL[1][0] * y + GAL[2][0] * z, GAL[0][1] * x + GAL[1][1] * y + GAL[2][1] * z, GAL[0][2] * x + GAL[1][2] * y + GAL[2][2] * z]; };
  const field = [];
  for (let i = 0; i < 2600; i++) { const z = rnd() * 2 - 1, a = rnd() * 6.283, c = Math.sqrt(1 - z * z); field.push({ v: [c * Math.cos(a), c * Math.sin(a), z], r: 0.35 + rnd() * rnd() * 1.1, a: 0.25 + rnd() * 0.5 }); }
  const milky = [], glow = [];
  for (let i = 0; i < 4200; i++) {
    const l = rnd() * 6.283, core = Math.exp(-((((l + Math.PI) % 6.283) - Math.PI) ** 2) / 1.6); // brighter toward the galactic centre
    const b = (rnd() + rnd() + rnd() - 1.5) * (0.07 + 0.08 * core);
    milky.push({ v: galToEq(l, b), r: 0.3 + rnd() * 0.6, a: 0.18 + 0.45 * rnd() * (0.4 + core) });
  }
  for (let i = 0; i < 340; i++) {
    const l = rnd() * 6.283, core = Math.exp(-((((l + Math.PI) % 6.283) - Math.PI) ** 2) / 1.2);
    glow.push({ v: galToEq(l, (rnd() - 0.5) * 0.16), s: 0.05 + 0.07 * rnd(), a: 0.09 + 0.2 * core, hue: rnd() });
  }

  // ---------- constellation figures (catalogue names) ----------
  const FIG = {
    Orion: [["Betelgeuse", "Bellatrix"], ["Betelgeuse", "Meissa"], ["Meissa", "Bellatrix"], ["Betelgeuse", "Alnitak"], ["Bellatrix", "Mintaka"], ["Alnitak", "Alnilam"], ["Alnilam", "Mintaka"], ["Alnitak", "Saiph"], ["Mintaka", "Rigel"]],
    "Ursa Major": [["Dubhe", "Merak"], ["Merak", "Phecda"], ["Phecda", "Megrez"], ["Megrez", "Dubhe"], ["Megrez", "Alioth"], ["Alioth", "Mizar"], ["Mizar", "Alkaid"]],
    Cassiopeia: [["Caph", "Schedar"], ["Schedar", "Navi"], ["Navi", "Ruchbah"], ["Ruchbah", "Segin"]],
    Cygnus: [["Deneb", "Sadr"], ["Sadr", "Albireo"], ["Aljanah", "Sadr"], ["Sadr", "Fawaris"]],
    Lyra: [["Vega", "Sheliak"], ["Sheliak", "Sulafat"], ["Sulafat", "Vega"]],
    Scorpius: [["Acrab", "Dschubba"], ["Dschubba", "Fang"], ["Dschubba", "Alniyat"], ["Alniyat", "Antares"], ["Antares", "Paikauhale"], ["Paikauhale", "Larawag"], ["Larawag", "Xamidimura"], ["Xamidimura", "Eta Scorpii"], ["Eta Scorpii", "Sargas"], ["Sargas", "Iota Scorpii"], ["Iota Scorpii", "Girtab"], ["Girtab", "Shaula"], ["Shaula", "Lesath"]],
    Crux: [["Acrux", "Gacrux"], ["Mimosa", "Imai"]],
    Leo: [["Regulus", "Eta Leonis"], ["Eta Leonis", "Algieba"], ["Algieba", "Adhafera"], ["Adhafera", "Rasalas"], ["Algieba", "Zosma"], ["Zosma", "Denebola"], ["Denebola", "Chertan"], ["Chertan", "Regulus"]],
    Gemini: [["Castor", "Pollux"], ["Pollux", "Wasat"], ["Wasat", "Alhena"], ["Castor", "Mebsuta"], ["Mebsuta", "Tejat"]],
    Taurus: [["Aldebaran", "Prima Hyadum"], ["Prima Hyadum", "Ain"], ["Ain", "Elnath"], ["Aldebaran", "Tianguan"]],
    "Canis Major": [["Sirius", "Mirzam"], ["Sirius", "Wezen"], ["Wezen", "Adhara"], ["Wezen", "Aludra"]],
    Aquila: [["Tarazed", "Altair"], ["Altair", "Alshain"], ["Altair", "Delta Aquilae"], ["Delta Aquilae", "Okab"]],
    Pegasus: [["Markab", "Scheat"], ["Scheat", "Alpheratz"], ["Alpheratz", "Algenib"], ["Algenib", "Markab"], ["Markab", "Homam"], ["Homam", "Enif"]],
    Andromeda: [["Alpheratz", "Delta Andromedae"], ["Delta Andromedae", "Mirach"], ["Mirach", "Almach"]],
    Perseus: [["Mirfak", "Algol"], ["Mirfak", "Delta Persei"], ["Delta Persei", "Epsilon Persei"], ["Epsilon Persei", "Zeta Persei"]],
    Auriga: [["Capella", "Menkalinan"], ["Menkalinan", "Mahasim"], ["Mahasim", "Elnath"], ["Elnath", "Hassaleh"], ["Hassaleh", "Capella"]],
    "Boötes": [["Arcturus", "Izar"], ["Izar", "Seginus"], ["Arcturus", "Muphrid"]],
    "Ursa Minor": [["Polaris", "Kochab"], ["Kochab", "Pherkad"]],
    Sagittarius: [["Kaus Australis", "Kaus Media"], ["Kaus Media", "Kaus Borealis"], ["Kaus Media", "Alnasl"], ["Alnasl", "Kaus Australis"], ["Kaus Australis", "Ascella"], ["Ascella", "Tau Sagittarii"], ["Tau Sagittarii", "Nunki"], ["Nunki", "Phi Sagittarii"], ["Phi Sagittarii", "Kaus Borealis"], ["Phi Sagittarii", "Ascella"]],
    Virgo: [["Spica", "Porrima"], ["Porrima", "Vindemiatrix"], ["Porrima", "Heze"]],
    Centaurus: [["Rigil Kentaurus", "Hadar"]],
  };
  const figures = Object.entries(FIG).map(([name, segs]) => {
    const lines = segs.map(([a, b]) => [byName.get(a), byName.get(b)]).filter(([a, b]) => a && b);
    const ss = [...new Set(lines.flat())]; const c = ss.reduce((m, s) => [m[0] + s.v[0], m[1] + s.v[1], m[2] + s.v[2]], [0, 0, 0]);
    const l = Math.hypot(...c) || 1; return { name, lines, center: [c[0] / l, c[1] / l, c[2] / l], phase: rnd() * 6.28 };
  }).filter(f => f.lines.length);
  const figStars = new Set(figures.flatMap(f => f.lines.flat()));

  // ---------- near dust: true 3D points for parallax ----------
  const dust = []; for (let i = 0; i < 140; i++) dust.push({ x: (rnd() - 0.5) * 2, y: (rnd() - 0.5) * 2, z: 0.15 + rnd() * 0.85, r: 0.4 + rnd() * 1.2 });

  // ---------- sprites ----------
  const sprite = (rgb, size) => { const c = document.createElement("canvas"); c.width = c.height = size; const x = c.getContext("2d"), h = size / 2;
    const gr = x.createRadialGradient(h, h, 0, h, h, h); gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.18, `rgba(${rgb},.55)`); gr.addColorStop(0.5, `rgba(${rgb},.12)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = gr; x.fillRect(0, 0, size, size); return c; };
  const starSprites = TINT.map(t => sprite(t.join(","), 64));
  const nebA = sprite("120,140,255", 128), nebB = sprite("190,120,255", 128), nebC = sprite("255,200,170", 128);

  // ---------- view ----------
  let W = 0, H = 0, dpr = 1, f = 1, fBase = 1;
  function resize() {
    dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    fBase = f = Math.max(W, H) / (2 * Math.tan(50 * D2R));                     // ~100° across the long side
  }
  addEventListener("resize", resize); resize();

  let tx = 0, ty = 0, px = 0, py = 0, scroll = 0, sx = 0;            // pointer/tilt targets and eased values
  addEventListener("pointermove", e => { tx = e.clientX / W - 0.5; ty = e.clientY / H - 0.5; }, { passive: true });
  addEventListener("deviceorientation", e => { if (e.gamma != null) { tx = Math.max(-0.5, Math.min(0.5, e.gamma / 60)); ty = Math.max(-0.5, Math.min(0.5, (e.beta - 50) / 80)); } }, { passive: true });
  addEventListener("scroll", () => { scroll = scrollY; }, { passive: true });

  // camera basis from yaw (RA-like) and pitch (Dec-like)
  function basis(yaw, pitch) {
    const fw = [Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch)];
    const rt = [Math.sin(yaw), -Math.cos(yaw), 0];
    const up = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]];
    return { fw, rt, up };
  }
  const proj = (B, v) => { const z = v[0] * B.fw[0] + v[1] * B.fw[1] + v[2] * B.fw[2]; if (z < 0.12) return null;
    return [W / 2 + f * (v[0] * B.rt[0] + v[1] * B.rt[1] + v[2] * B.rt[2]) / z, H / 2 - f * (v[0] * B.up[0] + v[1] * B.up[1] + v[2] * B.up[2]) / z, z]; };

  // shooting stars
  const meteors = []; let nextMeteor = 3;
  function spawnMeteor() { const a = (200 + rnd() * 60) * D2R; meteors.push({ x: W * (0.2 + rnd() * 0.8), y: H * rnd() * 0.5, vx: Math.cos(a) * 900, vy: -Math.sin(a) * 900, life: 0, max: 0.6 + rnd() * 0.5 }); }

  // caption of the constellations in view
  const cap = document.getElementById("skyNow"); let capT = 0;

  const T0 = performance.now(); let last = T0, running = true;
  // sidereal start so the sky matches roughly what is up over the Americas now
  const yaw0 = (S.gmstDeg(S.jdFromDate(new Date())) - 90) * D2R;

  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now; const t = (now - T0) / 1000;
    const ease = 1 - Math.pow(0.0015, dt);
    px += (tx - px) * ease; py += (ty - py) * ease; sx += (scroll - sx) * ease;
    const yaw = yaw0 + (reduce ? 0 : t * 0.012) + px * 0.5 + sx * 0.0006;
    const pitch = 0.35 - py * 0.35 - Math.min(0.9, sx * 0.0004);
    const B = basis(yaw, pitch);
    // opening fly-in: the view starts wide and settles
    const intro = reduce ? 1 : 1 - Math.pow(1 - Math.min(1, t / 2.6), 3);
    f = fBase * (0.45 + 0.55 * intro);

    // ground: deep sky gradient
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#050816"); bg.addColorStop(0.6, "#0a1030"); bg.addColorStop(1, "#140f2c");
    g.globalCompositeOperation = "source-over"; g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "lighter";

    // Milky Way glow
    for (const n of glow) { const q = proj(B, n.v); if (!q) continue; const s = n.s * f / q[2] * 2.2; if (q[0] < -s || q[0] > W + s || q[1] < -s || q[1] > H + s) continue;
      g.globalAlpha = n.a; g.drawImage(n.hue < 0.55 ? nebA : n.hue < 0.85 ? nebB : nebC, q[0] - s, q[1] - s, 2 * s, 2 * s); }
    // faint field + Milky Way grains
    g.fillStyle = "#dfe6ff";
    for (const arr of [field, milky]) for (const p of arr) { const q = proj(B, p.v); if (!q || q[0] < 0 || q[0] > W || q[1] < 0 || q[1] > H) continue;
      g.globalAlpha = p.a; g.fillRect(q[0], q[1], p.r * 1.4, p.r * 1.4); }

    // constellation figures
    g.globalCompositeOperation = "source-over"; g.lineCap = "round";
    for (const fg of figures) {
      const c = proj(B, fg.center); if (!c) continue;
      const centre = 1 - Math.min(1, Math.hypot(c[0] - W / 2, c[1] - H / 2) / (0.75 * Math.max(W, H)));
      const pulse = reduce ? 1 : 0.75 + 0.25 * Math.sin(t * 0.5 + fg.phase);
      const a = 0.12 + 0.4 * centre * pulse; if (a < 0.05) continue;
      g.strokeStyle = `rgba(143,183,255,${a.toFixed(3)})`; g.lineWidth = 1;
      g.beginPath();
      for (const [s1, s2] of fg.lines) { const p1 = proj(B, s1.v), p2 = proj(B, s2.v); if (!p1 || !p2) continue;
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1], L = Math.hypot(dx, dy) || 1, gap = Math.min(7, L / 4);   // stop short of the stars
        g.moveTo(p1[0] + dx / L * gap, p1[1] + dy / L * gap); g.lineTo(p2[0] - dx / L * gap, p2[1] - dy / L * gap); }
      g.stroke();
      if (centre > 0.45 && W > 520 && Math.abs(c[0] - W / 2) > Math.min(500, W * 0.36)) {   // keep labels out of the reading column
        g.globalAlpha = Math.min(0.55, (centre - 0.45) * 2) * pulse; g.fillStyle = "#b9cbff";
        g.font = "500 11px 'IBM Plex Mono', ui-monospace, monospace"; g.textAlign = "center";
        g.fillText(fg.name.toUpperCase().split("").join(" "), c[0], c[1] + 4); g.globalAlpha = 1;
      }
    }

    // catalogue stars
    g.globalCompositeOperation = "lighter";
    for (const s of stars) { const q = proj(B, s.v); if (!q || q[0] < -20 || q[0] > W + 20 || q[1] < -20 || q[1] > H + 20) continue;
      const tw = reduce ? 1 : 0.82 + 0.18 * Math.sin(t * s.tws + s.tw);
      const r = s.r * (figStars.has(s) ? 1.15 : 1) * (0.9 + 0.25 / q[2]);
      g.globalAlpha = Math.min(1, 0.55 + 0.45 * tw);
      const sz = r * 7; g.drawImage(starSprites[TINT.indexOf(s.col)], q[0] - sz / 2, q[1] - sz / 2, sz, sz);
      if (s.mag < 0.6) { g.globalAlpha = 0.18 * tw; g.strokeStyle = `rgb(${s.col})`; g.lineWidth = 0.6;     // diffraction spikes on the brightest
        g.beginPath(); g.moveTo(q[0] - sz * 1.3, q[1]); g.lineTo(q[0] + sz * 1.3, q[1]); g.moveTo(q[0], q[1] - sz * 1.3); g.lineTo(q[0], q[1] + sz * 1.3); g.stroke(); }
    }

    // near dust (parallax)
    g.fillStyle = "#cfd8ff";
    for (const d of dust) { if (!reduce) { d.z -= dt * 0.012; if (d.z < 0.15) { d.z = 1; d.x = (rnd() - 0.5) * 2; d.y = (rnd() - 0.5) * 2; } }
      const x = W / 2 + (d.x - px * 0.6 * (1 - d.z)) * W * 0.6 / d.z, y = H / 2 + (d.y - py * 0.6 * (1 - d.z)) * H * 0.6 / d.z - sx * 0.15 * (1 - d.z);
      if (x < 0 || x > W || y < 0 || y > H) continue; g.globalAlpha = 0.25 * (1 - d.z) + 0.05; const r = d.r / d.z * 0.6; g.fillRect(x, y, r, r); }

    // meteors
    if (!reduce) { nextMeteor -= dt; if (nextMeteor < 0) { spawnMeteor(); nextMeteor = 5 + rnd() * 9; } }
    for (let i = meteors.length - 1; i >= 0; i--) { const m = meteors[i]; m.life += dt; if (m.life > m.max) { meteors.splice(i, 1); continue; }
      m.x += m.vx * dt; m.y += m.vy * dt; const k = 1 - m.life / m.max, len = 0.11;
      const gr = g.createLinearGradient(m.x, m.y, m.x - m.vx * len, m.y - m.vy * len); gr.addColorStop(0, `rgba(255,245,220,${0.9 * k})`); gr.addColorStop(1, "rgba(255,245,220,0)");
      g.globalAlpha = 1; g.strokeStyle = gr; g.lineWidth = 1.6; g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(m.x - m.vx * len, m.y - m.vy * len); g.stroke(); }

    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    // keep the reading column calm
    const vg = g.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.2, W / 2, H * 0.5, Math.max(W, H) * 0.75);
    vg.addColorStop(0, "rgba(5,8,22,.35)"); vg.addColorStop(1, "rgba(5,8,22,0)"); g.fillStyle = vg; g.fillRect(0, 0, W, H);

    if (cap && now - capT > 1500) { capT = now;
      const vis = figures.map(fg => ({ fg, q: proj(B, fg.center) })).filter(o => o.q && o.q[0] > 0 && o.q[0] < W && o.q[1] > 0 && o.q[1] < H)
        .sort((a, b) => Math.hypot(a.q[0] - W / 2, a.q[1] - H / 2) - Math.hypot(b.q[0] - W / 2, b.q[1] - H / 2)).slice(0, 3).map(o => o.fg.name);
      cap.textContent = vis.length ? "Drifting past: " + vis.join(" · ") : ""; }
    if (!reduce) requestAnimationFrame(frame);
  }
  document.addEventListener("visibilitychange", () => { running = !document.hidden; if (running && !reduce) { last = performance.now(); requestAnimationFrame(frame); } });
  if (reduce) { addEventListener("resize", () => requestAnimationFrame(frame)); addEventListener("scroll", () => requestAnimationFrame(frame), { passive: true }); }
  requestAnimationFrame(frame);
})();
