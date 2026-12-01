/*
 * ATLAS · Orquestación
 * - Elige renderizador (3D WebGL o 2D Canvas) según capacidades y preferencia.
 * - Traduce el scroll en un estado de cámara interpolado entre fotogramas clave.
 * - Gestiona explorador, pestañas, gestos, movimiento reducido y avisos.
 */
import { PLANETS, byId, systemDistance } from './data.js';
import { initTransitLab } from './transit.js';
import { fmt } from './format.js';
import { initCompare } from './compare.js';
import { createScene2D } from './fallback2d.js';

const root = document.documentElement;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* almacenamiento no disponible */ } },
};

/* ───────────────── Movimiento reducido ───────────────── */
const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
let reducedMotion = root.classList.contains('reduce-motion');
const motionBtn = $('#motion-toggle');
function setReduced(v, persist) {
  reducedMotion = v;
  root.classList.toggle('reduce-motion', v);
  motionBtn.setAttribute('aria-pressed', String(v));
  if (persist) store.set('atlas:motion', v ? 'reduced' : 'full');
}
setReduced(reducedMotion, false);
motionBtn.addEventListener('click', () => setReduced(!reducedMotion, true));
mqReduce.addEventListener?.('change', (e) => { if (store.get('atlas:motion') === null) setReduced(e.matches, false); });

/* ───────────────── Aviso ───────────────── */
const toastEl = $('#toast');
let toastTimer;
function toast(msg) {
  toastEl.textContent = msg; toastEl.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (toastEl.hidden = true), 5200);
}

/* ───────────────── Datos del planeta en la interfaz ───────────────── */
const BIND = {
  name: (p) => p.name,
  designation: (p) => p.designation,
  kind: (p) => p.kind,
  blurb: (p) => p.blurb,
  star: (p) => p.star,
  distanceShort: (p) => `${fmt(p.distanceLy, 1)} al`,
  tempC: (p) => fmt(p.tempK - 273.15, 0),
  pressureBar: (p) => `${fmt(p.pressureBar, p.pressureBar >= 10 ? 0 : 1)} bar`,
  oceanPct: (p) => (p.shader.type === 2 ? 'No aplica' : `${fmt(p.surface.oceanPct, 0)} %`),
  reliefKm: (p) => (p.shader.type === 2 ? 'No aplica' : `${fmt(p.surface.reliefKm, 1)} km`),
  albedo: (p) => fmt(p.albedo, 2),
  mainFeature: (p) => p.surface.mainFeature,
  periodDays: (p) => `${fmt(p.periodDays, 0)} días`,
  axisAu: (p) => `${fmt(p.axisAu, 2)} UA`,
  eccentricity: (p) => fmt(p.eccentricity, 2),
};
const COUNT_DIGITS = { distanceLy: 1, tempK: 0, gravityG: 2, waterPct: 0 };
const countState = new Map();

function tweenNumber(el, key, to) {
  const digits = COUNT_DIGITS[key];
  const from = countState.has(el) ? countState.get(el) : to;
  countState.set(el, to);
  if (reducedMotion || from === to) { el.textContent = fmt(to, digits); return; }
  const t0 = performance.now(), dur = 650;
  const step = (now) => {
    const t = Math.min((now - t0) / dur, 1), e = 1 - Math.pow(1 - t, 3);
    el.textContent = fmt(from + (to - from) * e, digits);
    if (t < 1 && countState.get(el) === to) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderAtmoBars(p) {
  const ul = $('#atmo-bars');
  const max = Math.max(...p.atmosphere.map((g) => g.pct));
  ul.innerHTML = p.atmosphere.map((g) => `
    <li><span class="bars__label">${g.gas}</span><span class="bars__track"><span class="bars__fill" style="--v:0" data-v="${(g.pct / 100).toFixed(3)}"></span></span><span class="bars__value">${fmt(g.pct, 0)} %</span></li>`).join('');
  // Dos fotogramas para que la transición arranque desde 0.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    $$('.bars__fill', ul).forEach((f) => f.style.setProperty('--v', f.dataset.v));
  }));
  void max;
}

