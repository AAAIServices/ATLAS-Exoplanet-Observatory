const cache = new Map();
/** Formato numérico en español (coma decimal, punto de millares). */
export function fmt(v, digits = 0) {
  if (!cache.has(digits)) {
    cache.set(digits, new Intl.NumberFormat('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: true }));
  }
  return cache.get(digits).format(v);
}
