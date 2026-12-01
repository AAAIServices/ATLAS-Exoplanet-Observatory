/*
 * ATLAS · Laboratorio de tránsitos
 * Simula el método de detección por tránsito:
 *  - Estrella con oscurecimiento del limbo cuadrático (u1, u2).
 *  - Flujo bloqueado integrado numéricamente sobre el disco del planeta.
 *  - Observaciones con ruido gaussiano; cada tránsito se apila (plegado en fase)
 *    y la media por intervalos muestra cómo el ruido se promedia con el tiempo.
 * Todos los parámetros de partida salen del catálogo ficticio.
 */
import { PLANETS, byId } from './data.js';
import { fmt } from './format.js';

const U1 = 0.42, U2 = 0.22;
const NORM = Math.PI * (1 - U1 / 3 - U2 / 6);
const R_EARTH_IN_SUN = 0.009158;
const AU_IN_SUN = 215.03;
const NOBS = 180;   // observaciones por paso
const NB = 72;      // intervalos para la media
const PASS_SECONDS = 7;

const intensity = (r2) => { const q = 1 - Math.sqrt(Math.max(1 - r2, 0)); return 1 - U1 * q - U2 * q * q; };

/** Flujo relativo con el planeta (radio k, en radios estelares) centrado en (x, y). */
function flux(x, y, k) {
  const d = Math.hypot(x, y);
  if (d >= 1 + k) return 1;
  const n = k < 0.03 ? 8 : 16, step = (2 * k) / n;
  let blocked = 0;
  for (let i = 0; i < n; i++) {
    const sx = x - k + (i + 0.5) * step;
    for (let j = 0; j < n; j++) {
      const sy = y - k + (j + 0.5) * step;
      if ((sx - x) ** 2 + (sy - y) ** 2 > k * k) continue;
      const r2 = sx * sx + sy * sy;
      if (r2 < 1) blocked += intensity(r2);
    }
  }
  return 1 - (blocked * step * step) / NORM;
}

const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function presetFor(p) {
  return {
    id: p.id, name: p.name,
    k: (p.radiusRe * R_EARTH_IN_SUN) / p.starRadius,
    aRs: (p.axisAu * AU_IN_SUN) / p.starRadius,
    P: p.periodDays,
    star: hexRgb(p.shader.sunColor),
    b: 0.3,
  };
}

