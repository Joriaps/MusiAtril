// Altura de un trozo de sonido (YIN): frecuencia fundamental en Hz o null si no hay nota clara.
// Sin DOM: se prueba en Node con ondas sintéticas.
export const NOMBRES = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'Si♭', 'Si'];

export function pitch(buf, sr, lo, hi) {
  const N = buf.length, W = N >> 1;
  let rms = 0;
  for (let i = 0; i < N; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / N);
  // Umbral bajo: sin ganancia automática, una voz floja llega muy bajita. El ruido lo descarta la falta de periodo.
  if (rms < 0.004) return null;
  const tMin = Math.max(2, Math.floor(sr / (hi || 1400))), tMax = Math.min(W - 2, Math.ceil(sr / (lo || 55)));
  const d = new Float32Array(tMax + 2);
  for (let t = 1; t <= tMax + 1; t++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + t]; s += x * x; }
    d[t] = s;
  }
  // Diferencia normalizada por su media acumulada: el primer valle claro es el periodo (no sus múltiplos).
  d[0] = 1;
  let run = 0;
  for (let t = 1; t <= tMax + 1; t++) { run += d[t]; d[t] = run ? d[t] * t / run : 1; }
  let tau = -1;
  for (let t = tMin; t <= tMax; t++) {
    if (d[t] < 0.15) { while (t + 1 <= tMax && d[t + 1] < d[t]) t++; tau = t; break; }
  }
  if (tau < 0) return null;
  const a = d[tau - 1], b = d[tau], c = d[tau + 1], k = a - 2 * b + c;
  const sh = k > 0 ? (a - c) / (2 * k) : 0;
  return { f: sr / (tau + Math.max(-1, Math.min(1, sh))), clara: 1 - b };
}

// Nota más cercana a f con el La de referencia: {nombre, octava (científica: La4 = 440), cents (−50 a +50), midi}.
export function nota(f, la) {
  const m = 69 + 12 * Math.log(f / (la || 440)) / Math.LN2, n = Math.round(m);
  return { nombre: NOMBRES[((n % 12) + 12) % 12], octava: Math.floor(n / 12) - 1, cents: Math.round((m - n) * 100), midi: n };
}