let active = PLANETS[0];
function applyPlanetUI(p, { announce = false } = {}) {
  active = p;
  root.style.setProperty('--ambient', p.ambient);
  root.style.setProperty('--ambient-rgb', p.ambientRgb.join(', '));
  $$('[data-bind]').forEach((el) => { const f = BIND[el.dataset.bind]; if (f) el.textContent = f(p); });
  $$('[data-count]').forEach((el) => tweenNumber(el, el.dataset.count, p[el.dataset.count]));
  const meter = $('#water-meter');
  meter.setAttribute('aria-valuenow', String(p.waterPct));
  meter.setAttribute('aria-valuetext', `${p.waterPct} %`);
  $('.meter__fill', meter).style.setProperty('--v', (p.waterPct / 100).toFixed(3));
  renderAtmoBars(p);

  $$('#planet-tabs .tab').forEach((t) => {
    const on = t.dataset.planet === p.id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  });
  const idx = PLANETS.indexOf(p);
  $('#planet-index').textContent = String(idx + 1);
  $('#planet-card').setAttribute('aria-labelledby', `tab-${p.id}`);
  $$('.dest').forEach((b) => b.setAttribute('aria-current', String(b.dataset.dest === p.id)));
  $$('.map-label').forEach((l) => l.classList.toggle('is-current', l.dataset.id === p.id));
  if (announce) {
    $('#planet-live').textContent = `${p.name}, ${p.kind}. Distancia ${fmt(p.distanceLy, 1)} años luz, temperatura ${p.tempK} kelvin, gravedad ${fmt(p.gravityG, 2)} g, probabilidad estimada de agua ${p.waterPct} por ciento. Datos ficticios.`;
  }
}

function selectPlanet(id, { focusTab = false } = {}) {
  const p = byId(id);
  if (p === active) return;
  const card = $('#planet-card');
  card.classList.add('is-swapping');
  setTimeout(() => {
    applyPlanetUI(p, { announce: true });
    card.classList.remove('is-swapping');
  }, reducedMotion ? 0 : 220);
  const distance = systemDistance(active, p);
  if (renderer) renderer.travel(p, { distance, reducedMotion, mapVisible: (cur.map || 0) > 0.5 });
  if (!reducedMotion) $('#planet-live').textContent = `Viajando de ${active.name} a ${p.name}: ${fmt(distance, 1)} años luz.`;
  store.set('atlas:planet', p.id);
  if (focusTab) $(`#tab-${p.id}`).focus();
}
const stepPlanet = (dir, focusTab) => {
  const i = (PLANETS.indexOf(active) + dir + PLANETS.length) % PLANETS.length;
  selectPlanet(PLANETS[i].id, { focusTab });
};

/* ───────────────── Pestañas (patrón ARIA con activación automática) ───────────────── */
const tablist = $('#planet-tabs');
tablist.addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (t) selectPlanet(t.dataset.planet); });
tablist.addEventListener('keydown', (e) => {
  const tabs = $$('.tab', tablist);
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  let n = null;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % tabs.length;
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') n = 0;
  else if (e.key === 'End') n = tabs.length - 1;
  if (n === null) return;
  e.preventDefault();
  selectPlanet(tabs[n].dataset.planet, { focusTab: true });
  tabs[n].focus();
});
$('#prev-planet').addEventListener('click', () => stepPlanet(-1));
$('#next-planet').addEventListener('click', () => stepPlanet(1));