export function initTransitLab({ initialId } = {}) {
  const section = document.getElementById('transitos');
  if (!section) return null;
  const $ = (s) => section.querySelector(s);
  const starCv = $('#lab-star'), curveCv = $('#lab-curve');
  const sctx = starCv.getContext('2d'), cctx = curveCv.getContext('2d');
  const el = {
    k: $('#lab-k'), b: $('#lab-b'), noise: $('#lab-noise'), time: $('#lab-time'),
    kOut: $('#lab-k-out'), bOut: $('#lab-b-out'), noiseOut: $('#lab-noise-out'),
    play: $('#lab-play'), reset: $('#lab-reset'),
    depth: $('#lab-depth'), dur: $('#lab-dur'), count: $('#lab-count'), snr: $('#lab-snr'),
    status: $('#lab-status'), need: $('#lab-need'), summary: $('#lab-summary'),
    presets: Array.from(section.querySelectorAll('[data-preset]')),
    challengeBtn: $('#lab-challenge'), quiz: $('#lab-quiz'), feedback: $('#lab-feedback'),
    answers: Array.from(section.querySelectorAll('[data-answer]')), exit: $('#lab-exit'), next: $('#lab-next'),
    params: $('#lab-params'),
  };

  const reduced = () => document.documentElement.classList.contains('reduce-motion');
  let base = presetFor(byId(initialId || PLANETS[0].id));
  const s = { k: base.k, b: base.b, noise: 120, aRs: base.aRs, P: base.P, star: base.star, preset: base.id };
  let t = -1, playing = !reduced(), lastIdx = -1;
  let raw = [], binSum = new Float64Array(NB), binCnt = new Uint32Array(NB), nTransits = 0;
  let model = [], depth = 0, T14 = 0, Tref = 1, Hw = 1;
  let challenge = null;
  let hoverX = null;
  let starImg = null, starImgKey = '';
  let active = false, raf = 0, last = 0, dirty = true;

  /* ---------- Modelo ---------- */
  function recompute() {
    Tref = (s.P * 24 / Math.PI) * Math.asin(Math.min(1, (1 + s.k) / s.aRs));
    const chord = Math.sqrt(Math.max((1 + s.k) ** 2 - s.b * s.b, 0));
    T14 = Tref * chord / (1 + s.k);
    Hw = 0.85 * Tref;
    depth = 1 - flux(0, s.b, s.k);
    model = [];
    for (let i = 0; i <= 300; i++) { const tau = -Hw + (2 * Hw * i) / 300; model.push([tau, flux(xAt(tau), s.b, s.k)]); }
    clearObs();
    dirty = true;
    updateReadouts(true);
  }
  const xAt = (tau) => (tau * 2 * (1 + s.k)) / Tref;
  function clearObs() { raw = []; binSum = new Float64Array(NB); binCnt = new Uint32Array(NB); nTransits = 0; lastIdx = -1; }

  function observe(idx) {
    const tau = -Hw + (2 * Hw * (idx + 0.5)) / NOBS;
    const f = flux(xAt(tau), s.b, s.k) + gauss() * s.noise * 1e-6;
    raw.push([tau, f]);
    const bi = Math.min(NB - 1, Math.floor(((tau + Hw) / (2 * Hw)) * NB));
    binSum[bi] += f; binCnt[bi]++;
  }

  function advance(dt) {
    t += (dt * 2) / PASS_SECONDS;
    if (t > 1) { // termina un paso: se apila
      while (lastIdx < NOBS - 1) observe(++lastIdx);
      nTransits++; t = -1; raw = []; lastIdx = -1;
      updateReadouts(true);
    }
    const idx = Math.floor(((t + 1) / 2) * NOBS);
    while (lastIdx < idx && lastIdx < NOBS - 1) observe(++lastIdx);
  }

  /* ---------- Lecturas ---------- */
  function snrNow() {
    if (depth <= 0) return 0;
    const inFrac = T14 / (2 * Hw);
    const passes = nTransits + Math.max(0, (lastIdx + 1) / NOBS);
    const nIn = Math.max(NOBS * inFrac * Math.max(passes, 0.0001), 1e-6);
    return depth / (s.noise * 1e-6) * Math.sqrt(nIn);
  }
  function snrPerTransit() {
    const nIn = NOBS * (T14 / (2 * Hw));
    return depth > 0 ? (depth / (s.noise * 1e-6)) * Math.sqrt(nIn) : 0;
  }
  let lastAnnounce = '';
  function updateReadouts(announce) {
    const hide = !!challenge;
    const ppm = depth * 1e6;
    el.depth.textContent = depth > 0 ? `${fmt(ppm, 0)} ppm (${fmt(ppm / 1e4, ppm < 1000 ? 3 : 2)} %)` : '—';
    el.dur.textContent = T14 > 0 ? `${fmt(T14, 1)} h` : '—';
    el.count.textContent = fmt(nTransits, 0);
    const snr = snrNow();
    el.snr.textContent = depth > 0 ? fmt(snr, 1) : '—';
    let cls, icon, label;
    if (depth <= 0) { cls = 'none'; icon = '∅'; label = 'Sin tránsito: con esta inclinación el planeta no cruza el disco'; }
    else if (snr >= 7) { cls = 'good'; icon = '✓'; label = 'Detección clara'; }
    else if (snr >= 3) { cls = 'warn'; icon = '!'; label = 'Señal marginal'; }
    else { cls = 'bad'; icon = '×'; label = nTransits + lastIdx < 0 ? 'Observando…' : 'Aún no detectable'; }
    el.status.className = `lab-status lab-status--${cls}`;
    el.status.innerHTML = `<span class="lab-status__icon" aria-hidden="true">${icon}</span>${label}`;
    const per = snrPerTransit();
    el.need.textContent = depth > 0
      ? (per >= 7 ? 'Basta con un tránsito para una detección clara.' : `Harían falta unos ${fmt(Math.ceil((7 / Math.max(per, 1e-6)) ** 2), 0)} tránsitos para una detección clara.`)
      : 'Reduce el parámetro de impacto para que el planeta pase por delante.';
    const text = depth > 0
      ? `Profundidad ${hide ? 'oculta' : fmt(ppm, 0) + ' ppm'}, duración ${fmt(T14, 1)} horas. Tras ${nTransits} tránsitos la relación señal/ruido es ${fmt(snr, 1)}: ${label.toLowerCase()}.`
      : 'No hay tránsito con este parámetro de impacto.';
    if (hide) el.depth.textContent = '?';
    if (announce && text !== lastAnnounce) { el.summary.textContent = text; lastAnnounce = text; }
  }

  /* ---------- Dibujo: estrella ---------- */
  function fit(cv) {
    const r = cv.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; return true; }
    return false;
  }

  function buildStar(Rs) {
    const key = `${Rs}|${s.star.join(',')}`;
    if (key === starImgKey) return;
    starImgKey = key;
    const size = Math.ceil(Rs * 2) + 2;
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'), img = g.createImageData(size, size), d = img.data;
    const cx = size / 2, [sr, sg, sb] = s.star;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - cx) / Rs, dy = (y + 0.5 - cx) / Rs, r2 = dx * dx + dy * dy, o = (y * size + x) * 4;
      if (r2 > 1) { d[o + 3] = 0; continue; }
      const I = intensity(r2), q = 1 - Math.sqrt(1 - r2);
      // granulación: ruido de alta frecuencia muy suave
      const gr = 1 + 0.05 * (Math.sin(x * 1.7 + Math.sin(y * 0.9) * 3) * Math.sin(y * 1.3 + Math.cos(x * 0.7) * 3));
      d[o] = Math.min(255, sr * I * gr * 1.05);
      d[o + 1] = Math.min(255, sg * I * gr * (1 - 0.08 * q));
      d[o + 2] = Math.min(255, sb * I * gr * (1 - 0.18 * q));
      d[o + 3] = r2 > 0.995 ? 180 : 255;
    }
    g.putImageData(img, 0, 0);
    starImg = c;
  }

  function drawStar() {
    fit(starCv);
    const W = starCv.width, H = starCv.height, d = W / starCv.getBoundingClientRect().width || 1;
    const Rs = Math.round(Math.min(W, H) * 0.34), cx = W / 2, cy = H / 2;
    buildStar(Rs);
    sctx.clearRect(0, 0, W, H);
    // corona
    const [sr, sg, sb] = s.star;
    const cor = sctx.createRadialGradient(cx, cy, Rs * 0.9, cx, cy, Rs * 1.9);
    cor.addColorStop(0, `rgba(${sr},${sg},${sb},0.28)`); cor.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
    sctx.fillStyle = cor; sctx.beginPath(); sctx.arc(cx, cy, Rs * 1.9, 0, Math.PI * 2); sctx.fill();
    sctx.drawImage(starImg, cx - starImg.width / 2, cy - starImg.height / 2);
    // cuerda del tránsito
    const py = cy + s.b * Rs;
    sctx.save();
    sctx.setLineDash([4 * d, 5 * d]);
    sctx.strokeStyle = 'rgba(233,238,245,0.28)'; sctx.lineWidth = 1 * d;
    sctx.beginPath(); sctx.moveTo(cx - Rs * 1.6, py); sctx.lineTo(cx + Rs * 1.6, py); sctx.stroke();
    sctx.restore();
    // planeta
    const tau = t * Hw, px = cx + xAt(tau) * Rs, pr = Math.max(s.k * Rs, 0.9 * d);
    sctx.fillStyle = '#020306';
    sctx.beginPath(); sctx.arc(px, py, pr, 0, Math.PI * 2); sctx.fill();
    // retícula para encontrarlo cuando es diminuto
    const amb = css('--ambient') || '#5fd8f0';
    sctx.strokeStyle = amb; sctx.lineWidth = 1.2 * d; sctx.globalAlpha = 0.9;
    const rr = Math.max(pr + 6 * d, 11 * d);
    sctx.beginPath(); sctx.arc(px, py, rr, 0, Math.PI * 2); sctx.stroke();
    for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      sctx.beginPath(); sctx.moveTo(px + Math.cos(a) * rr, py + Math.sin(a) * rr); sctx.lineTo(px + Math.cos(a) * (rr + 5 * d), py + Math.sin(a) * (rr + 5 * d)); sctx.stroke();
    }
    sctx.globalAlpha = 1;
    sctx.font = `${11 * d}px "JetBrains Mono", monospace`;
    sctx.fillStyle = 'rgba(233,238,245,0.85)';
    sctx.textAlign = px > W * 0.7 ? 'right' : 'left';
    sctx.fillText(challenge ? 'planeta ?' : 'planeta · escala real', px + (px > W * 0.7 ? -rr - 6 * d : rr + 6 * d), py - rr - 4 * d);
  }

  /* ---------- Dibujo: curva de luz ---------- */
  function niceStep(span, n) {
    const raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
  }
  function drawCurve() {
    fit(curveCv);
    const W = curveCv.width, H = curveCv.height, d = W / (curveCv.getBoundingClientRect().width || 1);
    const pad = { l: 64 * d, r: 14 * d, t: 14 * d, b: 46 * d };
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
    cctx.clearRect(0, 0, W, H);
    const dp = depth * 1e6, nz = s.noise;
    const lo = -(Math.max(dp * 1.25, 20) + 2.2 * nz), hi = 2.2 * nz + Math.max(dp * 0.12, 8);
    const X = (tau) => pad.l + ((tau + Hw) / (2 * Hw)) * pw;
    const Y = (ppm) => pad.t + (1 - (ppm - lo) / (hi - lo)) * ph;
    const ink2 = css('--ink-2') || '#b3bdcc', ink3 = css('--ink-3') || '#8592a6', amb = css('--ambient') || '#5fd8f0';
    // retícula
    cctx.font = `${10.5 * d}px "JetBrains Mono", monospace`;
    cctx.fillStyle = ink3; cctx.strokeStyle = 'rgba(190,210,255,0.08)'; cctx.lineWidth = 1;
    const ys = niceStep(hi - lo, 5);
    cctx.textAlign = 'right'; cctx.textBaseline = 'middle';
    for (let v = Math.ceil(lo / ys) * ys; v <= hi; v += ys) {
      const y = Math.round(Y(v)) + 0.5;
      cctx.beginPath(); cctx.moveTo(pad.l, y); cctx.lineTo(W - pad.r, y); cctx.stroke();
      cctx.fillText(Math.abs(v) < 1e-9 ? '0' : fmt(v, 0), pad.l - 8 * d, y);
    }
    const xs = niceStep(2 * Hw, 6);
    cctx.textAlign = 'center'; cctx.textBaseline = 'top';
    for (let v = Math.ceil(-Hw / xs) * xs; v <= Hw; v += xs) {
      const x = Math.round(X(v)) + 0.5;
      cctx.beginPath(); cctx.moveTo(x, pad.t); cctx.lineTo(x, pad.t + ph); cctx.stroke();
      cctx.fillText((v > 0 ? '+' : '') + fmt(v, xs < 1 ? 1 : 0), x, pad.t + ph + 8 * d);
    }
    cctx.fillStyle = ink3; cctx.textAlign = 'left';
    cctx.fillText('ppm', 4 * d, pad.t - 2 * d);
    cctx.textAlign = 'right'; cctx.textBaseline = 'bottom';
    cctx.fillText('horas desde el centro del tránsito', W - pad.r, H - 4 * d);

    cctx.save();
    cctx.beginPath(); cctx.rect(pad.l, pad.t, pw, ph); cctx.clip();
    // observaciones del paso actual
    cctx.fillStyle = 'rgba(179,189,204,0.5)';
    const ps = 2.2 * d;
    for (const [tau, f] of raw) cctx.fillRect(X(tau) - ps / 2, Y((f - 1) * 1e6) - ps / 2, ps, ps);
    // modelo
    if (!challenge) {
      cctx.strokeStyle = amb; cctx.lineWidth = 2 * d; cctx.setLineDash([6 * d, 5 * d]);
      cctx.beginPath();
      model.forEach(([tau, f], i) => { const x = X(tau), y = Y((f - 1) * 1e6); i ? cctx.lineTo(x, y) : cctx.moveTo(x, y); });
      cctx.stroke(); cctx.setLineDash([]);
    }
    // media por intervalos (tránsitos apilados)
    cctx.strokeStyle = css('--ink') || '#e9eef5'; cctx.lineWidth = 2 * d; cctx.lineJoin = 'round';
    cctx.beginPath(); let started = false;
    for (let i = 0; i < NB; i++) {
      if (!binCnt[i]) { started = false; continue; }
      const tau = -Hw + (2 * Hw * (i + 0.5)) / NB, f = binSum[i] / binCnt[i];
      const x = X(tau), y = Y((f - 1) * 1e6);
      started ? cctx.lineTo(x, y) : cctx.moveTo(x, y); started = true;
    }
    cctx.stroke();
    // instante actual
    cctx.strokeStyle = 'rgba(233,238,245,0.35)'; cctx.lineWidth = 1 * d;
    const xn = Math.round(X(t * Hw)) + 0.5;
    cctx.beginPath(); cctx.moveTo(xn, pad.t); cctx.lineTo(xn, pad.t + ph); cctx.stroke();
    cctx.restore();

    // capa de lectura al pasar el puntero
    if (hoverX !== null) {
      const hx = Math.min(Math.max(hoverX * d, pad.l), pad.l + pw);
      const tau = -Hw + ((hx - pad.l) / pw) * 2 * Hw;
      const mf = flux(xAt(tau), s.b, s.k);
      const bi = Math.min(NB - 1, Math.floor(((tau + Hw) / (2 * Hw)) * NB));
      cctx.strokeStyle = 'rgba(233,238,245,0.5)'; cctx.lineWidth = 1 * d;
      cctx.beginPath(); cctx.moveTo(hx, pad.t); cctx.lineTo(hx, pad.t + ph); cctx.stroke();
      const lines = [`${tau >= 0 ? '+' : ''}${fmt(tau, 1)} h`];
      if (!challenge) lines.push(`modelo ${fmt((mf - 1) * 1e6, 0)} ppm`);
      if (binCnt[bi]) lines.push(`media ${fmt((binSum[bi] / binCnt[bi] - 1) * 1e6, 0)} ppm · n=${binCnt[bi]}`);
      cctx.font = `${11 * d}px "JetBrains Mono", monospace`;
      const bw = Math.max(...lines.map((l) => cctx.measureText(l).width)) + 20 * d, bh = lines.length * 16 * d + 12 * d;
      const bx = hx + 12 * d + bw > W - pad.r ? hx - 12 * d - bw : hx + 12 * d, by = pad.t + 8 * d;
      cctx.fillStyle = 'rgba(12,18,32,0.94)'; cctx.strokeStyle = 'rgba(190,210,255,0.24)';
      cctx.beginPath(); cctx.roundRect ? cctx.roundRect(bx, by, bw, bh, 6 * d) : cctx.rect(bx, by, bw, bh); cctx.fill(); cctx.stroke();
      cctx.fillStyle = ink2; cctx.textAlign = 'left'; cctx.textBaseline = 'top';
      lines.forEach((l, i) => cctx.fillText(l, bx + 10 * d, by + 6 * d + i * 16 * d));
    }
  }

  /* ---------- Bucle ---------- */
  function frame(now) {
    raf = 0;
    if (!active) return;
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (playing) { advance(dt); el.time.value = String(Math.round(t * 100)); updateReadouts(false); dirty = true; }
    if (dirty) { drawStar(); drawCurve(); dirty = false; }
    if (playing || dirty) raf = requestAnimationFrame(frame);
  }
  const kick = () => { dirty = true; if (active && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };

  new IntersectionObserver((en) => {
    active = en.some((e) => e.isIntersecting);
    if (active) kick();
  }, { rootMargin: '100px' }).observe(section);
  new ResizeObserver(kick).observe(curveCv);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

  /* ---------- Controles ---------- */
  const setPlay = (v) => {
    playing = v;
    el.play.setAttribute('aria-pressed', String(v));
    el.play.querySelector('.lab-play__label').textContent = v ? 'Pausar' : 'Observar';
    kick();
  };
  function syncInputs() {
    el.k.value = String(s.k); el.b.value = String(s.b); el.noise.value = String(s.noise);
    el.kOut.textContent = challenge ? '?' : fmt(s.k, 3);
    el.bOut.textContent = challenge ? '?' : fmt(s.b, 2);
    el.noiseOut.textContent = `${fmt(s.noise, 0)} ppm`;
    el.presets.forEach((b) => b.setAttribute('aria-pressed', String(!challenge && b.dataset.preset === s.preset)));
  }
  function loadPreset(id) {
    const p = presetFor(byId(id));
    Object.assign(s, { k: p.k, aRs: p.aRs, P: p.P, star: p.star, preset: p.id });
    starImgKey = '';
    syncInputs(); recompute();
  }
  el.presets.forEach((b) => b.addEventListener('click', () => loadPreset(b.dataset.preset)));
  el.k.addEventListener('input', () => { s.k = +el.k.value; s.preset = 'custom'; syncInputs(); recompute(); });
  el.b.addEventListener('input', () => { s.b = +el.b.value; syncInputs(); recompute(); });
  el.noise.addEventListener('input', () => { s.noise = +el.noise.value; syncInputs(); recompute(); });
  el.time.addEventListener('input', () => { setPlay(false); t = +el.time.value / 100; dirty = true; kick(); });
  el.play.addEventListener('click', () => setPlay(!playing));
  el.reset.addEventListener('click', () => { clearObs(); t = -1; updateReadouts(true); kick(); });
  curveCv.addEventListener('pointermove', (e) => { const r = curveCv.getBoundingClientRect(); hoverX = e.clientX - r.left; kick(); });
  curveCv.addEventListener('pointerleave', () => { hoverX = null; kick(); });

  /* ---------- Modo reto ---------- */
  function newChallenge() {
    const p = PLANETS[(Math.random() * PLANETS.length) | 0];
    const pr = presetFor(p);
    const dPpm = (1 - flux(0, 0, pr.k)) * 1e6;
    challenge = { answer: p.id };
    Object.assign(s, { k: pr.k, aRs: pr.aRs, P: pr.P, star: [236, 240, 248], preset: 'custom', b: Math.round(Math.random() * 55) / 100 });
    s.noise = Math.max(10, Math.round(dPpm / (0.9 + Math.random() * 1.1) / 10) * 10);
    starImgKey = '';
    section.classList.add('is-challenge');
    el.params.setAttribute('aria-disabled', 'true');
    [el.k, el.b].forEach((i) => (i.disabled = true));
    el.presets.forEach((b) => (b.disabled = true));
    el.quiz.hidden = false; el.feedback.textContent = ''; el.next.hidden = true;
    el.answers.forEach((a) => { a.disabled = false; a.classList.remove('is-right', 'is-wrong'); });
    syncInputs(); recompute(); setPlay(true);
  }
  function exitChallenge() {
    challenge = null;
    section.classList.remove('is-challenge');
    el.params.removeAttribute('aria-disabled');
    [el.k, el.b].forEach((i) => (i.disabled = false));
    el.presets.forEach((b) => (b.disabled = false));
    el.quiz.hidden = true;
    loadPreset(base.id);
    el.challengeBtn.focus();
  }
  el.challengeBtn.addEventListener('click', newChallenge);
  el.next.addEventListener('click', newChallenge);
  el.exit.addEventListener('click', exitChallenge);
  el.answers.forEach((a) => a.addEventListener('click', () => {
    if (!challenge) return;
    const ok = a.dataset.answer === challenge.answer, real = byId(challenge.answer), pr = presetFor(real);
    a.classList.add(ok ? 'is-right' : 'is-wrong');
    el.answers.forEach((x) => { x.disabled = true; if (x.dataset.answer === challenge.answer) x.classList.add('is-right'); });
    const dppm = depth * 1e6;
    el.feedback.textContent = `${ok ? '¡Correcto!' : 'No esta vez.'} Era ${real.name}. Una caída de ${fmt(dppm, 0)} ppm implica Rp/R★ ≈ √profundidad = ${fmt(Math.sqrt(depth), 3)}; con su estrella de ${fmt(real.starRadius, 2)} R☉, eso son unos ${fmt(pr.k * real.starRadius / R_EARTH_IN_SUN, 1)} radios terrestres.`;
    el.next.hidden = false;
    // mostrar el modelo y los valores tras responder
    challenge = null; // se revelan modelo y valores
    syncInputs(); updateReadouts(true); dirty = true; kick();
    el.next.focus();
  }));

  syncInputs();
  recompute();
  setPlay(playing);
  return {
    setBase(id) { base = presetFor(byId(id)); },
  };
}
