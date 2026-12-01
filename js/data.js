/*
 * ATLAS — catálogo de exoplanetas FICTICIOS.
 * Todos los nombres, cifras y descripciones son inventados para este proyecto
 * conceptual de portfolio. No proceden de ningún catálogo científico real.
 */

export const PLANETS = [
  {
    id: 'veyra',
    name: 'Veyra-7c',
    designation: 'ATL-0412',
    kind: 'Mundo oceánico templado',
    star: 'Enana naranja · K2V',
    starRadius: 0.75,           // radios solares
    mapDir: [0.62, 0.14, 0.77], // dirección ficticia en el cielo (desde la Tierra)
    blurb:
      'Océanos someros y archipiélagos volcánicos bajo una atmósfera rica en nitrógeno. El candidato más prometedor del catálogo.',
    ambient: '#5fd8f0',
    ambientRgb: [95, 216, 240],
    // Ficha principal
    distanceLy: 41.2,
    tempK: 288,
    gravityG: 1.12,
    waterPct: 78,
    // Datos secundarios
    radiusRe: 1.08,
    massMe: 1.31,
    periodDays: 214,
    axisAu: 0.71,
    eccentricity: 0.04,
    albedo: 0.31,
    atmosphere: [
      { gas: 'N₂', pct: 71 },
      { gas: 'O₂', pct: 17 },
      { gas: 'H₂O', pct: 7 },
      { gas: 'CO₂', pct: 4 },
      { gas: 'Ar', pct: 1 },
    ],
    pressureBar: 1.4,
    surface: { oceanPct: 68, reliefKm: 9.2, mainFeature: 'Cadenas volcánicas submarinas' },
    shader: {
      type: 0,
      seed: 3.1,
      noiseScale: 1.7,
      sea: 0.52,
      deep: '#020b1f',
      shallow: '#0a3f5c',
      sand: '#b9a27a',
      low: '#2c4421',
      mid: '#7d6a45',
      high: '#5e564c',
      ice: '#eef3f7',
      atmo: '#4f93ff',
      twilight: '#ff7a3d',
      sunColor: '#ffe6cc',
      bump: 0.035,
      atmoThickness: 1.0,
      clouds: 0.85,
      ring: false,
    },
  },
  {
    id: 'orun',
    name: 'Orun-4b',
    designation: 'ATL-1187',
    kind: 'Supertierra árida',
    star: 'Enana amarilla · G8V',
    starRadius: 0.9,
    mapDir: [-0.84, -0.22, 0.5],
    blurb:
      'Desiertos de óxido de hierro y cañones de cientos de kilómetros. El agua sobrevive, quizá, como hielo en cráteres polares.',
    ambient: '#f0a878',
    ambientRgb: [240, 168, 120],
    distanceLy: 112.6,
    tempK: 412,
    gravityG: 1.86,
    waterPct: 9,
    radiusRe: 1.54,
    massMe: 4.41,
    periodDays: 63,
    axisAu: 0.29,
    eccentricity: 0.21,
    albedo: 0.22,
    atmosphere: [
      { gas: 'CO₂', pct: 82 },
      { gas: 'N₂', pct: 12 },
      { gas: 'SO₂', pct: 4 },
      { gas: 'Ar', pct: 2 },
    ],
    pressureBar: 6.8,
    surface: { oceanPct: 0, reliefKm: 21.5, mainFeature: 'Sistema de cañones ecuatorial' },
    shader: {
      type: 1,
      seed: 7.7,
      noiseScale: 2.2,
      sea: 0.18,
      deep: '#3a2219',
      shallow: '#4a2416',
      low: '#8c4527',
      mid: '#b06a3c',
      high: '#d29a66',
      ice: '#efe6da',
      atmo: '#d9a27a',
      twilight: '#6f97ff',
      sunColor: '#fff3e2',
      bump: 0.05,
      atmoThickness: 0.75,
      clouds: 0.18,
      ring: false,
    },
  },
  {
    id: 'selk',
    name: 'Selk-11d',
    designation: 'ATL-2950',
    kind: 'Gigante de hielo con anillos',
    star: 'Enana roja · M3V',
    starRadius: 0.35,
    mapDir: [0.24, 0.28, -0.93],
    blurb:
      'Bandas de metano y amoníaco sobre un manto de hielo a alta presión. Sus lunas podrían esconder océanos subterráneos.',
    ambient: '#a98bff',
    ambientRgb: [169, 139, 255],
    distanceLy: 268.4,
    tempK: 74,
    gravityG: 2.41,
    waterPct: 34,
    radiusRe: 3.92,
    massMe: 17.2,
    periodDays: 1840,
    axisAu: 2.36,
    eccentricity: 0.09,
    albedo: 0.47,
    atmosphere: [
      { gas: 'H₂', pct: 79 },
      { gas: 'He', pct: 18 },
      { gas: 'CH₄', pct: 2 },
      { gas: 'NH₃', pct: 1 },
    ],
    pressureBar: 120,
    surface: { oceanPct: 0, reliefKm: 0, mainFeature: 'Sin superficie sólida visible' },
    shader: {
      type: 2,
      seed: 12.4,
      noiseScale: 1.2,
      sea: 0.0,
      deep: '#1d2160',
      shallow: '#33408f',
      low: '#5f6cc0',
      mid: '#8a8fd6',
      high: '#c3c6ee',
      ice: '#eae8ff',
      atmo: '#8c9cff',
      twilight: '#c77cff',
      sunColor: '#ffcfa6',
      ringColor: '#c9bfa8',
      bump: 0,
      atmoThickness: 1.4,
      clouds: 0.0,
      ring: true,
    },
  },
];

/** Métricas usadas en la comparación. El dominio fijo hace que las barras sean comparables entre pares. */
export const METRICS = [
  { key: 'distanceLy', label: 'Distancia', unit: 'años luz', digits: 1, max: 300 },
  { key: 'tempK', label: 'Temperatura media', unit: 'K', digits: 0, max: 450 },
  { key: 'gravityG', label: 'Gravedad superficial', unit: 'g', digits: 2, max: 2.5 },
  { key: 'radiusRe', label: 'Radio', unit: 'R⊕', digits: 2, max: 4 },
  { key: 'waterPct', label: 'Probabilidad de agua', unit: '%', digits: 0, max: 100 },
  { key: 'periodDays', label: 'Periodo orbital', unit: 'días', digits: 0, max: 2000 },
];

export const byId = (id) => PLANETS.find((p) => p.id === id) || PLANETS[0];

/** Posición en años luz respecto a la Tierra (dirección ficticia × distancia de catálogo). */
export function mapPosition(p) {
  const [x, y, z] = p.mapDir, m = Math.hypot(x, y, z);
  return [(x / m) * p.distanceLy, (y / m) * p.distanceLy, (z / m) * p.distanceLy];
}
/** Distancia entre dos sistemas, en años luz. */
export function systemDistance(a, b) {
  const pa = mapPosition(a), pb = mapPosition(b);
  return Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
}