/* ───────────────── Gestos: arrastrar para girar, deslizar la ficha ───────────────── */
let spinVel = 0;
(function dragToRotate() {
  const stage = $('#explorer-stage');
  const hint = $('#drag-hint');
  let dragging = false, lastX = 0, lastT = 0, startX = 0, startY = 0, decided = false;
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    dragging = true; decided = e.pointerType === 'mouse';
    startX = lastX = e.clientX; startY = e.clientY; lastT = performance.now(); spinVel = 0;
    if (decided) { stage.setPointerCapture(e.pointerId); stage.classList.add('is-dragging'); }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    if (!decided) {
      const dx = Math.abs(e.clientX - startX), dy = Math.abs(e.clientY - startY);
      if (dx < 6 && dy < 6) return;
      if (dy > dx) { dragging = false; return; } // gesto vertical: dejamos que haga scroll
      decided = true; stage.setPointerCapture(e.pointerId); stage.classList.add('is-dragging');
    }
    const now = performance.now(), dx = e.clientX - lastX;
    const rad = dx * 0.009;
    renderer && renderer.addSpin(rad);
    spinVel = rad / Math.max((now - lastT) / 1000, 0.008);
    lastX = e.clientX; lastT = now;
    hint.classList.add('is-hidden');
  });
  const end = () => { dragging = false; stage.classList.remove('is-dragging'); if (performance.now() - lastT > 80) spinVel = 0; };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
})();

(function swipeCard() {
  const card = $('#planet-card');
  let x0 = null, y0 = 0, id = null;
  card.style.touchAction = 'pan-y';
  card.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; x0 = e.clientX; y0 = e.clientY; id = e.pointerId; });
  card.addEventListener('pointerup', (e) => {
    if (x0 === null || e.pointerId !== id) return;
    const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) stepPlanet(dx < 0 ? 1 : -1);
  });
  card.addEventListener('pointercancel', () => (x0 = null));
})();


