/*
 * ATLAS · Comparador A/B
 * Barras con dominio fijo por métrica: la misma longitud significa el mismo valor
 * sea cual sea la pareja elegida. Los valores siempre se muestran en texto.
 */
import { PLANETS, METRICS, byId } from './data.js';
import { fmt } from './format.js';

export function initCompare() {
  const selA = document.getElementById('compare-a');
  const selB = document.getElementById('compare-b');
  const swapBtn = document.getElementById('compare-swap');
  const body = document.getElementById('metrics-body');
  if (!selA || !selB || !body) return;

  // Construcción de filas (una vez)
  body.innerHTML = METRICS.map((m) => `
    <tr data-metric="${m.key}">
      <th scope="row">${m.label}<small>${m.unit} · escala 0–${fmt(m.max, 0)}</small></th>
      <td class="mcell">
        <div class="mbar mbar--a"><span class="mbar__track" aria-hidden="true"><span class="mbar__fill"></span></span><span class="mbar__value"><span class="visually-hidden" data-name="a"></span><span data-val="a"></span></span></div>
        <div class="mbar mbar--b"><span class="mbar__track" aria-hidden="true"><span class="mbar__fill"></span></span><span class="mbar__value"><span class="visually-hidden" data-name="b"></span><span data-val="b"></span></span></div>
      </td>
    </tr>`).join('');

  const sizeA = document.getElementById('size-a');
  const sizeB = document.getElementById('size-b');
  const labelA = document.getElementById('size-a-label');
  const labelB = document.getElementById('size-b-label');

  function syncOptions() {
    // Evita elegir el mismo planeta en ambos lados.
    for (const [sel, other] of [[selA, selB], [selB, selA]]) {
      for (const opt of sel.options) opt.disabled = opt.value === other.value;
    }
  }

  function update() {
    const a = byId(selA.value), b = byId(selB.value);
    document.getElementById('legend-a').textContent = a.name;
    document.getElementById('legend-b').textContent = b.name;

    for (const m of METRICS) {
      const row = body.querySelector(`[data-metric="${m.key}"]`);
      const fills = row.querySelectorAll('.mbar__fill');
      const va = a[m.key], vb = b[m.key];
      fills[0].style.setProperty('--v', Math.min(va / m.max, 1).toFixed(4));
      fills[1].style.setProperty('--v', Math.min(vb / m.max, 1).toFixed(4));
      row.querySelector('[data-name="a"]').textContent = `${a.name}: `;
      row.querySelector('[data-name="b"]').textContent = `${b.name}: `;
      row.querySelector('[data-val="a"]').textContent = `${fmt(va, m.digits)} ${m.unit}`;
      row.querySelector('[data-val="b"]').textContent = `${fmt(vb, m.digits)} ${m.unit}`;
    }

    // Círculos a escala sobre una línea base común.
    const maxR = 86, big = Math.max(a.radiusRe, b.radiusRe);
    const ra = Math.max(3, (a.radiusRe / big) * maxR), rb = Math.max(3, (b.radiusRe / big) * maxR);
    sizeA.setAttribute('r', ra.toFixed(1)); sizeA.setAttribute('cy', (200 - ra).toFixed(1));
    sizeB.setAttribute('r', rb.toFixed(1)); sizeB.setAttribute('cy', (200 - rb).toFixed(1));
    labelA.textContent = a.name; labelB.textContent = b.name;

    const [L, S] = a.radiusRe >= b.radiusRe ? [a, b] : [b, a];
    const ratio = L.radiusRe / S.radiusRe;
    document.getElementById('size-summary').textContent = ratio < 1.05
      ? `${a.name} y ${b.name} tienen un tamaño casi idéntico.`
      : `${L.name} es ${fmt(ratio, 1)} veces más grande que ${S.name}.`;
    syncOptions();
  }

  selA.addEventListener('change', update);
  selB.addEventListener('change', update);
  swapBtn.addEventListener('click', () => {
    const t = selA.value; selA.value = selB.value; selB.value = t; update();
  });

  // Animación de entrada: las barras crecen desde cero la primera vez que la sección es visible.
  const section = document.getElementById('comparar');
  body.classList.add('is-idle');
  const fills = () => body.querySelectorAll('.mbar__fill');
  fills().forEach((f) => (f.style.transform = 'scaleX(0)'));
  update();
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      fills().forEach((f) => (f.style.transform = ''));
      io.disconnect();
    }
  }, { threshold: 0.2 });
  io.observe(section);

  return { update, planets: PLANETS };
}
