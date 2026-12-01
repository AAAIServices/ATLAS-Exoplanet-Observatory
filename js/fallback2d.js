/*
 * ATLAS · Renderizador 2D (Canvas 2D)
 * Para equipos sin WebGL o con pocos recursos. Proyecta una textura procedural
 * sobre una esfera ortográfica de baja resolución y la escala con suavizado.
 * Comparte interfaz con scene3d.js para que main.js no distinga entre ambos.
 */
import { PLANETS, mapPosition } from './data.js';

/* ---------- Ruido de valor 3D (determinista) ---------- */
function hash(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const fade = (t) => t * t * (3 - 2 * t);
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), xf), l(c(0, 1, 0), c(1, 1, 0), xf), yf),
    l(l(c(0, 0, 1), c(1, 0, 1), xf), l(c(0, 1, 1), c(1, 1, 1), xf), yf),
    zf
  ) * 2 - 1;
}
function fbm(x, y, z, oct = 5) {
  let v = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x, y, z); x = x * 2.03 + 1.7; y = y * 2.03 + 9.2; z = z * 2.03 + 3.1; a *= 0.5; }
  return v;
}
const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sstep = (e0, e1, x) => { const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t); };

const TW = 384, TH = 192;

/** Genera textura equirectangular (color + altura) para un planeta. */
function buildTexture(p) {
  const s = p.shader;
  const C = { deep: hexRgb(s.deep), shallow: hexRgb(s.shallow), low: hexRgb(s.low), high: hexRgb(s.high), ice: hexRgb(s.ice) };
  const color = new Uint8ClampedArray(TW * TH * 3);
  const height = new Float32Array(TW * TH);
  const water = new Uint8Array(TW * TH);
  for (let j = 0; j < TH; j++) {
    const lat = (0.5 - (j + 0.5) / TH) * Math.PI;
    const y = Math.sin(lat), cl = Math.cos(lat);
    for (let i = 0; i < TW; i++) {
      const lon = (i / TW) * Math.PI * 2;
      const x = cl * Math.cos(lon), z = cl * Math.sin(lon);
      const sx = x * s.noiseScale + s.seed, sy = y * s.noiseScale + s.seed, sz = z * s.noiseScale + s.seed;
      let h, c, w = 0;
      if (s.type === 0) {
        h = fbm(sx, sy, sz) * 0.75 + 0.5;
        if (h < s.sea) { c = mix(C.deep, C.shallow, sstep(s.sea - 0.3, s.sea, h)); w = 1; }
        else c = mix(C.low, C.high, sstep(s.sea, 1.05, h));
        const ice = sstep(0.78, 0.9, Math.abs(y) + (h - 0.5) * 0.25);
        c = mix(c, C.ice, ice); if (ice > 0.5) w = 0;
      } else if (s.type === 1) {
        h = fbm(sx, sy * 1.5, sz) * 0.7 + 0.55;
        const cn = 1 - Math.abs(vnoise(sx * 0.8 + 4, sy * 0.8 + 4, sz * 0.8 + 4));
        h -= Math.pow(cn, 22) * 0.16 * sstep(0.35, 0, Math.abs(y));
        c = mix(C.deep, C.shallow, sstep(0, 0.3, h));
        c = mix(c, C.low, sstep(0.25, 0.55, h));
        c = mix(c, C.high, sstep(0.55, 0.95, h));
        c = mix(c, C.ice, sstep(0.86, 0.95, Math.abs(y)));
      } else {
        const warp = fbm(sx * 1.2, sy * 3, sz * 1.2, 4) * 0.35;
        const la = y + warp * 0.35;
        let b = Math.sin(la * 17 + s.seed) * 0.5 + 0.5;
        b = b * 0.75 + (Math.sin(la * 41) * 0.5 + 0.5) * 0.25;
        const dl = lon - 1.2 - Math.PI, dy = (y + 0.32) * 2.6;
        const storm = sstep(0.32, 0, Math.hypot(((dl + Math.PI * 3) % (Math.PI * 2)) - Math.PI, dy * 1.6));
        h = b * (1 - storm) + (1 - b * 0.4) * storm;
        c = mix(C.deep, C.shallow, sstep(0, 0.35, h));
        c = mix(c, C.low, sstep(0.35, 0.7, h));
        c = mix(c, C.high, sstep(0.7, 1, h));
      }
      const k = j * TW + i;
      color[k * 3] = c[0]; color[k * 3 + 1] = c[1]; color[k * 3 + 2] = c[2];
      height[k] = h; water[k] = w;
    }
  }
  // Máscara de curvas de nivel (precalculada)
  const contour = new Uint8Array(TW * TH);
  for (let j = 1; j < TH - 1; j++) for (let i = 0; i < TW; i++) {
    const k = j * TW + i, a = Math.floor(height[k] * 14), r = Math.floor(height[j * TW + ((i + 1) % TW)] * 14), d = Math.floor(height[k + TW] * 14);
    if (a !== r || a !== d) contour[k] = 1;
    if (i % 32 === 0 || j % 16 === 0) contour[k] = Math.max(contour[k], 2); // retícula 15°
  }
  return { color, water, contour, ambient: hexRgb(p.ambient), atmo: hexRgb(s.atmo), ring: s.ring, ringColor: C.high };
}