/* ───────────────── Mapa estelar: destinos, etiquetas y arrastre ───────────────── */
$$('.dest').forEach((b) => b.addEventListener('click', () => selectPlanet(b.dataset.dest)));
const mapLabels = $('#map-labels');
const labelEls = new Map();
[{ id: 'sol', name: 'Tierra', sub: 'Sol · origen' }, ...PLANETS.map((p) => ({ id: p.id, name: p.name, sub: `${fmt(p.distanceLy, 1)} al` }))].forEach((m) => {
  const el = document.createElement(m.id === 'sol' ? 'div' : 'button');
  el.className = 'map-label' + (m.id === 'sol' ? ' map-label--sol' : '');
  el.dataset.id = m.id;
  if (m.id !== 'sol') { el.type = 'button'; el.tabIndex = -1; el.addEventListener('click', () => selectPlanet(m.id)); }
  el.innerHTML = `<span>${m.name}</span><small>${m.sub}</small>`;
  mapLabels.appendChild(el); labelEls.set(m.id, el);
});
function updateMapLabels() {
  const on = (cur.map || 0) > 0.6 && renderer && renderer.projectMap;
  mapLabels.classList.toggle('is-visible', !!on);
  if (!on) return;
  for (const p of renderer.projectMap(innerWidth, innerHeight)) {
    const el = labelEls.get(p.id);
    if (!el) continue;
    el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, ${p.id === 'sol' ? '0' : '-100%'})`;
    el.style.visibility = p.visible ? 'visible' : 'hidden';
  }
}
function makeDrag(el, onDelta, hintEl) {
  let dragging = false, decided = false, lastX = 0, startX = 0, startY = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    dragging = true; decided = e.pointerType === 'mouse'; startX = lastX = e.clientX; startY = e.clientY;
    if (decided) { el.setPointerCapture(e.pointerId); el.classList.add('is-dragging'); }
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    if (!decided) {
      const dx = Math.abs(e.clientX - startX), dy = Math.abs(e.clientY - startY);
      if (dx < 6 && dy < 6) return;
      if (dy > dx) { dragging = false; return; }
      decided = true; el.setPointerCapture(e.pointerId); el.classList.add('is-dragging');
    }
    onDelta((e.clientX - lastX) * 0.006); lastX = e.clientX;
    hintEl && hintEl.classList.add('is-hidden');
  });
  const end = () => { dragging = false; el.classList.remove('is-dragging'); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
makeDrag($('#map-stage'), (r) => renderer && renderer.addMapSpin && renderer.addMapSpin(r), $('#map-hint'));

/* ───────────────── HUD de viaje ───────────────── */
const hud = $('#warp-hud'), veil = $('#warp-veil');
let hudShown = false;
function updateTravelHud() {
  const tr = renderer && renderer.getTravel && renderer.getTravel();
  const show = !!tr && tr.mode !== 'fade';
  if (show !== hudShown) { hud.classList.toggle('is-on', show); hudShown = show; }
  if (!tr) { veil.style.setProperty('--warp', '0'); return; }
  const w = tr.w;
  const env = Math.min(w / 0.28, 1) * Math.min((1 - w) / 0.28, 1);
  veil.style.setProperty('--warp', tr.mode === 'hyper' ? Math.max(env, 0).toFixed(3) : '0');
  $('#warp-mode').textContent = tr.mode === 'hyper' ? 'Salto hiperespacial' : 'Trazando ruta';
  $('#warp-from').textContent = tr.from.name;
  $('#warp-to').textContent = tr.to.name;
  const e = w * w * (3 - 2 * w);
  $('#warp-dist').textContent = fmt(tr.distance * e, 1);
  $('#warp-bar').style.setProperty('--p', w.toFixed(3));
}

/* ───────────────── Navegación ───────────────── */
const nav = $('.nav');
const menuBtn = $('#menu-toggle');
const links = $('#nav-links');
const setMenu = (open) => {
  menuBtn.setAttribute('aria-expanded', String(open));
  links.classList.toggle('is-open', open);
  $('.visually-hidden', menuBtn).textContent = open ? 'Cerrar menú' : 'Abrir menú';
};
menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
links.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && links.classList.contains('is-open')) { setMenu(false); menuBtn.focus(); } });

const navIO = new IntersectionObserver((entries) => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    $$('[data-nav]').forEach((a) => a.setAttribute('aria-current', String(a.dataset.nav === en.target.id)));
  }
}, { rootMargin: '-45% 0px -50% 0px' });
['inicio', 'capas', 'explorador', 'mapa', 'comparar', 'transitos', 'proceso'].forEach((id) => navIO.observe(document.getElementById(id)));

const stepIO = new IntersectionObserver((entries) => {
  for (const en of entries) en.target.classList.toggle('is-active', en.isIntersecting);
}, { rootMargin: '-35% 0px -35% 0px' });
$$('.step').forEach((s) => stepIO.observe(s));

/* ───────────────── Fotogramas clave de la escena ─────────────────
 * size  = diámetro del planeta relativo al lado menor de la ventana
 * x, y  = desplazamiento en pantalla (NDC, -1…1)
 * El resto son intensidades 0…1 de cada capa. */
const KEYS = {
  // map: 1 muestra el mapa estelar en lugar del planeta
  hero:            { d: { size: 0.84, x: 0.4, y: -0.02 }, m: { size: 0.86, x: 0, y: 0.34 }, atmo: 0.5, clouds: 1, contour: 0, orbit: 0, ring: 1, dim: 1, tilt: 0.1, veil: 1, map: 0 },
  'atmosphere-in': { d: { size: 0.92, x: 0.42, y: 0 }, m: { size: 1.0, x: 0, y: 0.32 }, atmo: 0.8, clouds: 1, contour: 0, orbit: 0, ring: 0.9, dim: 1, tilt: 0.08, veil: 1 },
  atmosphere:      { d: { size: 1.02, x: 0.46, y: 0 }, m: { size: 1.15, x: 0, y: 0.36 }, atmo: 1.6, clouds: 1, contour: 0, orbit: 0, ring: 0.6, dim: 1, tilt: 0.05, veil: 1, map: 0 },
  surface:         { d: { size: 1.4, x: 0.52, y: -0.02 }, m: { size: 1.3, x: 0, y: 0.4 }, atmo: 0.05, clouds: 0, contour: 1, orbit: 0, ring: 0.15, dim: 1, tilt: 0.35, veil: 1 },
  orbit:           { d: { size: 0.13, x: 0.3, y: 0 }, m: { size: 0.085, x: 0.42, y: 0.5 }, atmo: 0.6, clouds: 0.8, contour: 0, orbit: 1, ring: 1, dim: 1, tilt: 0.62, veil: 1, map: 0 },
  explorer:        { d: { size: 0.62 }, m: { size: 0.74 }, track: '#explorer-stage', atmo: 0.7, clouds: 1, contour: 0, orbit: 0, ring: 1, dim: 1, tilt: 0.12, veil: 0 },
  map:             { d: { mapFit: true }, m: { mapFit: true }, track: '#map-stage', atmo: 0.5, clouds: 1, contour: 0, orbit: 0, ring: 1, dim: 1, tilt: 0.78, veil: 0, map: 1 },
  compare:         { d: { size: 0.9, x: 0.75, y: 0.15 }, m: { size: 0.8, x: 0.5, y: 0.6 }, atmo: 0.6, clouds: 1, contour: 0, orbit: 0, ring: 1, dim: 0.2, tilt: 0.2, veil: 1, map: 0 },
  lab:             { d: { size: 1.2, x: -0.9, y: 0.9 }, m: { size: 1.2, x: -0.6, y: 1.0 }, atmo: 0.7, clouds: 1, contour: 0, orbit: 0, ring: 1, dim: 0.12, tilt: 0.25, veil: 1 },
  process:         { d: { size: 1.7, x: 0.9, y: -1.2 }, m: { size: 1.5, x: 0.4, y: -1.2 }, atmo: 0.7, clouds: 1, contour: 0, orbit: 0, ring: 1, dim: 0.14, tilt: 0.3, veil: 1, map: 0 },
};
const FIELDS = ['zoom', 'x', 'y', 'atmo', 'clouds', 'contour', 'orbit', 'ring', 'dim', 'tilt', 'veil', 'map'];

let anchors = [];
function measureAnchors() {
  const vh = innerHeight;
  anchors = $$('[data-scene]').map((el) => {
    const r = el.getBoundingClientRect();
    const top = r.top + scrollY;
    const name = el.dataset.scene;
    // La portada se ancla en scroll 0; el resto en su centro.
    const at = name === 'hero' ? vh / 2 : top + Math.min(r.height, vh * 1.2) / 2;
    return { name, at, el };
  }).sort((a, b) => a.at - b.at);
}

function resolveKey(name, W, H) {
  const k = KEYS[name];
  const mobile = W < 820;
  const geo = mobile ? k.m : k.d;
  const minSide = Math.min(W, H);
  const diameter = geo.size * minSide;
  let zoom = Math.max(1.3, (3.172 * H) / diameter);
  let x = geo.x ?? 0, y = geo.y ?? 0;
  if (k.track) {
    const r = $(k.track).getBoundingClientRect();
    if (geo.mapFit) {
      const R = 5.8, t = Math.tan((17.5 * Math.PI) / 180);
      const rw = Math.min(r.width, W), rh = Math.min(Math.max(r.height, H * 0.45), H);
      zoom = Math.max((R * H) / (t * rw * 0.94), (R * 0.8 * H) / (t * rh * 0.94));
    }
    x = ((r.left + r.width / 2) / W) * 2 - 1;
    y = 1 - ((r.top + r.height / 2) / H) * 2;
    if (mobile) y += 0.04;
  }
  return { ...k, map: k.map || 0, zoom, x, y };
}

const sstep = (t) => t * t * (3 - 2 * t);
function targetState() {
  const W = innerWidth, H = innerHeight;
  const pos = scrollY + H / 2;
  let i = 0;
  while (i < anchors.length - 1 && anchors[i + 1].at <= pos) i++;
  const a = anchors[i], b = anchors[Math.min(i + 1, anchors.length - 1)];
  const A = resolveKey(a.name, W, H);
  if (a === b || pos <= a.at) return A;
  const B = resolveKey(b.name, W, H);
  let t = (pos - a.at) / (b.at - a.at);
  t = sstep(Math.min(Math.max((t - 0.12) / 0.76, 0), 1)); // mesetas: cada capa se sostiene
  const out = {};
  for (const f of FIELDS) out[f] = A[f] + (B[f] - A[f]) * t;
  // El zoom se interpola en escala logarítmica para que el viaje se sienta uniforme.
  out.zoom = Math.exp(Math.log(A.zoom) + (Math.log(B.zoom) - Math.log(A.zoom)) * t);
  return out;
}

/* ───────────────── Renderizador ───────────────── */
let canvas = $('#scene');
let renderer = null;
let mode = null; // '3d' | '2d'
const renderBtn = $('#render-toggle');
const renderLabel = $('#render-label');

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return false;
    const ok = !!gl.getParameter(gl.VERSION);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch { return false; }
}
function lowResources() {
  const mem = navigator.deviceMemory, cores = navigator.hardwareConcurrency;
  const saveData = navigator.connection && navigator.connection.saveData;
  return !!(saveData || (mem && mem <= 2) || (cores && cores <= 2));
}
const HAS_WEBGL = webglAvailable();
const isCoarse = matchMedia('(pointer: coarse)').matches;

function freshCanvas() {
  const c = document.createElement('canvas');
  c.id = 'scene';
  canvas.replaceWith(c);
  canvas = c;
  return c;
}

let dprCap = 1;
function baseDpr(kind) {
  const d = devicePixelRatio || 1;
  if (kind === '2d') return Math.min(d, 2);
  return Math.min(d, isCoarse ? 1.5 : 2);
}

async function useRenderer(kind, { reason } = {}) {
  if (renderer) { renderer.destroy(); renderer = null; }
  const c = mode ? freshCanvas() : canvas;
  root.classList.remove('scene-ready');
  if (kind === '3d') {
    try {
      const { createScene3D } = await import('./scene3d.js');
      renderer = createScene3D(c, {
        quality: isCoarse || lowResources() ? 'low' : 'high',
        onContextLost: () => { useRenderer('2d', { reason: 'Se perdió el contexto WebGL: seguimos en la vista 2D.' }); },
      });
    } catch (err) {
      console.warn('[ATLAS] WebGL no disponible, se usa la vista 2D.', err);
      return useRenderer('2d', { reason: 'Este navegador no pudo iniciar WebGL: mostramos la vista 2D.' });
    }
  } else {
    renderer = createScene2D(c, { quality: isCoarse ? 'low' : 'high' });
  }
  mode = kind;
  dprCap = baseDpr(kind);
  perf.reset();
  renderer.setPlanet(active, { immediate: true });
  resize();
  renderBtn.setAttribute('aria-pressed', String(kind === '2d'));
  renderLabel.textContent = 'Vista 2D';
  renderBtn.title = kind === '2d' ? 'Volver a la vista 3D (WebGL)' : 'Cambiar a la versión 2D ligera';
  if (!HAS_WEBGL) { renderBtn.disabled = true; renderBtn.title = 'WebGL no está disponible en este dispositivo'; }
  requestAnimationFrame(() => root.classList.add('scene-ready'));
  if (reason) toast(reason);
}

renderBtn.addEventListener('click', () => {
  const next = mode === '2d' ? '3d' : '2d';
  store.set('atlas:render', next);
  useRenderer(next);
});

function resize() {
  if (!renderer) return;
  renderer.resize(innerWidth, innerHeight, dprCap);
  measureAnchors();
}
let resizeRaf = 0;
addEventListener('resize', () => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(resize); });

/* Calidad adaptativa: baja la resolución y, si no basta, pasa a 2D. */
const perf = {
  frames: 0, total: 0, bad: 0, downgraded: false,
  reset() { this.frames = 0; this.total = 0; },
  sample(dt) {
    if (mode !== '3d' || dt > 0.2) return; // ignorar pausas y pestañas ralentizadas
    this.frames++; this.total += dt;
    if (this.frames < 90) return;
    const avg = this.total / this.frames; this.reset();
    if (avg > 1 / 40 && dprCap > 1) { dprCap = Math.max(1, dprCap - 0.5); resize(); }
    else if (avg > 1 / 40 && dprCap > 0.75) { dprCap = 0.75; resize(); }
    else if (avg > 1 / 22 && ++this.bad >= 2 && !this.downgraded) {
      this.downgraded = true;
      useRenderer('2d', { reason: 'Rendimiento bajo detectado: hemos cambiado a la vista 2D. Puedes volver a 3D desde la barra superior.' });
    }
    if (avg <= 1 / 22) this.bad = 0;
  },
};

/* ───────────────── Bucle ───────────────── */
const cur = {};
let pointer = { x: 0, y: 0 }, pSmooth = { x: 0, y: 0 };
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = -((e.clientY / innerHeight) * 2 - 1);
}, { passive: true });

let last = performance.now(), time = 0, running = true, acc2d = 0;
const stageGlow = $('.stage__glow');
const stageEl = $('.stage');

function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  const rawDt = (now - last) / 1000; last = now;
  let dt = Math.min(rawDt, 0.1);
  if (!renderer) return;

  // Vista 2D a ~30 fps: suficiente y más ligera.
  if (mode === '2d') { acc2d += dt; if (acc2d < 1 / 31) return; dt = acc2d; acc2d = 0; }
  perf.sample(mode === '2d' ? dt : rawDt);
  time += dt;

  const tgt = targetState();
  const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 4.2);
  for (const f of FIELDS) {
    if (cur[f] === undefined) cur[f] = tgt[f];
    cur[f] += (tgt[f] - cur[f]) * k;
  }
  if (cur.zoomLog === undefined) cur.zoomLog = Math.log(tgt.zoom * (reducedMotion ? 1 : 1.35)); // entrada: acercamiento breve
  cur.zoomLog += (Math.log(tgt.zoom) - cur.zoomLog) * k;

  const pk = reducedMotion ? 1 : 1 - Math.exp(-dt * 3);
  const px = reducedMotion ? 0 : pointer.x, py = reducedMotion ? 0 : pointer.y;
  pSmooth.x += (px - pSmooth.x) * pk; pSmooth.y += (py - pSmooth.y) * pk;

  if (spinVel !== 0) {
    renderer.addSpin(spinVel * dt);
    spinVel *= Math.exp(-dt * 3.5);
    if (Math.abs(spinVel) < 0.01) spinVel = 0;
  }

  renderer.render({
    zoom: Math.exp(cur.zoomLog), x: cur.x, y: cur.y, atmo: cur.atmo, clouds: cur.clouds, contour: cur.contour,
    orbit: cur.orbit, ring: cur.ring, dim: cur.dim, tilt: cur.tilt, map: cur.map, px: pSmooth.x, py: pSmooth.y,
  }, dt, time, { reducedMotion });

  stageGlow.style.setProperty('--glow-x', `${((cur.x + 1) / 2) * 100}%`);
  stageGlow.style.setProperty('--glow-y', `${((1 - cur.y) / 2) * 100}%`);
  stageEl.style.setProperty('--veil', cur.veil.toFixed(3));
  updateTravelHud();
  updateMapLabels();
}

document.addEventListener('visibilitychange', () => {
  running = !document.hidden;
  if (running) { last = performance.now(); perf.reset(); requestAnimationFrame(frame); }
});

addEventListener('scroll', () => nav.classList.toggle('is-scrolled', scrollY > 24), { passive: true });

/* ───────────────── Arranque ───────────────── */
(async function boot() {
  const saved = store.get('atlas:planet');
  if (saved && PLANETS.some((p) => p.id === saved)) active = byId(saved);
  applyPlanetUI(active);
  initCompare();
  initTransitLab({ initialId: active.id });
  // Primero la entrada de texto: el visitante puede leer y desplazarse ya.
  requestAnimationFrame(() => root.classList.add('is-ready'));

  const pref = store.get('atlas:render');
  let kind = '3d', reason;
  if (!HAS_WEBGL) { kind = '2d'; reason = 'WebGL no está disponible: mostramos la vista 2D con el mismo contenido.'; }
  else if (pref === '2d') kind = '2d';
  else if (pref !== '3d' && lowResources()) { kind = '2d'; reason = 'Dispositivo con recursos limitados: usamos la vista 2D ligera. Puedes activar 3D arriba.'; }
  await useRenderer(kind, { reason });
  measureAnchors();
  // Las fuentes cambian alturas: volver a medir cuando terminen.
  document.fonts?.ready.then(measureAnchors);
  addEventListener('load', measureAnchors);
  requestAnimationFrame(frame);
})();