export function createScene2D(canvas, { quality = 'low' } = {}) {
  const ctx = canvas.getContext('2d', { alpha: true });
  const D = quality === 'high' ? 240 : 180; // resolución del disco
  const disk = document.createElement('canvas'); disk.width = disk.height = D;
  const dctx = disk.getContext('2d');
  const img = dctx.createImageData(D, D);

  // Geometría precalculada del disco (independiente del planeta)
  const L = (() => { const v = [-1, 0.2, 0.3]; const m = Math.hypot(...v); return v.map((x) => x / m); })();
  const lutLon = new Float32Array(D * D), lutRow = new Int32Array(D * D), lutShade = new Float32Array(D * D), lutRim = new Float32Array(D * D), lutSpec = new Float32Array(D * D);
  const inside = new Uint8Array(D * D);
  for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) {
    const nx = (x + 0.5) / D * 2 - 1, ny = 1 - (y + 0.5) / D * 2;
    const r2 = nx * nx + ny * ny; const k = y * D + x;
    if (r2 > 1) continue;
    inside[k] = r2 > 0.985 ? 2 : 1;
    const nz = Math.sqrt(1 - r2);
    const lat = Math.asin(ny);
    lutRow[k] = Math.min(TH - 1, Math.floor((0.5 - lat / Math.PI) * TH));
    lutLon[k] = Math.atan2(nx, nz) / (Math.PI * 2); // -0.5..0.5
    const ndl = nx * L[0] + ny * L[1] + nz * L[2];
    lutShade[k] = Math.max(ndl, 0) * sstep(-0.06, 0.12, ndl) * 1.35 + 0.012;
    lutRim[k] = Math.pow(1 - nz, 3) * (0.15 + 0.85 * sstep(-0.25, 0.5, ndl));
    // especular (vista frontal)
    const rz = 2 * ndl * nz - L[2];
    lutSpec[k] = Math.pow(Math.max(rz, 0), 48) * 0.55 * sstep(0, 0.2, ndl) * 255;
  }

  const cache = new Map();
  let tex = null, current = null;
  let travel = null, pending = null;
  let spin = 0.15, width = 1, height = 1, dpr = 1;
  let starsLayer = null;
  let mapRot = 0.6;
  const mapFocus = [0, 0, 0];
  const MAP_K = 1 / 50;
  const sysPos = Object.fromEntries(PLANETS.map((p) => [p.id, mapPosition(p).map((v) => v * MAP_K)]));
  const neighbours = Array.from({ length: 420 }, () => {
    const r = 7 * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
    return [Math.cos(a) * r, (Math.random() + Math.random() - 1) * 0.6, Math.sin(a) * r];
  });
  const streaks = Array.from({ length: 260 }, () => ({ a: Math.random() * Math.PI * 2, p: Math.random(), s: 0.6 + Math.random() * 0.8 }));
  let travelPhase = 0;
  let lastProj = [];
  const smooth = (x) => x * x * (3 - 2 * x);


  function buildStars() {
    starsLayer = document.createElement('canvas');
    const W = (starsLayer.width = Math.round(width * dpr)), H = (starsLayer.height = Math.round(height * dpr));
    const g = starsLayer.getContext('2d');
    g.fillStyle = '#020306'; g.fillRect(0, 0, W, H);
    // Vía Láctea: banda diagonal de luz difusa, más cálida hacia un extremo
    const ax = 0, ay = H * 0.95, bx = W, by = H * 0.05, len = Math.hypot(bx - ax, by - ay);
    const nx = -(by - ay) / len, ny = (bx - ax) / len;
    const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
    const onBand = (spread) => { const t = Math.random(), o = gauss() * spread; return [ax + (bx - ax) * t + nx * o, ay + (by - ay) * t + ny * o, t]; };
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 140; i++) {
      const [x, y, t] = onBand(Math.min(W, H) * 0.12);
      const r = (40 + Math.random() * 120) * dpr;
      const warm = Math.max(0, 1 - Math.abs(t - 0.3) * 2.5);
      const c = warm > 0.3 ? '255,215,170' : '160,180,235';
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(' + c + ',' + (0.012 + warm * 0.018).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(' + c + ',0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // Estrellas: la mayoría tenues, color por temperatura, concentradas en la banda
    const tints = ['255,189,133', '255,210,166', '255,240,222', '246,244,255', '212,222,254', '180,198,255'];
    const n = Math.round((width * height) / 260);
    for (let i = 0; i < n; i++) {
      const [x, y] = Math.random() < 0.5 ? onBand(Math.min(W, H) * 0.16) : [Math.random() * W, Math.random() * H];
      const m = Math.pow(Math.random(), 5);
      g.fillStyle = 'rgba(' + tints[(Math.random() * tints.length) | 0] + ',' + (0.18 + m * 0.82).toFixed(2) + ')';
      g.beginPath(); g.arc(x, y, (0.35 + m * 1.3) * dpr, 0, Math.PI * 2); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }

  function getTex(p) { if (!cache.has(p.id)) cache.set(p.id, buildTexture(p)); return cache.get(p.id); }

  function paintDisk(contourAmt, atmoAmt) {
    const data = img.data, t = tex, amb = t.ambient, atm = t.atmo;
    const off = spin / (Math.PI * 2);
    const ca = contourAmt;
    for (let k = 0, n = D * D; k < n; k++) {
      const o = k * 4;
      if (!inside[k]) { data[o + 3] = 0; continue; }
      let u = lutLon[k] + off; u -= Math.floor(u);
      const ti = lutRow[k] * TW + ((u * TW) | 0);
      const sh = lutShade[k];
      let r = t.color[ti * 3] * sh, g = t.color[ti * 3 + 1] * sh, b = t.color[ti * 3 + 2] * sh;
      if (t.water[ti]) { const sp = lutSpec[k]; r += sp; g += sp; b += sp; }
      if (ca > 0.01) {
        const c = t.contour[ti];
        r *= 1 - ca * 0.45; g *= 1 - ca * 0.45; b *= 1 - ca * 0.45;
        if (c) { const w = (c === 1 ? 0.6 : 0.1) * ca * (0.35 + 0.65 * Math.min(sh, 1)); r += amb[0] * w; g += amb[1] * w; b += amb[2] * w; }
      }
      const rim = lutRim[k] * (0.35 + atmoAmt * 0.9);
      r += atm[0] * rim; g += atm[1] * rim; b += atm[2] * rim;
      data[o] = r; data[o + 1] = g; data[o + 2] = b;
      data[o + 3] = inside[k] === 2 ? 160 : 255;
    }
    dctx.putImageData(img, 0, 0);
  }

  function ellipse(cx, cy, rx, ry, rot, a0, a1) { ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, rot, a0, a1); }

  function drawRings(cx, cy, R, front, alpha) {
    const rot = -0.18, ry = 0.28;
    ctx.save();
    ctx.globalAlpha = alpha;
    const c = tex.ringColor;
    for (let i = 0; i < 26; i++) {
      const t = i / 25, rr = R * (1.45 + t * 1.1);
      const band = 0.55 + 0.45 * Math.sin(t * 62) * Math.sin(t * 17 + 1.3);
      if (Math.abs(t - 0.62) < 0.03) continue;
      ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${(band * 0.26).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, R * 0.045);
      ellipse(cx, cy, rr, rr * ry, rot, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function startTravel(p, { mode, distance = 100, reducedMotion }) {
    const dur = reducedMotion ? 0.35 : 1.6 + 1.3 * Math.min(distance / 360, 1);
    travel = { from: current, to: p, t: 0, dur, mode: reducedMotion ? 'fade' : mode, distance };
  }

  /* Proyección ortográfica inclinada del mapa (misma convención que la vista 3D). */
  function makeProj(state, W, H) {
    const S = (1.586 * H) / state.zoom;
    const cx = W / 2 + (state.x * W) / 2, cy = H / 2 - (state.y * H) / 2;
    const c = Math.cos(mapRot), s = Math.sin(mapRot), st = Math.sin(state.tilt), ct = Math.cos(state.tilt);
    return {
      S, st,
      p(x, y, z) {
        const X = x - mapFocus[0], Y = y - mapFocus[1], Z = z - mapFocus[2];
        const xr = X * c + Z * s, zr = -X * s + Z * c;
        return [cx + xr * S, cy - (Y * ct - zr * st) * S];
      },
    };
  }

  function drawGlow(x, y, r, rgb, a) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.18, `rgba(${rgb},${a * 0.8})`); g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  function drawMap(state, mapS, time, reducedMotion) {
    const W = canvas.width, H = canvas.height, m = state.map;
    const P = makeProj(state, W, H);
    ctx.save();
    ctx.lineWidth = 1 * dpr;
    // anillos de distancia (círculos en el plano → elipses)
    const o = P.p(0, 0, 0);
    for (const r of [50, 100, 200, 300]) {
      ctx.strokeStyle = `rgba(159,188,255,${(r === 300 ? 0.28 : 0.16) * m})`;
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2, q = P.p(Math.cos(a) * r * MAP_K, 0, Math.sin(a) * r * MAP_K);
        i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]);
      }
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(174,194,230,${0.5 * m})`;
    for (const n of neighbours) { const q = P.p(n[0], n[1], n[2]); ctx.fillRect(q[0], q[1], 1.2 * dpr, 1.2 * dpr); }
    // ruta Tierra → actual
    const cur = sysPos[current.id];
    const qc = P.p(cur[0], cur[1], cur[2]);
    ctx.setLineDash([5 * dpr, 4 * dpr]);
    ctx.strokeStyle = current.ambient; ctx.globalAlpha = 0.7 * m;
    ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(qc[0], qc[1]); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    // sistemas: alfiler hasta el plano + brillo
    lastProj = [{ id: 'sol', x: o[0] / dpr, y: o[1] / dpr, visible: true }];
    drawGlow(o[0], o[1], 16 * dpr, '255,241,216', m);
    for (const p of PLANETS) {
      const v = sysPos[p.id], q = P.p(v[0], v[1], v[2]), base = P.p(v[0], 0, v[2]);
      ctx.strokeStyle = `rgba(191,211,255,${0.35 * m})`;
      ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(base[0], base[1]); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(base[0], base[1], 0.09 * P.S, 0.09 * P.S * P.st, 0, 0, Math.PI * 2); ctx.stroke();
      const isCur = p.id === current.id;
      const rgb = hexRgb(p.shader.sunColor).join(',');
      drawGlow(q[0], q[1], (isCur ? 22 + (reducedMotion ? 0 : 2 * Math.sin(time * 2.4)) : 13) * dpr, rgb, m);
      lastProj.push({ id: p.id, x: q[0] / dpr, y: q[1] / dpr, visible: true });
    }
    // tramo de viaje con pulso
    if (mapS >= 0) {
      const a = sysPos[travel.from.id], b = sysPos[travel.to.id];
      const qa = P.p(a[0], a[1], a[2]), qb = P.p(b[0], b[1], b[2]);
      ctx.strokeStyle = `rgba(255,255,255,${0.85 * m * Math.sin(Math.PI * Math.min(mapS * 1.15, 1))})`;
      ctx.beginPath(); ctx.moveTo(qa[0], qa[1]); ctx.lineTo(qb[0], qb[1]); ctx.stroke();
      drawGlow(qa[0] + (qb[0] - qa[0]) * mapS, qa[1] + (qb[1] - qa[1]) * mapS, 14 * dpr, '255,255,255', m * Math.sin(Math.PI * mapS));
    }
    ctx.restore();
  }

  function drawStreaks(cx, cy, e, dt) {
    const W = canvas.width, H = canvas.height, maxR = Math.hypot(W, H) * 0.6;
    travelPhase += dt * (0.2 + 2.2 * e * e);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const s of streaks) {
      let r = (s.p + travelPhase * s.s) % 1;
      r = r * r;
      const r0 = 20 * dpr + r * maxR, len = e * e * maxR * 0.35 * (0.3 + r);
      const ca = Math.cos(s.a), sa = Math.sin(s.a);
      ctx.strokeStyle = `rgba(220,232,255,${(e * Math.min(r * 3, 1) * 0.8).toFixed(3)})`;
      ctx.lineWidth = (0.6 + r * 1.6) * dpr;
      ctx.beginPath(); ctx.moveTo(cx + ca * r0, cy + sa * r0); ctx.lineTo(cx + ca * (r0 + len), cy + sa * (r0 + len)); ctx.stroke();
    }
    ctx.restore();
  }

  return {
    kind: '2d',
    setPlanet(p, { immediate = false } = {}) {
      if (!current || immediate) {
        current = p; tex = getTex(p);
        const v = sysPos[p.id]; mapFocus[0] = v[0] / 2; mapFocus[1] = v[1] / 2; mapFocus[2] = v[2] / 2;
        return;
      }
      if (current.id === p.id) return;
      startTravel(p, { mode: 'hyper' });
    },
    travel(p, { distance, reducedMotion, mapVisible }) {
      if (!current) { this.setPlanet(p, { immediate: true }); return; }
      if (travel) { pending = { p, distance }; return; }
      if (current.id === p.id) return;
      startTravel(p, { mode: mapVisible ? 'map' : 'hyper', distance, reducedMotion });
    },
    getTravel() {
      if (!travel) return null;
      return { w: Math.min(travel.t, 1), mode: travel.mode, from: travel.from, to: travel.to, distance: travel.distance };
    },
    projectMap() { return lastProj; },
    addSpin(rad) { spin += rad; },
    addMapSpin(rad) { mapRot += rad; },
    resize(w, h, ratio) {
      width = w; height = h; dpr = ratio;
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
      buildStars();
    },
    render(state, dt, time, { reducedMotion }) {
      let swapDim = 1, swapScale = 1, warpE = 0, mapS = -1;
      if (travel) {
        travel.t += dt / travel.dur;
        const w = Math.min(travel.t, 1);
        if (w >= 0.5 && current !== travel.to) { current = travel.to; tex = getTex(current); }
        const env = smooth(Math.min(w / 0.28, 1)) * (1 - smooth(Math.max((w - 0.72) / 0.28, 0)));
        const k = w < 0.5 ? w / 0.5 : (1 - w) / 0.5;
        if (travel.mode === 'hyper') { warpE = env; swapDim = 1 - k * 0.95; swapScale = 1 - 0.4 * env; }
        else { swapDim = 1 - k * 0.95; swapScale = travel.mode === 'fade' ? 1 : 1 - 0.1 * k; if (travel.mode === 'map') mapS = smooth(w); }
        if (travel.t >= 1) {
          mapS = -1;
          travel = null;
          if (pending && pending.p !== current) { const q = pending; pending = null; startTravel(q.p, { mode: state.map > 0.5 ? 'map' : 'hyper', distance: q.distance, reducedMotion }); }
          else pending = null;
        }
      }
      if (!reducedMotion) { spin += dt * 0.045; mapRot += dt * 0.03; }
      const map = state.map || 0;
      // foco del mapa
      {
        const a = sysPos[(travel && travel.mode === 'map' ? travel.from : current).id];
        let tx = a[0] / 2, ty = a[1] / 2, tz = a[2] / 2;
        if (mapS >= 0) { const b = sysPos[travel.to.id]; tx += (b[0] / 2 - tx) * mapS; ty += (b[1] / 2 - ty) * mapS; tz += (b[2] / 2 - tz) * mapS; }
        else { const c = sysPos[current.id]; tx = c[0] / 2; ty = c[1] / 2; tz = c[2] / 2; }
        const k = reducedMotion || mapS >= 0 ? 1 : 1 - Math.exp(-dt * 4);
        mapFocus[0] += (tx - mapFocus[0]) * k; mapFocus[1] += (ty - mapFocus[1]) * k; mapFocus[2] += (tz - mapFocus[2]) * k;
      }

      const W = canvas.width, H = canvas.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = (0.6 + 0.4 * state.dim) * (1 - 0.6 * warpE);
      if (starsLayer) ctx.drawImage(starsLayer, -state.px * 8 * dpr, -state.py * 6 * dpr);
      ctx.globalAlpha = 1;

      if (map > 0.01) drawMap(state, mapS, time, reducedMotion);

      const dim = state.dim * swapDim;
      const cx = W / 2 + state.x * W / 2 + state.px * 6 * dpr;
      const cy = H / 2 - state.y * H / 2 + state.py * 4 * dpr;
      const R = (1.586 * H / state.zoom) * 0.98 * swapScale * (tex.ring ? 0.66 : 1) * Math.max(1 - map * 1.05, 0);
      const atm = tex.atmo;
      if (warpE > 0.001) drawStreaks(cx, cy, warpE, dt);
      if (R < 0.5) return;

      // Órbita y estrella
      if (state.orbit > 0.01) {
        const a = R * 4.4, e = Math.min(0.6, current.eccentricity * 1.6 + 0.02), b = a * Math.sqrt(1 - e * e);
        const sq = Math.max(0.18, Math.sin(state.tilt + 0.2));
        const th0 = Math.PI * 0.86;
        const ecx = cx + a * Math.cos(th0), ecy = cy - b * Math.sin(th0) * sq; // estrella a la izquierda, como en 3D
        ctx.save();
        ctx.globalAlpha = state.orbit * 0.75;
        ctx.setLineDash([6 * dpr, 5 * dpr]);
        ctx.strokeStyle = current.ambient; ctx.lineWidth = 1 * dpr;
        ellipse(ecx, ecy, a, b * sq, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        const sx = ecx - a * e, sy = ecy;
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, R * 1.4);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,240,220,.9)'); g.addColorStop(1, 'rgba(255,200,150,0)');
        ctx.globalAlpha = state.orbit; ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(sx, sy, R * 1.4, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }

      // Halo atmosférico
      const glowR = R * (1.18 + 0.2 * state.atmo);
      const gg = ctx.createRadialGradient(cx, cy, R * 0.92, cx, cy, glowR);
      const ga = (0.18 + 0.45 * state.atmo) * dim;
      gg.addColorStop(0, `rgba(${atm[0]},${atm[1]},${atm[2]},${ga.toFixed(3)})`);
      gg.addColorStop(1, `rgba(${atm[0]},${atm[1]},${atm[2]},0)`);
      ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(cx, cy, glowR, 0, Math.PI * 2); ctx.fill();

      if (tex.ring && state.ring > 0.01) drawRings(cx, cy, R, false, state.ring * dim);

      paintDisk(state.contour, state.atmo);
      ctx.save();
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(disk, cx - R, cy - R, R * 2, R * 2);
      ctx.restore();
      if (dim < 1) { // oscurecido coherente con la vista 3D
        ctx.save(); ctx.globalAlpha = 1 - Math.max(0, dim); ctx.fillStyle = '#020306';
        ctx.beginPath(); ctx.arc(cx, cy, R + 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }

      if (tex.ring && state.ring > 0.01) drawRings(cx, cy, R, true, state.ring * dim);
    },
    destroy() { cache.clear(); },
  };
}
