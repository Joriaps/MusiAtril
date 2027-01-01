// Lector óptico de partituras escaneadas (imágenes). Ideas propias y de la documentación de Audiveris (sin su código). Trabaja con una imagen en gris {w, h, g}.
// Paso 1: blanco y negro, grosor de línea y distancia entre líneas, y pentagramas (también torcidos o curvados).

// Umbral de Otsu: separa tinta y papel.
// Realce: cada punto se separa de la media de lo que lo rodea. Una línea fina y floja se oscurece (con un solo umbral para
// toda la página se borraba) y los bordes de un escaneo borroso se afinan (engordaban hasta tocarse).
export function sharpen(im, k, r) {
  const { w, h, g } = im, out = new Uint8Array(w * h), col = new Int32Array(w), n = 2 * r + 1, at = (y) => Math.max(0, Math.min(h - 1, y)) * w;
  for (let d = -r; d <= r; d++) { const o = at(d); for (let x = 0; x < w; x++) col[x] += g[o + x]; }
  for (let y = 0; y < h; y++) {
    let s = 0; for (let d = -r; d <= r; d++) s += col[Math.max(0, d)];
    const o = y * w;
    for (let x = 0; x < w; x++) { const v = g[o + x], q = v + k * (v - s / (n * n)); out[o + x] = q < 0 ? 0 : q > 255 ? 255 : q; s += col[Math.min(w - 1, x + r + 1)] - col[Math.max(0, x - r)]; }
    const a = at(y + r + 1), z = at(y - r); for (let x = 0; x < w; x++) col[x] += g[a + x] - g[z + x];
  }
  return { w, h, g: out };
}
export function binarize(img) {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < img.g.length; i += 3) hist[img.g[i]]++;
  const total = hist.reduce((a, b) => a + b, 0);
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, th = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; th = t; }
  }
  const b = new Uint8Array(img.w * img.h);
  for (let i = 0; i < b.length; i++) b[i] = img.g[i] <= th ? 1 : 0;
  return { w: img.w, h: img.h, b, th };
}

// Grosor de las líneas y espacio entre ellas: el tramo negro vertical y el blanco más frecuentes.
export function staffMetrics(bin) {
  const { w, h, b } = bin, black = new Array(200).fill(0), white = new Array(400).fill(0);
  for (let x = 0; x < w; x += 3) {
    let run = 0, col = b[x];
    for (let y = 0; y <= h; y++) {
      const v = y < h ? b[y * w + x] : 1 - col;
      if (v === col) { run++; continue; }
      if (col) { if (run < 200) black[run]++; } else if (run < 400) white[run]++;
      col = v; run = 1;
    }
  }
  const peak = (a, from) => { let m = from; for (let i = from; i < a.length; i++) if (a[i] > a[m]) m = i; return m; };
  const line = peak(black, 1), gap = peak(white, Math.max(3, line + 1));
  return { line, gap, space: line + gap };
}

// Pentagramas: en franjas verticales se buscan 5 picos equidistantes en la proyección horizontal
// y se enlazan franja a franja para seguir líneas torcidas o curvas.
// Altura de la línea i en la columna x, interpolando entre tramos. Fuera de findStaves para que no retenga la imagen.
function lineYOf(fr) {
  return (i, x) => { if (x <= fr[0].x) return fr[0].ys[i] + (fr.length > 1 ? (fr[1].ys[i] - fr[0].ys[i]) * (x - fr[0].x) / (fr[1].x - fr[0].x) : 0); for (let j = 1; j < fr.length; j++) if (x <= fr[j].x) return fr[j - 1].ys[i] + (fr[j].ys[i] - fr[j - 1].ys[i]) * (x - fr[j - 1].x) / (fr[j].x - fr[j - 1].x); const a = fr[fr.length - 2] || fr[0], z = fr[fr.length - 1]; return z.ys[i] + (fr.length > 1 ? (z.ys[i] - a.ys[i]) * (x - z.x) / (z.x - a.x) : 0); };
}
export function findStaves(bin, met) {
  const { w, h, b } = bin, S = met.space, N = Math.max(6, Math.round(w / (S * 12))), sw = Math.floor(w / N);
  // Página torcida (escaneo o foto): la inclinación que deja las líneas más nítidas en la proyección; con ella se suma
  // cada franja (si no, en una franja ancha una línea inclinada se reparte en varias filas y no se ve).
  const cols = []; for (let x = 0; x < w; x += 8) { const ys = []; for (let y = 0; y < h; y++) if (b[y * w + x]) ys.push(y); cols.push({ x, ys }); }
  const pr = new Int32Array(h);
  const sharp = (sl) => { pr.fill(0); const xm = w / 2; cols.forEach((c) => { const d = Math.round(sl * (c.x - xm)); c.ys.forEach((y) => { const yy = y - d; if (yy >= 0 && yy < h) pr[yy]++; }); }); let q = 0; for (let y = 0; y < h; y++) q += pr[y] * pr[y]; return q; };
  let slope = 0, bq = sharp(0);
  for (let sl = -0.03; sl <= 0.0301; sl += 0.005) { const q = sharp(sl); if (q > bq) { bq = q; slope = sl; } }
  const c0 = slope; for (let sl = c0 - 0.004; sl <= c0 + 0.0041; sl += 0.001) { const q = sharp(sl); if (q > bq) { bq = q; slope = sl; } }
  if (Math.abs(slope) < 0.008) slope = 0; // (menos de medio grado: como recta)
  const strips = [];
  for (let k = 0; k < N; k++) {
    const x0 = k * sw, x1 = k === N - 1 ? w : x0 + sw, prof = new Float32Array(h), xc = (x0 + x1) / 2;
    if (!slope) for (let y = 0; y < h; y++) { let c = 0; const o = y * w; for (let x = x0; x < x1; x++) c += b[o + x]; prof[y] = c / (x1 - x0); }
    else for (let y = 0; y < h; y++) { let c = 0; for (let x = x0; x < x1; x++) { const yy = Math.round(y + slope * (x - xc)); if (yy >= 0 && yy < h) c += b[yy * w + x]; } prof[y] = c / (x1 - x0); }
    // Filas de línea: densidad alta (una línea de pentagrama cruza casi toda la franja).
    const rows = [], dens = [];
    for (let y = 0; y < h; y++) if (prof[y] > 0.33) { let y1 = y; while (y1 + 1 < h && prof[y1 + 1] > 0.33) y1++; if (y1 - y <= met.line * 3) { let s = 0, m = 0, pk = 0; for (let t = y; t <= y1; t++) { s += t * prof[t]; m += prof[t]; pk = Math.max(pk, prof[t]); } rows.push(s / m); dens.push(pk); } y = y1; }
    // Grupos de 5 equidistantes.
    // Se prueban todos los grupos y se quedan los más regulares sin solaparse (una fila de letra pegada no desplaza el pentagrama).
    const cand = [];
    for (let i = 0; i + 4 < rows.length; i++) {
      const d = [1, 2, 3, 4].map((j) => rows[i + j] - rows[i + j - 1]), avg = (rows[i + 4] - rows[i]) / 4, dev = Math.max(...d.map((v) => Math.abs(v - avg))), dmin = Math.min(...dens.slice(i, i + 5));
      if (avg > S * 0.7 && avg < S * 1.4 && dev < Math.max(2, avg * 0.2)) cand.push({ i, dev, dmin, f: { x: (x0 + x1) / 2, ys: rows.slice(i, i + 5), sp: avg } });
    }
    const used = new Set(), st = [];
    // Primero las de líneas más continuas (una línea adicional o una barra cruzan poco de la franja), luego las más regulares.
    cand.sort((a, b) => (b.dmin > a.dmin + 0.15 ? 1 : a.dmin > b.dmin + 0.15 ? -1 : a.dev - b.dev)).forEach((c) => { if ([0, 1, 2, 3, 4].some((j) => used.has(c.i + j))) return; [0, 1, 2, 3, 4].forEach((j) => used.add(c.i + j)); st.push(c.f); });
    // Peine: donde la música es densa (barras de corchea, acordes) las líneas se empastan con ella y no salen como filas
    // finas. Se prueban las cinco líneas a la vez con la separación de las que sí se ven: valen si las cinco tienen tinta
    // a lo ancho de la franja (tome lo que tome entre medias).
    const pk = (y) => { let m = 0; for (let d = -2; d <= 2; d++) { const t = Math.round(y) + d; if (t >= 0 && t < h && prof[t] > m) m = prof[t]; } return m; };
    const combs = [];
    for (let sp = S * 0.85; sp <= S * 1.15; sp += 0.5) for (let y = 0; y + sp * 4 < h; y++) {
      let m = 1; for (let j = 0; j < 5 && m > 0.45; j++) m = Math.min(m, pk(y + j * sp));
      if (m > 0.45) combs.push({ y, sp, m });
    }
    combs.sort((a, b) => b.m - a.m).forEach((c) => {
      if (st.some((f) => f.ys[0] < c.y + c.sp * 4.5 && f.ys[4] > c.y - c.sp * 0.5)) return;
      const ys = [0, 1, 2, 3, 4].map((j) => { const y0 = Math.round(c.y + j * c.sp); let a = 0, z = 0; for (let t = y0 - 2; t <= y0 + 2; t++) if (t >= 0 && t < h) { a += t * prof[t]; z += prof[t]; } return z ? a / z : y0; });
      st.push({ x: (x0 + x1) / 2, ys, sp: (ys[4] - ys[0]) / 4, comb: true });
    });
    strips.push(st.sort((a, b) => a.ys[0] - b.ys[0]));
  }
  // Enlazar: cada pentagrama es una cadena de fragmentos cuyas alturas casi coinciden franja a franja.
  const staves = [];
  strips.forEach((st) => st.forEach((f) => {
    // El más cercano y con un salto pequeño (curvatura o inclinación de una foto: poco de franja a franja).
    let s = null, bd = 1e9;
    staves.forEach((z) => { const last = z.frags[z.frags.length - 1], gapK = Math.max(1, Math.round((f.x - last.x) / sw)), d = Math.abs(last.ys[0] - f.ys[0]);
      if (f.x > last.x && f.x - last.x < sw * 3.5 && d < S * 0.6 * gapK && d < bd) { bd = d; s = z; } });
    if (s) s.frags.push(f); else staves.push({ frags: [f] });
  }));
  return staves.filter((s) => s.frags.length >= N * 0.35).map((s) => {
    const fr = s.frags, sp = fr.reduce((a, f) => a + f.sp, 0) / fr.length;
    // y(x) de cada línea, interpolando entre fragmentos.
    const lineY = lineYOf(fr);
    // Extremos: donde deja de haber línea a izquierda y derecha.
    const covered = (x) => { const y = Math.round(lineY(2, x)); let c = 0; for (let i = 0; i < 5; i++) { const yy = Math.round(lineY(i, x)); for (let d = -met.line; d <= met.line; d++) if (yy + d >= 0 && yy + d < h && b[(yy + d) * w + x]) { c++; break; } } return c >= 4; };
    let xa = Math.round(fr[0].x), xb = Math.round(fr[fr.length - 1].x), miss = 0;
    for (let x = xa; x > 0; x--) { if (covered(x)) { xa = x; miss = 0; } else if (++miss > S) break; }
    miss = 0;
    for (let x = xb; x < w; x++) { if (covered(x)) { xb = x; miss = 0; } else if (++miss > S) break; }
    return { sp, x0: xa, x1: xb, lineY, frags: fr.length };
  }).sort((a, b) => a.lineY(0, a.x0) - b.lineY(0, b.x0));
}

// Cuánta línea se ve en los pentagramas encontrados (de 0 a 1): por debajo de 0,95 la fotocopia es floja y se rompen.
function lineSeen(bin, st) {
  const { w, h, b } = bin; let on = 0, n = 0;
  st.forEach((s) => { for (let x = Math.round(s.x0); x < s.x1; x += 5) for (let l = 0; l < 5; l++) { const y = Math.round(s.lineY(l, x)); n++; for (let d = -3; d <= 3; d++) if (y + d >= 0 && y + d < h && b[(y + d) * w + x]) { on++; break; } } });
  return n ? on / n : 0;
}
// Un pentagrama con las líneas a trozos puede salir dos veces, una casi encima de la otra: se queda la más larga.
const single = (st) => st.filter((s, i) => !st.some((o, j) => { if (j === i || Math.min(s.x1, o.x1) - Math.max(s.x0, o.x0) < s.sp * 4) return false; const x = (Math.min(s.x1, o.x1) + Math.max(s.x0, o.x0)) / 2; return Math.abs(s.lineY(0, x) - o.lineY(0, x)) < s.sp * 4 && (o.frags > s.frags || (o.frags === s.frags && j < i)); }));
// Blanco y negro mirando si se ven bien los pentagramas. En casi todas las páginas es binarize() tal cual. Si las líneas
// salen rotas (fotocopia floja) se buscan dando por negro también lo gris, y se acepta solo si aparecen pentagramas que no
// se veían; las notas se siguen leyendo en la imagen normal (en la otra engordan y las blancas se tapan). Si el escaneo está borroso y las líneas engordan hasta casi tocarse, se realza antes.
export function inkOf(img) {
  let bin = binarize(img), met = staffMetrics(bin);
  const { w, h, g } = img, ok = (m) => m.space >= 8 && m.space < w / 25;
  if (ok(met) && met.line / met.space > 0.3) {
    let mid = 0, dark = 0; for (let i = 0; i < g.length; i += 7) { if (g[i] < 51) dark++; else if (g[i] < 205) mid++; }
    if (mid > dark * 12) { bin = binarize(sharpen(img, 1, Math.max(2, Math.round(w / 360)))); met = staffMetrics(bin); }
    return { bin, met, st: findStaves(bin, met) };
  }
  let st = findStaves(bin, met);
  if (!ok(met)) return { bin, met, st };
  const seen = lineSeen(bin, st); if (seen > 0.95) return { bin, met, st };
  let best = null, len = 0; // (gana el umbral con el que más trozos de pentagrama se ven)
  [25, 40, 55, 70].forEach((d) => {
    const th = bin.th + d; if (th > 240) return;
    const b = new Uint8Array(w * h); for (let i = 0; i < b.length; i++) b[i] = g[i] <= th ? 1 : 0;
    const B = { w, h, b, th }, m = staffMetrics(B); if (Math.abs(m.space / met.space - 1) > 0.12 || m.line / m.space > 0.3) return;
    const s = single(findStaves(B, m)); const n = s.reduce((a, q) => a + q.frags, 0); if (s.length > st.length && n > len && lineSeen(B, s) >= seen - 0.05) { best = { bin, met, st: s, gray: th }; len = n; }
  });
  return best || { bin, met, st };
}
// La página en blanco y negro para guardarla («Reducir tamaño»): si es floja, con sus líneas de pentagrama repasadas con lo
// gris que había, para que no se pierdan para siempre.
export function inkToKeep(img) {
  const k = inkOf(img); if (!k.gray) return k.bin;
  const { w, h } = img, b = k.bin.b.slice(), T = Math.max(1, k.met.line >> 1);
  k.st.forEach((s) => { for (let x = Math.max(0, Math.round(s.x0)); x < s.x1; x++) for (let l = 0; l < 5; l++) { const y = Math.round(s.lineY(l, x)); for (let d = -T; d <= T; d++) { const o = (y + d) * w + x; if (y + d >= 0 && y + d < h && img.g[o] <= k.gray) b[o] = 1; } } });
  return { w, h, b, th: k.bin.th };
}

// Paso 2: borrar las líneas del pentagrama (y las adicionales) donde solo hay línea: si en esa columna la tinta
// vertical no es más alta que una línea, es línea; si sigue, es un símbolo que la cruza y se respeta.
export function removeStaffLines(bin, met, staves) {
  const { w, h } = bin, b = bin.b.slice(), T = met.line, lim = Math.max(2, Math.round(T * 1.8));
  const runAt = (x, y) => { // tramo negro vertical que pasa por (x, y)
    if (y < 0 || y >= h || !b[y * w + x]) return null;
    let a = y, z = y;
    while (a > 0 && b[(a - 1) * w + x]) a--;
    while (z < h - 1 && b[(z + 1) * w + x]) z++;
    return [a, z];
  };
  // Tope: lo que mida más de 0,38 espacios no es línea (una barra de corchea mide unos 0,5 aunque vaya encima de una línea).
  let L = lim;
  // En cada columna se borra solo el tramo de la propia línea (el más cercano a donde debe ir); una mota suelta al lado,
  // separada por blanco (puntillo, trozo de ligadura o de corchete), no es línea y se queda.
  const erase = (x, y) => {
    let best = null, bd = 1e9;
    for (let d = -T - 1; d <= T + 1; d++) {
      const r = runAt(x, Math.round(y + d));
      if (!r) continue;
      const dist = Math.max(0, r[0] - y, y - r[1]);
      if (dist < bd) { bd = dist; best = r; }
    }
    if (best && best[1] - best[0] + 1 <= L) for (let t = best[0]; t <= best[1]; t++) b[t * w + x] = 0;
  };
  staves.forEach((s) => {
    const L0 = Math.max(T + 1, Math.min(lim, Math.floor(s.sp * 0.38)));
    // Cada línea con su grosor (en una copia borrosa las de abajo salen más gruesas que el resto y se quedaban sin borrar):
    // la mediana de su tramo a lo largo del pentagrama, con un tope de 0,6 espacios.
    for (let i = 0; i < 5; i++) {
      const rs = [];
      for (let x = s.x0; x <= s.x1; x += 3) { const y = Math.round(s.lineY(i, x)), r = runAt(x, y); if (r) rs.push(r[1] - r[0] + 1); }
      rs.sort((p, q) => p - q);
      const m = rs.length ? rs[Math.floor(rs.length * 0.25)] : 0; // (cuartil bajo: las barras de corchea encima de la línea no cuentan)
      L = m >= L0 ? Math.min(Math.round(m * 1.25), Math.floor(s.sp * 0.6)) : L0;
      for (let x = s.x0; x <= s.x1; x++) erase(x, s.lineY(i, x));
    }
    L = L0;
    // Líneas adicionales: tramos horizontales cortos (1–3,5 espacios) por encima y por debajo, a distancia de línea.
    for (let k = 1; k <= 5; k++) for (const top of [true, false]) {
      let run = 0;
      for (let x = s.x0; x <= s.x1 + 1; x++) {
        const y = Math.round(top ? s.lineY(0, x) - k * s.sp : s.lineY(4, x) + k * s.sp);
        let ink = false;
        if (x <= s.x1 && y > 0 && y < h) for (let d = -T; d <= T && !ink; d++) ink = !!b[(y + d) * w + x];
        if (ink) { run++; continue; }
        if (run >= s.sp * 0.9 && run <= s.sp * 3.5) for (let xx = x - run; xx < x; xx++) erase(xx, top ? s.lineY(0, xx) - k * s.sp : s.lineY(4, xx) + k * s.sp);
        run = 0;
      }
    }
  });
  return { w, h, b };
}

// Imagen integral: tinta en cualquier rectángulo al instante.
const INTEG = new WeakMap();
export function integral(cl) {
  if (!INTEG.has(cl)) INTEG.set(cl, integral0(cl));
  return INTEG.get(cl);
}
function integral0(cl) {
  const { w, h, b } = cl, I = new Uint32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += b[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
  const W = w + 1;
  return (x0, y0, x1, y1) => { // tinta en [x0,x1)×[y0,y1), recortado a la imagen
    x0 = Math.max(0, Math.min(w, Math.round(x0))); x1 = Math.max(0, Math.min(w, Math.round(x1))); y0 = Math.max(0, Math.min(h, Math.round(y0))); y1 = Math.max(0, Math.min(h, Math.round(y1)));
    if (x1 <= x0 || y1 <= y0) return 0;
    return (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
  };
}

// Plicas y barras de compás: tramos verticales finos y largos.
// gap: huecos que se saltan (plicas de fotocopia cortadas), mirando también las columnas de al lado.
export function findVerticals(cl, met, gap) {
  const { w, h, b } = cl, minLen = Math.round(met.space * (gap ? 2 : 2.2)), segs = [];
  if (gap) {
    // (por filas y sin tocar el papel en blanco: por columnas tardaba cuatro veces más)
    const Y0 = new Int32Array(w).fill(-1), last = new Int32Array(w), n = new Int32Array(w);
    const close = (x) => { const len = last[x] - Y0[x] + 1; if (len >= minLen && n[x] > len * 0.75) segs.push({ x, y0: Y0[x], y1: last[x] }); };
    for (let y = 0; y < h; y++) {
      const r = y * w;
      for (let x = 1; x < w - 1; x++) {
        if (!b[r + x + 1]) { if (!b[r + x] && !b[r + x - 1]) continue; }
        if (Y0[x] >= 0 && y - last[x] > gap + 1) { close(x); Y0[x] = -1; }
        if (Y0[x] < 0) { Y0[x] = y; n[x] = 0; }
        last[x] = y; n[x]++;
      }
    }
    for (let x = 1; x < w - 1; x++) if (Y0[x] >= 0) close(x);
  } else
  for (let x = 0; x < w; x++) {
    let y0 = -1;
    for (let y = 0; y <= h; y++) {
      const v = y < h && b[y * w + x];
      if (v && y0 < 0) y0 = y;
      else if (!v && y0 >= 0) { if (y - y0 >= minLen) segs.push({ x, y0, y1: y - 1 }); y0 = -1; }
    }
  }
  // Columnas contiguas = la misma línea; se guarda su anchura.
  segs.sort((a, b) => a.x - b.x || a.y0 - b.y0);
  const out = [];
  segs.forEach((s) => {
    const o = out.find((q) => s.x - q.xb <= 1 && Math.min(s.y1, q.y1) - Math.max(s.y0, q.y0) > minLen * 0.6);
    if (o) { o.xb = s.x; o.y0 = Math.min(o.y0, s.y0); o.y1 = Math.max(o.y1, s.y1); } else out.push({ xa: s.x, xb: s.x, y0: s.y0, y1: s.y1 });
  });
  // (una línea larga en un escaneo algo torcido se ve más ancha: una barra que cruza todo el coro, de 2.000 px, con
  // medio grado de giro ocupa 15 px más; se le deja ese margen según lo larga que es)
  // (con poca resolución, donde la barra inclinada toca la plica las columnas de al lado también son largas: la plica sale
  // de 4 px con 9 px entre líneas; al menos 4,5 px)
  return out.filter((v) => v.xb - v.xa + 1 <= Math.max(met.space * 0.4, 4.5) + (v.y1 - v.y0) * 0.008).map((v) => ({ x: (v.xa + v.xb) / 2, y0: v.y0, y1: v.y1, wd: v.xb - v.xa + 1 }));
}


// Plica suelta (sin nota) con una mancha maciza en su punta, del lado de la cabeza (a la derecha arriba si baja, a la
// izquierda abajo si sube): es una nota cuya cabeza no se vio. Pasa con dos voces al unísono, donde la segunda cabeza
// queda medio tapada por la primera, y con las corcheas de cabeza estrecha de algunas ediciones antiguas.
export function orphanStems(heads, verts, staves, bin) {
  if (!bin) return heads;
  const used = new Set(); heads.forEach((h) => { if (h.up) used.add(h.up); if (h.dn) used.add(h.dn); });
  const add = [];
  verts.forEach((v) => {
    if (used.has(v)) return;
    const si = staves.findIndex((s) => v.x > s.x0 + s.sp * 3 && v.x < s.x1 && v.y1 > s.lineY(0, v.x) - s.sp * 4 && v.y0 < s.lineY(4, v.x) + s.sp * 4);
    if (si < 0) return;
    const s = staves[si], sp = s.sp, len = (v.y1 - v.y0) / sp;
    if (sp < 30 || len < 2.4 || len > 4.2) return; // (con poca resolución una mancha junto a una plica es tanto un corchete o una letra como una cabeza)
    if (Math.abs(v.y0 - s.lineY(0, v.x)) < sp * 0.4 && Math.abs(v.y1 - s.lineY(4, v.x)) < sp * 0.4) return; // (barra de compás)
    const tryEnd = (dn) => {
      const ye = dn ? v.y0 : v.y1, x0 = dn ? Math.round(v.x + v.wd / 2 + 1) : Math.round(v.x - v.wd / 2 - 1 - sp * 1.1), x1 = dn ? Math.round(v.x + v.wd / 2 + 1 + sp * 1.1) : Math.round(v.x - v.wd / 2 - 1);
      const y0 = Math.round(ye - sp * 0.6), y1 = Math.round(ye + sp * 0.6);
      // Filas de tinta en esa caja, sin las de las líneas (más tinta en la fila que lo ancho de la caja entera).
      let n = 0, sx = 0, sy = 0, rows = 0, top = 1e9, bot = -1;
      for (let y = y0; y <= y1; y++) {
        let row = 0, rx = 0;
        for (let x = x0; x <= x1; x++) if (bin.b[y * bin.w + x]) { row++; rx += x; }
        if (row >= x1 - x0 - 1) continue;
        if (row > sp * 0.3) { n += row; sx += rx; sy += y * row; rows++; top = Math.min(top, y); bot = Math.max(bot, y); }
      }
      if (rows < sp * 0.45 || n < sp * sp * 0.35) return null;
      const cx = sx / n, cy = sy / n;
      if (Math.abs(cy - ye) > sp * 0.45 || (bot - top) / sp > 1.3) return null;
      const step = Math.round((cy - s.lineY(0, cx)) / (sp / 2)), y = s.lineY(0, cx) + step * sp / 2;
      if (heads.concat(add).some((h) => h.staff === si && Math.abs(h.x - cx) < sp * 0.9 && Math.abs(h.y - y) < sp * 0.7)) return null;
      // Llena o hueca: tinta en el centro, sin las filas de línea.
      let m = 0, tot = 0;
      for (let yy = Math.round(cy - sp * 0.2); yy <= Math.round(cy + sp * 0.2); yy++) {
        let row = 0; for (let x = Math.round(cx - sp * 1.4); x <= Math.round(cx + sp * 1.4); x++) if (bin.b[yy * bin.w + x]) row++;
        if (row > sp * 1.9) continue;
        for (let x = Math.round(cx - sp * 0.15); x <= Math.round(cx + sp * 0.15); x++) { tot++; if (bin.b[yy * bin.w + x]) m++; }
      }
      // (solo negras: una blanca con su plica ya la encuentra findHeads; en un manuscrito tenue, aquí salían manchas)
      if (!tot || m / tot < 0.9) return null;
      const kind = 'llena';
      return { staff: si, step, x: cx, y, kind, score: 1.3, inner: tot ? m / tot : 1, ring: 0.8, up: dn ? null : v, dn: dn ? v : null, orphan: true };
    };
    const h = tryEnd(true) || tryEnd(false);
    if (h) add.push(h);
  });
  return heads.concat(add).sort((a, b) => a.staff - b.staff || a.x - b.x);
}

// Plica suelta con una blanca de contorno roto en su punta: con la plica (y su línea adicional, si va fuera) basta con que
// se vea casi todo el óvalo y el centro esté en blanco.
export function brokenHalves(heads, verts0, staves, bin, cl, met, real) { // real(h): no es una mancha suelta fuera del pentagrama (un trozo de letra)
  const loose = findVerticals(cl, met, Math.round(met.space * 0.28)).filter((v) => !verts0.some((q) => Math.abs(q.x - v.x) < met.space * 0.3 && Math.min(q.y1, v.y1) - Math.max(q.y0, v.y0) > 0)), verts = verts0.concat(loose);
  // Una plica tiene dueño si alguna nota de verdad llega a su punta. La que se unió desde un espacio más allá (dos voces en
  // la misma columna y a una le falta la cabeza) queda libre para la nota que falta.
  const used = new Set(), owner = new Map(), sh = (h) => staves[h.staff].sp * 0.8;
  heads.forEach((h) => {
    if (real && !real(h)) return;
    if (h.up) if (h.y - h.up.y1 < sh(h)) used.add(h.up); else owner.set(h.up, h);
    if (h.dn) if (h.dn.y0 - h.y < sh(h)) used.add(h.dn); else owner.set(h.dn, h);
  });
  const add = [], I = integral(cl), B = integral(bin);
  const R = [[0.5, 0.34], [0.58, 0.4], [0.66, 0.44]].map(([rx, ry]) => Array.from({ length: 24 }, (_, k) => { const t = k / 24 * Math.PI * 2, ex = Math.cos(t) * rx, ey = Math.sin(t) * ry; return [ex * Math.cos(-0.35) - ey * Math.sin(-0.35), ex * Math.sin(-0.35) + ey * Math.cos(-0.35)]; }));
  const ring = (F, x, y, sp, need) => { // (deja un tamaño en cuanto ya no puede llegar a lo que hace falta)
    let best = 0;
    for (let r = 0; r < R.length; r++) {
      let hit = 0;
      for (let k = 0; k < 24; k++) {
        const X = Math.round(x + R[r][k][0] * sp), Y = Math.round(y + R[r][k][1] * sp);
        if (F(X - 1, Y - 1, X + 2, Y + 2) > 0.2) hit++; else if (hit + 23 - k < need * 24) break;
      }
      if (hit > best) best = hit;
    }
    return best / 24;
  };
  verts.forEach((v) => {
    if (used.has(v)) return;
    const si = staves.findIndex((s) => v.x > s.x0 + s.sp * 3 && v.x < s.x1 && v.y1 > s.lineY(0, v.x) - s.sp * 4 && v.y0 < s.lineY(4, v.x) + s.sp * 4);
    if (si < 0) return;
    const s = staves[si], sp = s.sp, len = (v.y1 - v.y0) / sp;
    if (sp < 18 || len < 2 || len > 4.2) return;
    if (Math.abs(v.y0 - s.lineY(0, v.x)) < sp * 0.4 && Math.abs(v.y1 - s.lineY(4, v.x)) < sp * 0.4) return; // (barra de compás)
    let best = null;
    [1, -1].forEach((d) => {
      const ye = d > 0 ? v.y1 : v.y0;
      for (let k = sp * 0.35; k <= sp * 0.8; k++) for (let y = Math.round(ye - sp * 0.6); y <= ye + sp * 0.6; y++) {
        // (la altura, sin ajustar al paso: fuera del pentagrama, las rayitas de un original a mano no guardan la distancia)
        const x = v.x - d * k, step = Math.round((y - s.lineY(0, x)) / (sp / 2));
        if (step < -7 || step > 15 || (step >= -1 && step <= 9 && Math.abs(y - s.lineY(0, x) - step * sp / 2) > sp * 0.15)) continue;
        const rb = ring(B, x, y, sp, 0.8);
        if (rb < 0.8) continue;
        const least = step < -1 || step > 9 ? 0.4 : 0.55, rc = ring(I, x, y, sp, Math.min(least, 0.45));
        if (rc < 0.45 || (rc < least && rb < 0.87)) continue;
        // Centro en blanco, sin contar las filas de línea (tinta de lado a lado).
        let n = 0, m = 0;
        for (let yy = Math.round(y - sp * 0.22); yy <= Math.round(y + sp * 0.22); yy++) {
          let row = 0; for (let xx = Math.round(x - sp * 1.2); xx <= x + sp * 1.2; xx++) if (bin.b[yy * bin.w + xx]) row++;
          if (row > sp * 1.7) continue;
          for (let xx = Math.round(x - sp * 0.2); xx <= Math.round(x + sp * 0.2); xx++) { m++; if (bin.b[yy * bin.w + xx]) n++; }
        }
        if (m < 4 || m < sp * sp * 0.04 || n / m > (rc < least ? 0.05 : 0.25)) continue;
        const score = rb + rc - n / m;
        if (!best || score > best.score) best = { staff: si, step, x, y: s.lineY(0, x) + step * sp / 2, y0: y, kind: 'hueca', score, inner: n / m, ring: rb, up: d > 0 ? v : null, dn: d > 0 ? null : v, orphan: true };
      }
    });
    if (!best) return;
    // Ni el hueco entre dos barras de corchea (filas de tinta seguida mucho más largas que una cabeza), ni la punta de una
    // plica que en la otra ya tiene una cabeza llena.
    let bar = 0;
    for (let y = Math.round(best.y - sp * 0.9); y <= best.y + sp * 0.9; y++) { let run = 0; for (let x = Math.round(best.x - sp * 2); x <= best.x + sp * 2; x++) { run = cl.b[y * cl.w + x] ? run + 1 : 0; if (run > sp * 1.7) { bar++; break; } } }
    const dd = best.up ? 1 : -1, ye = best.up ? v.y0 : v.y1, bx = v.x + dd * sp * 0.55, full = (x) => I(x - sp * 0.3, ye - sp * 0.3, x + sp * 0.3, ye + sp * 0.3);
    // (fuera del pentagrama, con otra raya igual al otro lado: la cuadrícula de un acorde de guitarra)
    if ((best.step < -1 || best.step > 9) && verts.some((q) => q !== v && (best.x - q.x) * dd > 0 && Math.abs(best.x - q.x) < sp * 1.5 && Math.min(q.y1, v.y1) - Math.max(q.y0, v.y0) > (v.y1 - v.y0) * 0.6)) return;
    if (crossTip(cl, v.x, ye, sp, best.step > -2 && best.step < 10) || bar > sp * 0.3 || full(bx) > 0.75 || full(v.x - dd * sp * 0.55) > 0.75) return;
    // Redondas apiladas: la «plica» son los bordes de las otras. Si la de al lado, hacia donde iría la plica, no la tiene, es otra redonda.
    const tip = best.up ? v.y0 : v.y1, mate = heads.filter((g) => g.staff === si && g.kind === 'hueca' && Math.abs(g.x - best.x) < sp * 0.5 && (best.y - g.y) * dd > sp * 0.6 && (g.y - tip) * dd > -sp * 0.8);
    if (loose.indexOf(v) >= 0) {
      if (best.ring < 0.83 || best.inner > (best.ring < 0.87 ? 0.05 : 0.2)) return; // (algo más abierta vale si el centro está limpio del todo)
      // (las otras pueden no haberse visto: entonces hay tinta igual al otro lado de la cabeza casi hasta la punta)
      const mx = Math.round(2 * best.x - v.x); let e = 0;
      for (let q = sp * 0.75; q < (best.y - tip) * dd; q++) { const yy = Math.round(best.y - dd * q); if (cl.b[yy * cl.w + mx] || cl.b[yy * cl.w + mx - 2] || cl.b[yy * cl.w + mx + 2]) e = q; }
      if (e && (best.y - tip) * dd - e < sp * 1.2) best.up = best.dn = null;
    }
    if (mate.length && (best.up || best.dn)) {
      const far = Math.min.apply(null, mate.map((g) => (g.y - tip) * dd));
      if (far < sp * 1.6) { if (mate.some((g) => g.up || g.dn) || best.ring < 0.88) return; best.up = best.dn = null; }
    }
    if (!fakeHole(best, heads, staves, bin) && !heads.concat(add).some((h) => h.staff === si && Math.abs(h.x - best.x) < sp * 0.9 && Math.abs(h.y - best.y) < sp * 0.7)) {
      add.push(best);
      // La otra nota se queda con su propia plica si la tiene al otro lado; si no, es un acorde y comparten esta.
      const o = owner.get(v);
      if (o) {
        const up = o.up === v, own = (up ? o.dn : o.up) || verts.find((q) => q !== v && !used.has(q) && (up ? o.x - q.x : q.x - o.x) > sp * 0.3 && (up ? o.x - q.x : q.x - o.x) < sp * 0.9 && Math.abs((up ? q.y0 : q.y1) - o.y) < sp * 0.9);
        if (own) { if (up) { o.up = null; o.dn = own; } else { o.dn = null; o.up = own; } used.add(own); }
      }
    }
  });
  return heads.concat(add).sort((a, b) => a.staff - b.staff || a.x - b.x);
}

// Fotocopia: una barra sale a trozos en la misma columna. Los trozos alineados con huecos de menos de 1,2 espacios
// son la misma línea (dos plicas de pentagramas distintos quedan mucho más lejos). Las plicas ya asignadas no se tocan.
export function joinPieces(verts, heads, met) {
  const stem = new Set(); heads.forEach((h) => { if (h.up) stem.add(h.up); if (h.dn) stem.add(h.dn); });
  const vs = verts.filter((v) => !stem.has(v)).sort((a, b) => a.y0 - b.y0), merged = [];
  vs.forEach((v) => {
    const o = merged.find((q) => Math.abs(q.x - v.x) <= Math.max(2, met.space * 0.2) && v.y0 - q.y1 > 0 && v.y0 - q.y1 <= met.space * 1.2);
    if (o) { o.x = (o.x * (o.y1 - o.y0) + v.x * (v.y1 - v.y0)) / (o.y1 - o.y0 + v.y1 - v.y0); o.y1 = Math.max(o.y1, v.y1); o.wd = Math.max(o.wd, v.wd); o.parts = (o.parts || 1) + 1; }
    else merged.push(v.parts ? v : Object.assign(v, {}));
  });
  return verts.filter((v) => stem.has(v)).concat(merged);
}

// Barras de compás rotas: al borrar las líneas del pentagrama, una barra fina o temblorosa (original a mano, fotocopia) se
// queda en trozos y el compás se juntaba con el siguiente. En la imagen original está entera: si en todos los pentagramas
// del sistema hay, a la misma altura, una columna de tinta de la primera línea a la última, y no sobresale, es una barra.
export function brokenBars(groups, verts, heads, staves, bin) {
  const out = verts.slice(), stem = new Set(); heads.forEach((h) => { if (h.up) stem.add(h.up); if (h.dn) stem.add(h.dn); });
  const { w, b } = bin, cols = {};
  const colsOf = (i) => {
    if (cols[i]) return cols[i];
    const s = staves[i], sp = s.sp, L = [];
    let best = null;
    for (let x = Math.round(s.x0 + sp * 3); x < s.x1 - sp * 0.5; x++) {
      const a = Math.round(s.lineY(0, x)), z = Math.round(s.lineY(4, x));
      let n = 0, gap = 0, mx = 0;
      for (let y = a; y <= z; y++) if (b[y * w + x]) { n++; gap = 0; } else { gap++; if (gap > mx) mx = gap; if (gap > sp * 0.5) break; }
      const f = mx > sp * 0.5 ? 0 : n / (z - a + 1);
      if (f < 0.85) continue;
      if (best && x - best.x < sp * 0.5) { if (f > best.f) { best.x = x; best.f = f; } } else { best = { x, f }; L.push(best); }
    }
    // Una plica pasa de largo por arriba o por abajo, o tiene su cabeza al lado.
    const on = (x, y) => b[y * w + x - 1] || b[y * w + x] || b[y * w + x + 1];
    const past = (x, y, d) => { let n = 0; for (let q = Math.round(sp * 0.35); q <= sp * 0.95; q++) if (on(x, Math.round(y + d * q))) n++; return n > sp * 0.45; };
    // Fina en toda su altura, sin contar las filas de las líneas: las cifras de un compás también llenan la columna, pero son anchas.
    const thin = (x) => { let wide = 0, n = 0; const a = s.lineY(0, x), m = sp * 0.22; for (let l = 0; l < 4; l++) for (let y = Math.round(a + l * sp + m); y <= a + (l + 1) * sp - m; y++) { let p = x, q = x; while (x - p < sp && b[y * w + p]) p--; while (q - x < sp && b[y * w + q]) q++; n++; if (q - p - 1 > sp * 0.45) wide++; } return wide < n * 0.2; };
    cols[i] = L.filter((c) => thin(c.x) && !past(c.x, s.lineY(0, c.x), -1) && !past(c.x, s.lineY(4, c.x), 1));
    cols[i].forEach((c) => { c.stem = heads.some((h) => h.staff === i && [h.up, h.dn].some((v) => v && Math.abs(v.x - c.x) < sp * 0.3)); });
    return cols[i];
  };
  groups.forEach((g) => {
    if (g.length < 2) return;
    colsOf(g[0]).forEach((c) => {
      const at = g.map((i) => colsOf(i).find((q) => Math.abs(q.x - c.x) < staves[i].sp * 0.6));
      // (si solo en un pentagrama parece la plica de una nota, la nota es falsa: un bemol o el final de una ligadura junto a la barra)
      if (!at.every(Boolean) || at.filter((q) => q.stem).length > 1) return;
      g.forEach((i, k) => {
        const s = staves[i], sp = s.sp, x = at[k].x;
        heads = heads.filter((h) => h.staff !== i || h.kind !== 'hueca' || h.y < s.lineY(0, x) - sp * 0.3 || h.y > s.lineY(4, x) + sp * 0.3 || !(h.up || h.dn ? [h.up, h.dn].some((v) => v && Math.abs(v.x - x) < sp * 0.3) : Math.abs(h.x - x) < sp * 0.6));
        if (at[k].stem) { stem.clear(); heads.forEach((h) => { if (h.up) stem.add(h.up); if (h.dn) stem.add(h.dn); }); }
        const a = s.lineY(0, x), z = s.lineY(4, x), near = out.filter((v) => Math.abs(v.x - x) < sp * 0.4 && v.y1 > a - sp * 0.5 && v.y0 < z + sp * 0.5);
        // (ya está entera; si sobresale un poco, se recorta: parecía una plica. La que cruza hasta otro pentagrama no se toca)
        if (near.some((v) => (Math.abs(v.y0 - a) < sp * 0.3 && Math.abs(v.y1 - z) < sp * 0.3) || (v.y0 < a + sp * 0.3 && v.y1 > z - sp * 0.3 && (v.y0 < a - sp || v.y1 > z + sp)))) return;
        near.filter((v) => !stem.has(v) && v.y0 > a - sp && v.y1 < z + sp).forEach((v) => out.splice(out.indexOf(v), 1));
        out.push({ x, y0: a, y1: z, wd: 3, mended: true });
      });
    });
  });
  return { verts: out, heads };
}

// Cabezas de nota en las posiciones posibles de cada pentagrama (líneas, espacios y adicionales).
// bin: imagen original con líneas (las blancas de trazo fino se pierden al borrar las líneas: se buscan aquí).
export function findHeads(cl, met, staves, bin) {
  const HOLE = typeof globalThis.OMR_HOLE === 'number' ? globalThis.OMR_HOLE : 0.9;
  const ink = integral(cl), inkB = bin ? integral(bin) : null, heads = [];
  staves.forEach((s, si) => {
    const sp = s.sp, hw = sp * 0.62, hh = sp * 0.36;
    const RINGS = [[0.5, 0.34], [0.58, 0.4], [0.66, 0.44]].map(([rx, ry]) => Array.from({ length: 24 }, (_, k) => {
      const t = k / 24 * Math.PI * 2, ex = Math.cos(t) * rx * sp, ey = Math.sin(t) * ry * sp, rot = -0.35;
      return [ex * Math.cos(rot) - ey * Math.sin(rot), ex * Math.sin(rot) + ey * Math.cos(rot)];
    }));
    // Redonda ancha (de agujero grande): óvalo más ancho y sin inclinar.
    const WIDE = [[0.74, 0.44], [0.82, 0.48]].map(([rx, ry]) => Array.from({ length: 24 }, (_, k) => { const t = k / 24 * Math.PI * 2; return [Math.cos(t) * rx * sp, Math.sin(t) * ry * sp]; }));
    const wideOf = (I, x, y) => Math.max(...WIDE.map((R) => R.filter(([dx, dy]) => { const px = Math.round(x + dx), py = Math.round(y + dy); return I(px - 1, py - 1, px + 2, py + 2) > 0.2; }).length / 24));
    const ringOf = (I, x, y, need) => { // fracción del contorno con tinta (el mejor de los tres tamaños); corta si ya no llega
      let best = 0;
      for (const R of RINGS) {
        let hit = 0;
        for (let k = 0; k < 24; k++) {
          const px = Math.round(x + R[k][0]), py = Math.round(y + R[k][1]);
          if (I(px - 1, py - 1, px + 2, py + 2) > 0.2) hit++;
          else if (24 - (k + 1 - hit) < need * 24 && hit + 24 - k - 1 < best * 24) break;
        }
        best = Math.max(best, hit / 24);
      }
      return best;
    };
    for (let step = -12; step <= 20; step++) { // 0 = línea de arriba; cada paso, medio espacio hacia abajo
      let best = null;
      const flush = () => { if (best) heads.push(best); best = null; };
      for (let x = s.x0 + sp; x <= s.x1; x += 1) {
        const yTop = s.lineY(0, x), y = yTop + step * sp / 2;
        const full = ink(x - hw, y - hh, x + hw, y + hh);
        let kind = null, score = 0, onLedger = false;
        // 1) ¿Hay una mancha con forma de cabeza (contorno de óvalo inclinado casi entero)?
        if (full > 0.22) { // las blancas de trazo fino tienen poca tinta
          const ring = ringOf(ink, x, y, 0.75);
          // 2) ¿Le queda blanco dentro? Hueca (blanca o redonda); si no, llena.
          const sideL = ink(x - hw * 1.9, y - hh * 0.4, x - hw * 1.2, y + hh * 0.4), sideR = ink(x + hw * 1.2, y - hh * 0.4, x + hw * 1.9, y + hh * 0.4);
          if (ring >= 0.75 && !(sideL > 0.6 && sideR > 0.6)) {
            const inner = ink(x - hw * 0.32, y - hh * 0.35, x + hw * 0.32, y + hh * 0.35);
            // (sobre una línea adicional, al borrarla queda a veces una raya blanca en la negra: con la línea puesta está llena)
            if (inner > 0.65 && inner <= 0.8 && full > 0.7 && inkB && (step < -1 || step > 9) && step % 2 === 0 && inkB(x - hw * 0.45, y - hh * 0.75, x + hw * 0.45, y + hh * 0.75) > 0.88) { kind = 'llena'; score = full + ring - 0.2; }
            else if (inner > 0.8 && (full > 0.7 || (full > 0.64 && ring >= 0.95 && inner > 0.95))) { kind = 'llena'; score = full + ring; }
            else if (inner < 0.7 && (full > 0.42 || (ring >= 0.85 && inner < 0.35))) { kind = 'hueca'; score = ring + (1 - inner) * 0.5; }
            if ((kind === 'llena' || (!kind && full <= 0.7)) && (step < -1 || step > 9) && step % 2 === 0) {
              // Blanca sobre una línea adicional: la línea la cruza por el centro. Sin contar sus filas (más tinta en la fila
              // que lo ancho de una cabeza), el centro es blanco a medias; en una negra, lleno.
              let n = 0, tot = 0;
              const xl = Math.round(x - sp * 1.4), xr = Math.round(x + sp * 1.4);
              for (let yy = Math.round(y - hh * 0.7); yy <= Math.round(y + hh * 0.7); yy++) {
                let row = 0;
                for (let xx = xl; xx <= xr; xx++) if (cl.b[yy * cl.w + xx]) row++;
                if (row > sp * 1.3) continue;
                for (let xx = Math.round(x - hw * 0.45); xx <= Math.round(x + hw * 0.45); xx++) { tot++; if (cl.b[yy * cl.w + xx]) n++; }
              }
              if (tot > hw * 0.9 * 4 && n / tot < 0.6) { if (kind === 'llena') score = ring + 0.4; kind = 'hueca'; score = ring + (1 - n / tot) * 0.5 - 0.1; onLedger = true; var ledgerInner = n / tot; }
            }
            if (kind) { var innerInk = onLedger ? ledgerInner : inner, ringV = ring; }
          } else if (ring >= 0.6 && full < 0.7 && !(sideL > 0.6 && sideR > 0.6)) {
            const inner = ink(x - hw * 0.32, y - hh * 0.35, x + hw * 0.32, y + hh * 0.35), wr = inner < 0.1 ? wideOf(inkB || ink, x, y) : 0; // (con las líneas: se borran justo donde la redonda las toca)
            if (wr >= 0.9) { kind = 'hueca'; score = wr + (1 - inner) * 0.5 - 0.1; var innerInk = inner, ringV = ring; }
          }
        }
        // 3) Blanca de trazo fino: en la imagen original el óvalo está entero; el centro, sin contar las líneas, es blanco.
        const fullB = !kind && inkB && full < 0.7 ? inkB(x - hw, y - hh, x + hw, y + hh) : 0;
        if (fullB > 0.2) {
          const ring = ringOf(inkB, x, y, 0.88);
          if (ring >= 0.88) {
            let n = 0, tot = 0;
            for (let yy = Math.round(y - hh * 0.45); yy <= Math.round(y + hh * 0.45); yy++) {
              let onLine = false; for (let i = 0; i < 5; i++) if (Math.abs(yy - s.lineY(i, x)) <= met.line + 1) onLine = true;
              if (onLine) continue;
              for (let xx = Math.round(x - hw * 0.35); xx <= Math.round(x + hw * 0.35); xx++) { tot++; if (bin.b[yy * bin.w + xx]) n++; }
            }
            const innerB = tot ? n / tot : 1, sideL = ink(x - hw * 1.9, y - hh * 0.4, x - hw * 1.2, y + hh * 0.4), sideR = ink(x + hw * 1.2, y - hh * 0.4, x + hw * 1.9, y + hh * 0.4);
            if (tot >= 4 && innerB < 0.25 && !(sideL > 0.6 && sideR > 0.6)) { kind = 'hueca'; score = ring + (1 - innerB) * 0.5 - 0.05; var innerInk = innerB, ringV = ring; }
          }
        }
        if (kind) { if (!best || score > best.score) best = { staff: si, step, x, y, kind, score, inner: innerInk, ring: ringV, ledger: onLedger }; if (best && x - best.x > sp * 0.9) { flush(); best = { staff: si, step, x, y, kind, score, inner: innerInk, ring: ringV, ledger: onLedger }; } }
        else if (best && x - best.x > sp * 0.9) flush();
      }
      flush();
    }
  });
  // Una cabeza puede verse en dos pasos seguidos (entre línea y espacio): se queda la mejor.
  // Negra entre dos blancas pegadas (arriba y abajo, de contorno más claro): es la tinta donde se tocan, no una nota.
  const between = (h) => h.kind === 'llena' && [-1, 1].every((d) => heads.some((o) => o.staff === h.staff && o.kind === 'hueca' && o.step === h.step + d && Math.abs(o.x - h.x) < staves[h.staff].sp * 0.5 && o.ring > h.ring && o.inner < 0.3));
  const cand = heads.filter((h) => !between(h));
  heads.length = 0; cand.forEach((h) => heads.push(h));
  heads.sort((a, b) => b.score - a.score);
  const keep = [];
  heads.forEach((h) => { if (!keep.some((k) => k.staff === h.staff && Math.abs(k.x - h.x) < staves[h.staff].sp * 0.9 && Math.abs(k.y - h.y) < staves[h.staff].sp * 0.7)) keep.push(h); });
  // Fotocopia gruesa: el tóner casi tapa el hueco de la blanca, pero le queda algo de papel en el centro; el de una negra
  // está tapado del todo. (Sobre la cabeza ya elegida: así no cambia cuál gana, solo si es hueca. Fuera las de línea
  // adicional: al borrarla queda una raya blanca por el centro también en las negras; ahí se mira la imagen con líneas,
  // sin contar las filas de la línea.)
  const innerLedger = (h) => {
    if (!bin) return 1;
    const sp = staves[h.staff].sp, hw = sp * 0.62, hh = sp * 0.36, xl = Math.round(h.x - sp * 1.4), xr = Math.round(h.x + sp * 1.4);
    let n = 0, tot = 0;
    for (let yy = Math.round(h.y - hh * 0.7); yy <= Math.round(h.y + hh * 0.7); yy++) {
      let row = 0;
      for (let xx = xl; xx <= xr; xx++) if (bin.b[yy * bin.w + xx]) row++;
      if (row > sp * 1.3) continue; // (fila de la línea: más tinta que lo ancho de una cabeza)
      for (let xx = Math.round(h.x - hw * 0.32); xx <= Math.round(h.x + hw * 0.32); xx++) { tot++; if (bin.b[yy * bin.w + xx]) n++; }
    }
    return tot >= 4 ? n / tot : 1;
  };
  keep.forEach((h) => { if (h.kind === 'llena') { h.innerB = innerLedger(h); if (h.innerB < HOLE) h.kind = 'hueca'; } });
  return keep.sort((a, b) => a.staff - b.staff || a.x - b.x);
}

// Lo que parece una blanca y no lo es: el hueco entre la plica de una negra y su corchete, o entre dos barras de compás.
function fakeHole(h, heads, staves, bin) {
  const s = staves[h.staff], sp = s.sp, a = Math.round(s.lineY(0, h.x)), z = Math.round(s.lineY(4, h.x));
  if (heads.some((g) => { const v = g.up || g.dn; return g !== h && g.staff === h.staff && g.kind === 'llena' && Math.abs(g.x - h.x) < sp * 1.5 && (v ? h.y > v.y0 - sp * 0.5 && h.y < v.y1 + sp * 0.5 : Math.abs(g.x - h.x) < sp * 1.2 && Math.abs(g.y - h.y) < sp * 3.8); })) return true;
  // (una columna con tinta en todo el alto del pentagrama: barra, no plica)
  if (h.y < a - sp * 0.3 || h.y > z + sp * 0.3) return false;
  for (let d = -Math.round(sp); d <= sp; d++) { const x = Math.round(h.x + d); let n = 0; for (let y = a; y <= z; y++) if (bin.b[y * bin.w + x]) n++; if (n > (z - a) * 0.95) return true; }
  return false;
}

// ¿Sale un trazo horizontal de la punta de la plica? Una blanca no lleva barra ni corchete: será una corchea, el recuadro de
// un número de ensayo o el diagrama de un acorde de guitarra.
function crossTip(cl, x, y, sp, thick) { // thick: solo si es gruesa (dentro del pentagrama: la punta puede tocar un regulador)
  for (const d of [-1, 1]) { let rows = 0; for (let q = -Math.round(sp * 0.3); q <= sp * 0.3; q++) {
    let n = 0, m = 0;
    for (let k = Math.round(sp * 0.2); k <= sp * 0.75; k++) { m++; if (cl.b[Math.round(y + q) * cl.w + Math.round(x + d * k)]) n++; }
    if (n >= m * 0.95 && ++rows > (thick ? sp * 0.25 : 0)) return true;
  } }
  return false;
}

// Plica rota en trozos (fotocopia gastada): junto a una blanca sin plica, una columna con tinta en casi dos tercios de lo que
// mide una plica, que acaba en la cabeza (si sigue al otro lado es una barra de compás o el palo de otra cosa).
function brokenStem(h, heads, staves, cl, bin) {
  const s = staves[h.staff], sp = s.sp, { w, b } = cl;
  if (fakeHole(h, heads, staves, bin || cl)) return;
  let best = null;
  [1, -1].forEach((d) => { // 1: sube por la derecha; -1: baja por la izquierda
    // (con otra cabeza más allá, la columna es el borde de las redondas apiladas; y si es un acorde, la plica es de la última)
    if (heads.some((g) => g !== h && g.staff === h.staff && Math.abs(g.x - h.x) < sp * 0.6 && (h.y - g.y) * d > sp * 0.6 && (h.y - g.y) * d < sp * 3)) return;
    for (let k = sp * 0.35; k <= sp * 0.85; k++) {
      const x = Math.round(h.x + d * k), on = (y) => b[y * w + x - 1] || b[y * w + x] || b[y * w + x + 1];
      const part = (a, z) => { let n = 0, m = 0; for (let q = Math.round(a * sp); q <= z * sp; q++) { m++; if (on(Math.round(h.y - d * q))) n++; } return n / m; };
      const f = part(0.3, 2.5);
      if (f < 0.62 || part(1.7, 2.5) < 0.5 || part(0.9, 1.7) < 0.5 || part(-1.6, -0.7) > 0.35) continue;
      if (!best || f > best.f) best = { f, d, x };
    }
  });
  if (!best) return;
  let q = sp * 2.5; const y = (v) => Math.round(h.y - best.d * v);
  for (let v = q; v < sp * 3.8; v++) if (b[y(v) * w + best.x - 1] || b[y(v) * w + best.x] || b[y(v) * w + best.x + 1]) q = v; else if (v - q > sp * 0.3) break;
  const v = { x: best.x, y0: best.d > 0 ? y(q) : Math.round(h.y), y1: best.d > 0 ? Math.round(h.y) : y(q), wd: 3, broken: true };
  if (crossTip(cl, v.x, best.d > 0 ? v.y0 : v.y1, sp)) return;
  if (best.d > 0) h.up = v; else h.dn = v;
}

// Plica de cada cabeza: hacia arriba sale del borde derecho y acaba arriba; hacia abajo, del izquierdo y acaba abajo.
export function attachStems(heads, verts, staves, cl, bin) {
  const inkC = cl && true ? integral(cl) : null;
  heads.forEach((h) => {
    const sp = staves[h.staff].sp;
    // El borde de dos redondas apiladas también es un trazo vertical: si en la otra punta hay otra cabeza hueca pegada
    // a ese trazo, no es plica (una plica de verdad sigue más allá de la última cabeza del acorde).
    const edge = (v, top) => h.kind === 'hueca' && heads.some((g) => g !== h && g.staff === h.staff && g.kind === 'hueca' && Math.abs(Math.abs(g.x - v.x) - sp * 0.6) < sp * 0.4 && (top ? g.y - v.y0 : v.y1 - g.y) > 0 && (top ? g.y - v.y0 : v.y1 - g.y) < sp * 0.8);
    const up = verts.filter((v) => v.x - h.x > sp * 0.25 && v.x - h.x < sp * 1.0 && Math.abs(v.y1 - h.y) < sp * 1.0 && h.y - v.y0 > sp * 1.5 && !edge(v, true));
    const dn = verts.filter((v) => h.x - v.x > sp * 0.25 && h.x - v.x < sp * 1.0 && Math.abs(v.y0 - h.y) < sp * 1.0 && v.y1 - h.y > sp * 1.5 && !edge(v, false));
    h.up = up.sort((a, b) => Math.abs(a.y1 - h.y) - Math.abs(b.y1 - h.y))[0] || null;
    h.dn = dn.sort((a, b) => Math.abs(a.y0 - h.y) - Math.abs(b.y0 - h.y))[0] || null;
  });
  if (cl) heads.forEach((h) => { if (h.kind === 'hueca' && !h.up && !h.dn && h.ring >= 0.88) brokenStem(h, heads, staves, cl, bin); });
  // Dos cabezas en el extremo de la misma plica: es de la que lo toca; la otra, a más de medio espacio, no (en dos
  // voces, la negra de abajo quedaba en la plica de las blancas de arriba).
  heads.forEach((h) => {
    const sp = staves[h.staff].sp;
    ['up', 'dn'].forEach((k) => {
      const v = h[k];
      if (!v) return;
      const end = k === 'up' ? v.y1 : v.y0, d = Math.abs(end - h.y);
      const g = d > sp * 0.6 && heads.find((q) => q !== h && q[k] === v && Math.abs(end - q.y) < d - sp * 0.3);
      if (!g) return;
      // (dos voces en la misma columna: la de arriba lleva la plica que sube y la de abajo, la que baja, aunque la punta de
      // esta suba hasta tocar la cabeza de arriba)
      const other = k === 'up' ? 'dn' : 'up';
      if (h.kind === 'hueca' && g.kind === 'hueca' && !h[other] && g[other] && Math.abs(g.x - h.x) < sp * 0.5 && (k === 'dn' ? h.y > g.y : h.y < g.y)) { g[k] = null; return; }
      h[k] = null;
    });
  });
  // La negra de la voz de abajo bajo un acorde de blancas de la de arriba (plica arriba): su plica baja pasa por detrás de
  // las blancas y su punta toca la de arriba del acorde, que se la quedaba. La negra se queda la plica; la blanca, su acorde.
  heads.forEach((F) => {
    if (F.up || F.dn || F.kind !== 'llena') return;
    const sp = staves[F.staff].sp;
    const H = heads.find((o) => o !== F && o.staff === F.staff && o.kind === 'hueca' && o.dn && !o.up && o.y < F.y - sp * 0.5 && F.x - o.dn.x > sp * 0.25 && F.x - o.dn.x < sp * 1.0 && o.dn.y1 - F.y > sp * 1.5);
    if (!H) return;
    const U = heads.find((o) => o !== H && o.staff === F.staff && o.kind === 'hueca' && o.up && H.y > o.up.y0 && H.y < o.up.y1 + sp * 0.3 && o.up.x - H.x > sp * 0.25 && o.up.x - H.x < sp * 1.0);
    if (!U) return;
    F.dn = H.dn; F.dn.y0 = Math.max(F.dn.y0, F.y - sp * 0.3); H.dn = null; H.up = U.up; H.chord = true; // (la plica empieza en la negra)
  });
  // Una cabeza hueca sin plica (redonda) solo vale dentro del pentagrama o en sus líneas adicionales cercanas:
  // así se descartan las letras de la canción («o», «a»…), que quedan debajo.
  // Una plica tiene la nota en un extremo y la barra o el corchete en el otro: lo que aparezca en la punta
  // de una plica que ya tiene nota en su base no es una nota (es el extremo de la barra).
  // Si en la base hay en realidad una barra de corchea (la esquina gruesa donde la barra toca la plica parece una
  // cabeza: tinta horizontal mucho más larga que una cabeza) y arriba una cabeza de verdad, la falsa es la de la barra.
  const hrun = (h) => {
    if (!cl) return 0;
    const sp = staves[h.staff].sp, { w, b } = cl; let best = 0;
    for (let y = Math.round(h.y - sp * 0.2); y <= Math.round(h.y + sp * 0.2); y++) {
      let a = Math.round(h.x), z = a; if (!b[y * w + a]) continue;
      while (a > 0 && b[y * w + a - 1]) a--; while (z < w - 1 && b[y * w + z + 1]) z++;
      best = Math.max(best, (z - a + 1) / sp);
    }
    return best;
  };
  // Acordes: las cabezas de más del acorde están a lo largo de la misma plica, no en su extremo; se unen a la plica de la
  // cabeza vecina (misma columna) si quedan dentro de ella. No las esquinas de barra (tinta horizontal larga).
  heads.forEach((h) => {
    if (h.up || h.dn || h.kind !== 'hueca') return; // solo blancas: con negras, unirlas empeoraba otras obras
    const sp = staves[h.staff].sp;
    if (sp < 14) return; // escaneos de muy poca resolución: puntos y ligaduras parecen cabezas
    const g = heads.find((o) => o !== h && !o.chord && o.staff === h.staff && (o.up || o.dn) && Math.abs(o.x - h.x) < sp * 0.5 && o.kind === h.kind);
    if (!g) return;
    const v = g.up || g.dn;
    // (hacia donde va la plica y a menos de una octava: las letras de la canción, debajo, no son del acorde)
    const side = g.up ? g.y - h.y : h.y - g.y;
    if (h.step < -9 || h.step > 11 || g.step < -8 || g.step > 15) return; // (encima no hay letra: valen las de líneas adicionales) // dentro del pentagrama o casi (no la letra); la de la plica puede ir en sus líneas adicionales
    const tip = g.up ? v.y0 : v.y1;
    if (Math.abs(h.y - tip) < sp * 1.5) return; // en la punta de la plica: la plica sigue más allá de la última nota de un acorde
    if (side > sp * 0.3 && side < sp * 3.7 && h.y >= v.y0 - sp * 0.5 && h.y <= v.y1 + sp * 0.5 && hrun(h) < 2) { if (g.up) h.up = v; else h.dn = v; h.chord = true; }
  });
  // Segunda dentro de un acorde: la nota de al lado va al otro lado de la plica (a la derecha si la plica sube, a la
  // izquierda si baja), pegada a ella y a un paso de altura de una nota del acorde.
  heads.forEach((h) => {
    if (h.up || h.dn) return;
    const sp = staves[h.staff].sp;
    heads.some((g) => {
      if (g === h || g.staff !== h.staff || g.kind !== h.kind || Math.abs(g.step - h.step) !== 1 || g.chord2) return false;
      if (g.dn && !g.up && g.x - h.x > sp * 0.8 && g.x - h.x < sp * 1.6 && g.dn.x - h.x > sp * 0.25 && g.dn.x - h.x < sp * 1.0) { h.dn = g.dn; h.chord = h.chord2 = true; return true; }
      if (g.up && !g.dn && h.x - g.x > sp * 0.8 && h.x - g.x < sp * 1.6 && h.x - g.up.x > sp * 0.25 && h.x - g.up.x < sp * 1.0) { h.up = g.up; h.chord = h.chord2 = true; return true; }
      return false;
    });
  });
  const base = new Map();
  heads.forEach((h) => { if (h.up) { if (!base.has(h.up)) base.set(h.up, []); base.get(h.up).push(h); } });
  heads.forEach((h) => {
    if (!h.dn || !base.has(h.dn)) return;
    const others = base.get(h.dn);
    if (hrun(h) < 2 && others.every((o) => hrun(o) > 2.2)) others.forEach((o) => { o.fake = true; });
    else h.fake = true;
  });
  const tips = [];
  heads.forEach((h) => { if (h.up) tips.push({ x: h.up.x, y: h.up.y0, sp: staves[h.staff].sp }); });
  heads.forEach((h) => { if (!h.up && !h.dn && tips.some((t) => Math.abs(t.x - h.x) < t.sp * 1.1 && Math.abs(t.y - h.y) < t.sp * 0.8)) h.fake = true; });
  if (true) {
    const tips2 = [];
    heads.forEach((h) => { const v = h.up || h.dn; if (v) tips2.push({ x: v.x, y: h.up ? v.y0 : v.y1, d: h.up ? 1 : -1, sp: staves[h.staff].sp, far: Math.abs(h.y - (h.up ? v.y0 : v.y1)) }); });
    heads.forEach((h) => { if (h.kind === 'hueca' && !h.up && !h.dn && tips2.some((t) => h.x - t.x > 0 && h.x - t.x < t.sp * 1.3 && (h.y - t.y) * t.d > -t.sp * 0.3 && (h.y - t.y) * t.d < Math.max(t.sp * 2.4, t.far - t.sp * 0.9))) h.fake = true; }); // la cola del corchete se curva hasta cerca de la cabeza en plicas cortas
  }
  // Redonda (hueca sin plica): por encima y por debajo, blanco (anillo exterior); un silencio de negra o una letra es más alto.
  if (inkC) heads.forEach((h) => {
    if (h.kind !== 'hueca' || h.up || h.dn) return;
    const sp = staves[h.staff].sp, a = inkC(h.x - sp * 0.3, h.y - sp * 1.05, h.x + sp * 0.3, h.y - sp * 0.62), b = inkC(h.x - sp * 0.3, h.y + sp * 0.62, h.x + sp * 0.3, h.y + sp * 1.05);
    // (salvo un punto suelto: el del calderón encima de la redonda, o un picado)
    const dot = (y0, y1) => {
      let bx = -1, by = -1;
      for (let y = Math.round(y0); y <= y1 && bx < 0; y++) for (let x = Math.round(h.x - sp * 0.3); x <= h.x + sp * 0.3; x++) if (cl.b[y * cl.w + x]) { bx = x; by = y; break; }
      if (bx < 0) return true;
      let u = by, d = by, l = bx, r = bx;
      while (u > 0 && cl.b[(u - 1) * cl.w + bx]) u--; while (cl.b[(d + 1) * cl.w + bx]) d++;
      const my = Math.round((u + d) / 2); while (l > 0 && cl.b[my * cl.w + l - 1]) l--; while (cl.b[my * cl.w + r + 1]) r++;
      const cx = Math.round((l + r) / 2); u = my; d = my; while (u > 0 && cl.b[(u - 1) * cl.w + cx]) u--; while (cl.b[(d + 1) * cl.w + cx]) d++;
      if (!(d - u < sp * 0.8 && r - l < sp * 0.8 && h.y - d > sp * 0.45)) return false;
      // y encima, el arco del calderón: un trazo horizontal de casi un espacio o más.
      for (let y = Math.round(u - sp * 1.4); y < u - 1; y++) { let run = 0; for (let x = Math.round(h.x - sp * 1.3); x <= h.x + sp * 1.3; x++) { if (cl.b[y * cl.w + x]) { if (++run > sp * 0.9) return true; } else run = 0; } }
      return false; 
    };
    const pile = (d) => h.ring >= 0.88 && heads.some((g) => g !== h && g.staff === h.staff && g.kind === 'hueca' && g.ring >= 0.88 && Math.abs(g.x - h.x) < sp * 0.4 && g.step === h.step + 2 * d) && !fakeHole(h, heads, staves, bin || cl); // (otra hueca pegada encima o debajo: un acorde)
    if ((a > 0.2 && !pile(-1) && !(cl && dot(h.y - sp * 1.05, h.y - sp * 0.62))) || (b > 0.2 && !pile(1))) h.fake = true;
  });
  // Arco del calderón (grueso en el centro): parece una negra sin plica, pero sus puntas bajan a los dos lados y
  // debajo del centro queda blanco hasta el punto.
  if (inkC) heads.forEach((h) => {
    if (h.kind !== 'llena' || h.up || h.dn) return;
    const sp = staves[h.staff].sp, box = (x0, y0, x1, y1) => inkC(h.x + x0 * sp, h.y + y0 * sp, h.x + x1 * sp, h.y + y1 * sp);
    const L = box(-1.6, 0.3, -0.6, 0.75), R = box(0.6, 0.3, 1.6, 0.75), U = box(-0.2, 0.45, 0.2, 0.7);
    if (L > 0.08 && R > 0.08 && U < 0.05) h.fake = true;
  });
  // Rectángulo plano (silencio de redonda o de blanca), no óvalo: no es cabeza.
  if (cl) { const I = integral(cl); heads.forEach((h) => {
    if (h.up || h.dn || h.kind !== 'llena') return;
    const sp = staves[h.staff].sp, q = (dx, dy) => I(h.x + dx - sp * 0.1, h.y + dy - sp * 0.07, h.x + dx + sp * 0.1, h.y + dy + sp * 0.07);
    // Plano: nada a 0,42 espacios por encima ni por debajo del centro (una cabeza mide casi un espacio de alto) y ancho lleno.
    // Tramo vertical de tinta en el centro y a los lados: en un rectángulo miden lo mismo y poco (≤ 0,75 espacios); en un óvalo los lados son más cortos.
    const vr = (x) => { x = Math.round(x); let y = Math.round(h.y); if (!cl.b[y * cl.w + x]) return 0; let a = y, z = y; while (cl.b[(a - 1) * cl.w + x]) a--; while (cl.b[(z + 1) * cl.w + x]) z++; return z - a + 1; };
    const c0 = vr(h.x), l0 = vr(h.x - sp * 0.4), r0 = vr(h.x + sp * 0.4);
    if (c0 > 1 && c0 <= sp * 0.75 && Math.abs(l0 - c0) <= 1 && Math.abs(r0 - c0) <= 1) h.fake = true;
  }); }
  // Una barra larga anula la cabeza sin plica que se le solapa (tinta horizontal seguida mucho más ancha que una cabeza).
  if (cl && true) heads.forEach((h) => {
    if (h.up || h.dn || h.fake) return;
    const sp = staves[h.staff].sp, { w, b } = cl;
    for (let y = Math.round(h.y - sp * 0.2); y <= Math.round(h.y + sp * 0.2); y++) {
      let a = Math.round(h.x), z = a; if (!b[y * w + a]) continue;
      while (a > 0 && b[y * w + a - 1]) a--; while (z < w - 1 && b[y * w + z + 1]) z++;
      // Larga, o corta pero de plica a plica (barra de semicorchea entre dos notas cercanas).
      const stemAt = (x) => verts.some((v) => Math.abs(v.x - x) < sp * 0.35 && v.y0 <= y + 2 && v.y1 >= y - 2);
      if (z - a > sp * 2.6 || (z - a > sp * 1.2 && stemAt(a) && stemAt(z))) { h.fake = true; return; }
    }
  });
  // Hueca sin plica pegada a otra nota con plica a la misma altura: es un trozo de esa nota (o de su barra), no otra.
  heads.forEach((h) => { if (h.kind === 'hueca' && !h.up && !h.dn && heads.some((g) => g !== h && !g.fake && g.staff === h.staff && (g.up || g.dn) && (g.step === h.step ? Math.abs(g.x - h.x) < staves[h.staff].sp * 1.1 : Math.abs(g.step - h.step) === 1 && g.kind === 'llena' && h.x > g.x && h.x - g.x < staves[h.staff].sp * 1.2))) h.fake = true; }); // (a un paso y a la derecha: la punta del corchete que baja hasta la cabeza)
  // Negra y blanca en la misma plica no puede ser: la blanca que queda hacia la punta (más allá de la negra) es la
  // banderilla de la corchea, que al curvarse junto a la plica deja un hueco cerrado (plicas hacia abajo).
  heads.forEach((h) => {
    const v = h.up || h.dn;
    if (h.kind !== 'hueca' || h.fake || !v) return;
    const tip = h.dn === v ? v.y1 : v.y0, mates = heads.filter((g) => g !== h && !g.fake && g.kind === 'llena' && (g.up === v || g.dn === v));
    if (mates.length && mates.every((g) => Math.abs(g.y - tip) > Math.abs(h.y - tip))) h.fake = true;
  });
  // Plicas cruzadas en la misma columna: una nota con la plica hacia abajo que pasa por otra de más abajo cuya
  // «plica» sube a su lado. Dos voces nunca se ponen así: lo de abajo es la banderilla de la corchea (su parte
  // derecha, casi vertical, parece una plica y la curva, una cabeza).
  heads.forEach((h) => {
    if (!h.up || h.dn || h.fake) return;
    const sp = staves[h.staff].sp;
    if (heads.some((g) => g !== h && !g.fake && g.staff === h.staff && g.dn && !g.up && Math.abs(g.x - h.x) < sp * 0.5 && g.y < h.y - sp * 0.5 && g.dn.y1 > h.y)) h.fake = true;
  });
  heads = heads.filter((h) => !h.fake);
  // Sin plica, solo dentro del pentagrama o en sus líneas adicionales cercanas (la letra de la canción queda fuera).
  // (una redonda puede ir lejos, sobre sus líneas adicionales: se comprueban después)
  // (la blanca leída sobre su línea adicional solo vale con plica: sin ella, en un escaneo flojo, puede ser otra cosa)
  return heads.filter((h) => h.up || h.dn || (!h.ledger && ((h.step >= -3 && h.step <= 11) || (h.kind === 'hueca' && h.step >= -6 && h.step <= 14))));
}

// Formas sueltas (componentes conectados) de la imagen limpia.
export function components(cl) {
  const { w, h, b } = cl, lab = new Int32Array(w * h), comps = [], stack = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!b[i] || lab[i]) continue;
    const id = comps.length + 1, c = { id, x0: w, y0: h, x1: 0, y1: 0, n: 0 };
    let sp = 0; stack[sp++] = i; lab[i] = id;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p - x) / w;
      c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx; if (b[q] && !lab[q]) { lab[q] = id; stack[sp++] = q; }
      }
    }
    comps.push(c);
  }
  return { lab, comps };
}

// Cabecera de un pentagrama: clave, armadura y compás. Devuelve {clef, key, end}.
export function staffHeader(cl, cc, s) {
  const { w, b } = cl, sp = s.sp, top = s.lineY(0, s.x0 + sp * 2), bot = s.lineY(4, s.x0 + sp * 2);
  const near = cc.comps.filter((c) => c.x1 > s.x0 && c.x0 < s.x0 + sp * 16 && c.y1 > top - sp * 3 && c.y0 < bot + sp * 3 && c.n > sp * 0.6)
    .sort((a, b) => a.x0 - b.x0);
  // Clave: la primera forma alta (más de 3 espacios) al principio.
  const clefC = near.find((c) => c.x0 < s.x0 + sp * 4 && c.y1 - c.y0 > sp * 2.8);
  let clef = 'G', end = s.x0 + sp * 3;
  if (clefC) {
    const up = (top - clefC.y0) / sp, down = (clefC.y1 - bot) / sp;
    clef = up > 0.8 && down > 0.4 ? 'G' : up < 0.8 && down < -0.3 ? 'F' : 'C';
    // Clave de sol con un 8 pequeño debajo: tenor.
    if (clef === 'G' && near.some((c) => c !== clefC && c.y0 > bot + sp * 0.3 && c.x0 < clefC.x1 && c.x1 > clefC.x0 && c.y1 - c.y0 < sp * 1.6)) clef = 'G8';
    end = clefC.x1;
  }
  // Armadura: formas de 1,8–3,5 espacios de alto, estrechas y seguidas tras la clave. Sostenido = dos trazos verticales.
  const strokes = (c) => {
    let cols = 0, prev = false;
    for (let x = c.x0; x <= c.x1; x++) {
      let best = 0, run = 0;
      for (let y = c.y0; y <= c.y1; y++) { if (b[y * w + x] && cc.lab[y * w + x] === c.id) { run++; best = Math.max(best, run); } else run = 0; }
      const long = best > (c.y1 - c.y0) * 0.65;
      if (long && !prev) cols++;
      prev = long;
    }
    return cols;
  };
  let key = 0;
  for (const c of near) {
    if (c === clefC || c.x0 < end - 1) continue;
    const hgt = (c.y1 - c.y0) / sp, wid = (c.x1 - c.x0) / sp;
    if (c.x0 - end > sp * 1.6) break;
    if (hgt > 1.6 && hgt < 3.6 && wid < 1.3) { const k = strokes(c); key += k >= 2 ? 1 : -1; end = c.x1; continue; }
    break;
  }
  if (key && Math.abs(key) > 7) key = 0;
  // Compás: dos formas apiladas (mitad de arriba y mitad de abajo del pentagrama) justo después.
  const rest = near.filter((c) => c.x0 >= end - 1 && c.x0 - end < sp * 2.5);
  const upper = rest.find((c) => c.y0 > top - sp * 0.4 && c.y1 < (top + bot) / 2 + sp * 0.4 && c.y1 - c.y0 > sp * 1.2);
  const lower = upper && rest.find((c) => c !== upper && c.y0 > (top + bot) / 2 - sp * 0.4 && c.y1 < bot + sp * 0.4 && c.x0 < upper.x1 && c.x1 > upper.x0);
  if (upper && lower) end = Math.max(upper.x1, lower.x1, ...rest.filter((c) => c.x0 < Math.max(upper.x1, lower.x1)).map((c) => c.x1));
  return { clef, key: Math.sign(key) * Math.min(7, Math.abs(key)), end, time: !!(upper && lower) };
}

// Cabecera por columnas (más robusta que por formas: al quitar las líneas, claves y armaduras se rompen).
// firstHead: x de la primera cabeza de nota del pentagrama (la armadura acaba antes).
export function staffHeader2(cl, s, firstHead, prev, next, cc) {
  const { w, h, b } = cl, sp = s.sp, X1 = Math.min(w - 1, Math.round(Math.min(s.x0 + sp * 20, firstHead || 1e9)));
  const inkAt = (x, y) => x >= 0 && y >= 0 && x < w && y < h && b[y * w + x];
  const colInfo = (x) => { const a = Math.round(s.lineY(0, x) - sp * 4), z = Math.round(s.lineY(4, x) + sp * 4); let n = 0, run = 0, best = 0; for (let y = a; y <= z; y++) { if (inkAt(x, y)) { n++; run++; best = Math.max(best, run); } else run = 0; } return { n, best }; };
  // Corchete del sistema: atraviesa el hueco entre pentagramas (una clave nunca llega a su mitad).
  // Se mira el hueco de abajo y el de arriba (el último pentagrama de un grupo solo tiene la línea por arriba),
  // con cortes por el escaneo: basta con tinta en una franja alrededor de la mitad del hueco.
  const gaps = (xx) => [next ? (s.lineY(4, xx) + next.lineY(0, xx)) / 2 : null, prev ? (prev.lineY(4, xx) + s.lineY(0, xx)) / 2 : null].filter((g) => g !== null);
  const bracket = (xx) => gaps(xx).some((g) => { let n = 0; for (let d = -Math.round(sp * 0.8); d <= Math.round(sp * 0.8); d++) if (inkAt(xx, Math.round(g + d)) || inkAt(xx + 1, Math.round(g + d))) n++; return n > sp * 0.6; });
  let x = Math.max(0, Math.round(s.x0 + 2));
  const few = Math.max(2, Math.round(sp * 0.3)); // unas pocas motas (restos de líneas) no son tinta
  // Se saltan el corchete y la línea del sistema (columnas con un trazo vertical largo) y sus restos.
  const nearBracket = (xx) => bracket(xx) || bracket(xx - 1) || bracket(xx - 2) || bracket(xx + 1) || bracket(xx + 2);
  // Llave del piano (curva: en el hueco no está en la misma columna) y líneas de sistema: forma de más de 10 espacios de alto.
  const tallAt = (xx) => { if (!cc) return false; const a = Math.round(s.lineY(0, xx) - sp * 1.2), z = Math.round(s.lineY(4, xx) + sp * 1.2); for (let y = a; y <= z; y += 2) { const l = inkAt(xx, y) ? cc.lab[y * w + xx] : 0; if (l) { const c = cc.comps[l - 1]; if (c.y1 - c.y0 > sp * 10 && c.x1 - c.x0 < sp * 2.5) return true; } } return false; };
  // Toda clave tiene tinta dentro del pentagrama en su borde izquierdo (la panza de la de sol, la bola de la de fa);
  // el gancho del corchete queda por encima o por debajo.
  const inner = (xx) => { let n = 0; for (let y = Math.round(s.lineY(0, xx) + sp * 0.6); y <= Math.round(s.lineY(4, xx) - sp * 0.6); y++) if (inkAt(xx, y)) n++; return n > few; };
  const startOk = (xx) => { const c = colInfo(xx); return c.n > few && c.best >= sp * 0.5 && c.best < sp * 7.5 && !nearBracket(xx) && !tallAt(xx) && inner(xx); };
  while (x < X1 && !startOk(x)) x++;
  // Un corchete o la línea del sistema poco más a la derecha: lo de antes era el nombre de la voz («I II»), no la clave.
  for (let xx = x + 1; xx < Math.min(X1, x + sp * 2.5); xx++) if (tallAt(xx)) { x = xx + 1; while (x < X1 && !startOk(x)) x++; xx = x; }
  const cs = x;
  // Clave: hasta el primer hueco vertical de la zona del pentagrama tras al menos 1,5 espacios.
  let gap = 0;
  for (; x < X1; x++) {
    const a = Math.round(s.lineY(0, x) - sp), z = Math.round(s.lineY(4, x) + sp); let n = 0;
    for (let y = a; y <= z; y++) if (inkAt(x, y)) n++;
    if (n <= few) { if (++gap > sp * 0.25 && x - cs > sp * 1.5) break; } else gap = 0;
    if (x - cs > sp * 3.6) break; // una clave no mide más de unos 3,5 espacios de ancho
  }
  let ce = x;
  const top = s.lineY(0, cs), bot = s.lineY(4, cs);
  const rowInk = (y) => { let n = 0; for (let xx = cs; xx <= ce; xx++) if (!bracket(xx) && inkAt(xx, y)) n++; return n > 1; };
  // Altura: tinta pegada al pentagrama (se toleran huecos de 2 px), sin textos sueltos de encima o debajo.
  // Dentro del pentagrama: primera y última fila con tinta (la clave de fa no llega abajo).
  let lo = -1, hi = -1, miss = 0;
  for (let y = Math.round(top - 2); y <= Math.round(bot + 2); y++) if (rowInk(y)) { if (lo < 0) lo = y; hi = y; }
  if (lo < 0) { lo = Math.round(top); hi = Math.round(bot); }
  // Fuera: se sigue mientras la tinta continúa pegada.
  if (lo <= top + 2) for (let y = lo - 1; y > top - sp * 4; y--) { if (rowInk(y)) { lo = y; miss = 0; } else if (++miss > 2) break; }
  miss = 0;
  if (hi >= bot - 2) for (let y = hi + 1; y < bot + sp * 4; y++) { if (rowInk(y)) { hi = y; miss = 0; } else if (++miss > 2) break; }
  let eightCC = false;
  if (cc) {
    const inStaff = (c) => c.y1 >= top - 1 && c.y0 <= bot + 1;
    const mine = cc.comps.filter((c) => c.n > few * 2 && inStaff(c) && (c.x0 + c.x1) / 2 >= cs - 1 && (c.x0 + c.x1) / 2 <= ce + 1 && (c.y1 - c.y0 < sp * 9 || (c.y1 - c.y0 < sp * 9.6 && c.x1 - c.x0 > sp * 1.5))); // un trozo de corchete es estrecho
    if (mine.length) {
      lo = Math.min(...mine.map((c) => c.y0)); hi = Math.max(...mine.map((c) => c.y1));
      const cx0 = Math.min(...mine.map((c) => c.x0)), cx1 = Math.max(...mine.map((c) => c.x1));
      // La bola de la cola de la clave de sol, cortada al borrar la última línea: empieza pegada al pentagrama.
      cc.comps.forEach((c) => { if (c.n > few * 2 && !inStaff(c) && c.y0 > bot && c.y0 - bot < sp * 0.6 && c.y1 - bot < sp * 2.2 && (c.x0 + c.x1) / 2 > cx0 && (c.x0 + c.x1) / 2 < cx1) hi = Math.max(hi, c.y1); });
      // El 8 del tenor: forma pequeña aparte, centrada bajo la clave y muy cerca.
      eightCC = cc.comps.some((c) => c.n > few * 3 && c.x1 - c.x0 > sp * 0.4 && !inStaff(c) && c.y0 > hi && c.y0 - hi < sp * 0.9 && c.y1 - c.y0 < sp * 1.6 && c.y1 - c.y0 > sp * 0.5 && (c.x0 + c.x1) / 2 > cx0 && (c.x0 + c.x1) / 2 < cx1);
    }
  }
  const up = (top - lo) / sp, down = (hi - bot) / sp;
  // Ocho pequeño debajo de una clave de sol (tenor): tinta suelta poco más abajo.
  // El 8 es pequeño y está centrado justo debajo de la clave.
  const mid = (cs + ce) / 2;
  let inBox = 0, outBox = 0;
  for (let y = Math.round(hi + 2); y < hi + sp * 1.4; y++) for (let xx = cs; xx <= ce; xx++) if (!bracket(xx) && inkAt(xx, y)) { if (Math.abs(xx - mid) < sp * 0.7) inBox++; else outBox++; }
  const eight = inBox > sp * sp * 0.25 && outBox < inBox * 0.3;
  // Si el 8 va pegado a la bola de la clave, la clave baja mucho más (una de sol normal llega a 1,1–1,8 espacios bajo el pentagrama).
  let clef = up > 0.7 ? ((cc ? eightCC : eight) || down > 2.3 ? 'G8' : 'G') : down < -0.45 ? 'F' : 'C';
  // Clave de fa antigua (la cola baja casi hasta la última línea): por la altura parece de do, pero casi toda su tinta
  // queda por encima de la línea del centro; la de do es simétrica respecto a ella.
  let half = 0, dots = 0;
  if (clef === 'C') {
    let hiInk = 0, loInk = 0;
    for (let xx = cs; xx <= ce; xx++) {
      if (bracket(xx)) continue;
      const t = s.lineY(0, xx), m = s.lineY(2, xx), bt = s.lineY(4, xx);
      for (let y = Math.round(t - sp * 0.5); y <= Math.round(bt + sp * 0.5); y++) if (inkAt(xx, y)) { if (y < m - 1) hiInk++; else if (y > m + 1) loInk++; }
    }
    half = hiInk / Math.max(1, loInk);
    // Los dos puntos de la de fa: columnas con tinta solo junto a los espacios de arriba (a los lados de la línea del fa).
    const yA = top + sp * 0.5, yB = top + sp * 1.5;
    for (let xx = Math.round(cs + sp * 1.2); xx < ce + sp * 1.3 && xx < X1; xx++) {
      let a = 0, b2 = 0, out = 0;
      for (let y = Math.round(top - sp * 0.3); y <= Math.round(bot + sp * 0.3); y++) if (inkAt(xx, y)) { if (Math.abs(y - yA) < sp * 0.35) a++; else if (Math.abs(y - yB) < sp * 0.35) b2++; else out++; }
      if (a > 1 && b2 > 1 && out < a + b2) dots++; // (una alteración de la armadura puede tocar la misma columna)
    }
    if (half > 1.3 && (dots > 0 || down < -0.1)) clef = 'F';
  }
  // Los dos puntos de la clave de fa (a los lados de la línea del fa) son de la clave, no un sostenido de la armadura.
  if (clef === 'F') {
    const yA = top + sp * 0.5, yB = top + sp * 1.5;
    let last = -1;
    for (let xx = ce; xx < ce + sp * 1.3 && xx < X1; xx++) {
      let inDot = 0, out = 0;
      for (let y = Math.round(top - sp * 0.3); y <= Math.round(bot + sp * 0.3); y++) if (inkAt(xx, y)) { if (Math.abs(y - yA) < sp * 0.4 || Math.abs(y - yB) < sp * 0.4) inDot++; else out++; }
      if (out > few) break;
      if (inDot) last = xx;
    }
    if (last >= 0) ce = last + 1;
  }
  // Armadura: trazos verticales de 1,2–3,3 espacios centrados en el pentagrama, entre la clave y la primera nota.
  const strokes = [];
  let inS = false, empty = 0;
  for (x = ce; x < X1; x++) {
    const t = s.lineY(0, x), bt = s.lineY(4, x);
    let run = 0, best = 0, bLo = 0, bHi = 0, y0 = 0, n = 0;
    for (let y = Math.round(t - sp * 1.5); y <= Math.round(bt + sp * 1.5); y++) { if (inkAt(x, y)) { n++; if (!run) y0 = y; run++; if (run > best) { best = run; bLo = y0; bHi = y; } } else run = 0; }
    if (n <= few) { if (++empty > sp * 1.4 && strokes.length) break; inS = false; continue; }
    empty = 0;
    const ok = best > sp * 1.2 && best < sp * 3.3;
    if (ok && !inS) strokes.push({ x, lo: bLo, hi: bHi });
    inS = ok;
  }
  let key = 0;
  if (strokes.length) {
    const f = strokes[0], center = ((f.lo + f.hi) / 2 - top) / (sp / 2);
    const flat = clef === 'F' ? center > 3.4 : clef === 'C' ? center > 2.4 : center > 1.5;
    key = flat ? -strokes.length : Math.round(strokes.length / 2);
    if (Math.abs(key) > 7) key = 0;
  }
  return { clef, key, end: strokes.length ? strokes[strokes.length - 1].x + sp : ce, up: +up.toFixed(1), down: +down.toFixed(1), half: +half.toFixed(2), dots, strokes: strokes.length, dbg: { cs, ce, lo, hi, strokes } };
}

// Armadura por patrón: se prueba cada posibilidad (0–7 sostenidos o bemoles) y se mira si hay tinta justo donde
// irían, en su orden fijo, y no después. Pasos: medios espacios desde la línea de arriba.
const KEYPOS = {
  G: { sharp: [0, 3, -1, 2, 5, 1, 4], flat: [4, 1, 5, 2, 6, 3, 7] },
  F: { sharp: [2, 5, 1, 4, 7, 3, 6], flat: [6, 3, 7, 4, 8, 5, 9] },
  C: { sharp: [1, 4, 0, 3, 6, 2, 5], flat: [5, 2, 6, 3, 7, 4, 8] },
};
export function keyByPattern(cl, s, clef, from, to) {
  const ink = integral(cl), sp = s.sp, P = KEYPOS[clef === 'G8' ? 'G' : clef] || KEYPOS.G;
  const box0 = (x, step, flat) => { const y = s.lineY(0, x) + step * sp / 2; return flat ? ink(x - sp * 0.3, y - sp * 1.5, x + sp * 0.35, y + sp * 0.45) : ink(x - sp * 0.35, y - sp * 1.0, x + sp * 0.35, y + sp * 1.0); };
  // Una alteración es tinta en su sitio, sin tinta medio pentagrama más arriba ni más abajo (las cifras del compás o una plica llenan toda la altura).
  const box = (x, step, flat) => box0(x, step, flat) - 0.8 * Math.max(box0(x, step - 4, flat), box0(x, step + 4, flat));
  let best = { key: 0, score: 0.08 };
  for (const type of ['sharp', 'flat']) {
    for (let d = sp * 0.5; d <= sp * 1.4; d += sp * 0.08) {
      for (let x0 = from + sp * 0.3; x0 <= from + sp * 1.2; x0 += sp * 0.15) {
        let sum = 0;
        for (let n = 1; n <= 7; n++) {
          const x = x0 + (n - 1) * d;
          if (x > to) break;
          const v = box(x, P[type][n - 1], type === 'flat');
          if (v < 0.12) break; // aquí no hay alteración: la armadura acabó antes
          sum += v;
          // Después de la última, nada en todo el sitio donde podría ir la siguiente (no solo a la distancia elegida).
          let after = 0;
          for (let dd = sp * 0.5; dd <= sp * 1.4 && x + dd <= to; dd += sp * 0.15) after = Math.max(after, box(x + dd, P[type][n] !== undefined ? P[type][n] : 4, type === 'flat'));
          const score = sum / n - after * 0.6;
          if (score > best.score) best = { key: type === 'sharp' ? n : -n, score, x0, d };
        }
      }
    }
  }
  return best;
}

// Barras de corchea y corchetes: junto al extremo de la plica, a un lado, se cuentan las franjas gruesas de tinta.
// Una barra o un corchete mide unos 0,4–0,6 espacios de grueso; entre dos hay un hueco de 0,2–0,4.
// Columnas a la derecha de la plica donde se busca el corchete fino (respaldo en la imagen con líneas).
const FLAGCOLS = [0.35, 0.6, 0.85];
export function countBeams(cl, h, sp, bin, s, T, down, hy) { // hy: la cabeza del acorde más cerca de la punta
  const v = down ? h.dn : h.up || h.dn; if (!v) return 0;
  const up = !down && !!h.up, tip = up ? v.y0 : v.y1, { w, b } = cl;
  if (hy === undefined) hy = h.y;
  // ¿Barra (la tinta sigue hacia otra plica) o corchete (se acaba enseguida)? Como en Audiveris, son cosas distintas.
  if (true) {
    const beamSide = (sg) => {
      let hit = 0, tot = 0, yc = tip, thick = 0;
      for (let dx = Math.max(2, Math.round(sp * 0.15)); dx <= Math.round(sp * 2.0); dx++) { // pegada a la plica: la barra de las notas vecinas acaba antes
        const x = Math.round(v.x + sg * dx); if (x < 0 || x >= w) return false;
        tot++; let found = -1, bd = 1e9;
        for (let y = Math.round(yc - sp * 0.7); y <= Math.round(yc + sp * 0.7); y++) if (b[y * w + x] && Math.abs(y - yc) < bd) { bd = Math.abs(y - yc); found = y; }
        if (found >= 0) { hit++; yc = yc * 0.7 + found * 0.3; let t = 1; for (let y = found + 1; b[y * w + x]; y++) t++; for (let y = found - 1; b[y * w + x]; y--) t++; thick += t; }
      }
      // (y gruesa: una barra mide medio espacio de alto; la ligadura que sale de la punta de la plica hacia la nota de al lado
      // sigue igual de seguida, pero es una raya fina)
      return hit / tot > 0.9 && thick / Math.max(1, hit) >= sp * 0.25;
    };
    if (!beamSide(-1) && !beamSide(1)) {
      // Corchetes: lóbulos que cruzan unas columnas a la derecha de la plica (en dos, por si al borrar una línea se llevó un trozo).
      const y0 = Math.round(tip + (up ? -sp * 0.1 : sp * 0.1)), lim = Math.min(sp * 2.8, Math.abs(hy - tip) - sp * 0.65), y1 = Math.round(tip + (up ? lim : -lim)), stp = up ? 1 : -1;
      let best = 0;
      // El lóbulo de un corchete sale de la plica: unido a ella (un «3» de tresillo o un picado al lado, no) y fuera de
      // las líneas del pentagrama (un resto de línea junto a la punta tampoco es corchete).
      const joined = (x, y) => {
        const x0 = Math.round(v.x - 3), y0b = Math.round(Math.min(tip, y) - sp * 0.6), y1b = Math.round(Math.max(tip, y) + sp * 0.6), seen = new Set(), q = [[x, y]];
        while (q.length && seen.size < 4000) { const [a, c] = q.pop(), k = c * w + a; if (seen.has(k) || a < x0 || a > x || c < y0b || c > y1b || !b[k]) continue; seen.add(k); if (a <= v.x + 1) return true; q.push([a - 1, c], [a + 1, c], [a, c - 1], [a, c + 1]); }
        return false;
      };
      const onLine = (y, x) => s && [0, 1, 2, 3, 4].some((i) => Math.abs(y - s.lineY(i, x)) <= T / 2 + 1);
      for (const f of [0.35]) { // probado: una segunda columna (0,6) empeora las escaneadas reales
        const x = Math.round(v.x + sp * f); if (x >= w) continue;
        let n = 0, run = 0, at = 0;
        // (y que no siga al otro lado de la plica: un acento o una ligadura que la cruzan sí siguen)
        const xl = Math.round(v.x - sp * 0.35), left = () => { for (let k = 0; k < run; k++) { const yy = at + (up ? k : -k); if (xl >= 0 && b[yy * w + xl]) return true; } return false; };
        const end = (y) => { if (run >= Math.max(2, sp * 0.15) && !(run <= T + 2 && onLine(at + (up ? run / 2 : -run / 2), x)) && !left() && joined(x, at)) n++; };
        for (let y = y0; up ? y <= y1 : y >= y1; y += stp) { if (b[y * w + x]) { if (!run) at = y; run++; } else { end(y); run = 0; } }
        end(y1);
        best = Math.max(best, n);
      }
      // Corchete fino de pentagrama pequeño: al borrar las líneas se va casi entero. Se mira en la imagen con líneas,
      // saltando las filas de las líneas (ni cortan ni suman el tramo).
      if (!best && bin && s && sp < 36) { // (en uno grande el corchete no se borra con las líneas: lo que salga aquí es otra cosa)
        // El corchete nace en la punta de la plica: se pide en al menos dos de tres columnas y empezando cerca de la punta
        // (una ligadura de expresión o la nota vecina también cruzan alguna columna, pero no así).
        const got = [];
        for (const f of FLAGCOLS) {
          const x = Math.round(v.x + sp * f), onL = (y) => { for (let i = 0; i < 5; i++) if (Math.abs(y - s.lineY(i, x)) <= T / 2 + 0.5) return true; return false; };
          let n = 0, run = 0, first = -1;
          if (x < w) for (let y = y0; up ? y <= y1 : y >= y1; y += stp) { if (onL(y)) continue; if (bin.b[y * w + x]) { if (first < 0) first = Math.abs(y - tip); run++; } else { if (run >= 2) n++; run = 0; } }
          if (run >= 2) n++;
          if (n && first <= sp * 1.5) got.push(Math.min(n, 2));
        }
        if (got.length >= Math.min(2, FLAGCOLS.length)) best = Math.min(...got);
      }
      // Ligadura que nace junto a la punta de la plica: cruza las mismas columnas que un corchete, pero sigue curvándose
      // lejos hacia la derecha (hasta la nota siguiente); un corchete no pasa de un espacio y poco de la plica.
      if (best) {
        // (en la imagen con líneas, si la hay: al borrarlas la ligadura queda cortada donde cruza una; sin pasar por las líneas
        // del pentagrama, que llegarían lejos de todas formas)
        const B = bin ? bin.b : b, onL = (y, x) => s && [0, 1, 2, 3, 4].some((i) => Math.abs(y - s.lineY(i, x)) <= T / 2 + 1);
        const x0 = Math.round(v.x + sp * 0.3), xFar = Math.round(v.x + sp * 1.8), ya = Math.round(tip - sp * 1.6), yz = Math.round(tip + sp * 1.6), seen = new Set(), q = [];
        // (empezando del lado de la cabeza, junto a la punta: más allá de la punta puede estar la letra de la canción)
        const sa = up ? Math.round(tip - sp * 0.3) : ya, sz = up ? yz : Math.round(tip + sp * 0.3);
        for (let x = x0; x <= Math.round(v.x + sp * 0.8); x++) for (let y = sa; y <= sz; y++) if (B[y * w + x] && !onL(y, x)) q.push([x, y]); // (la ligadura puede nacer algo separada de la plica) // (la ligadura puede nacer algo separada de la plica)
        let far = false;
        while (q.length && !far && seen.size < 6000) {
          const [a, c] = q.pop(), k = c * w + a;
          if (seen.has(k) || a < x0 || c < ya || c > yz || a >= w || !B[k]) continue;
          seen.add(k); if (a >= xFar) far = true;
          if (onL(c, a)) q.push([a, c + 1], [a, c - 1]); else q.push([a + 1, c], [a - 1, c], [a, c + 1], [a, c - 1]); // (por una línea del pentagrama solo se cruza, no se avanza)
        }
        if (far) best = 0;
      }
      return Math.min(best, 4);
    }
  }
  let best = 0;
  // Se mira a la izquierda y a la derecha de la plica (las barras siguen hacia el vecino; los corchetes, a la derecha).
  for (const dx of [-sp * 0.45, sp * 0.45, sp * 0.75]) {
    const x = Math.round(v.x + dx); if (x < 0 || x >= w) continue;
    let n = 0, run = 0, y = Math.round(tip + (up ? -sp * 0.2 : sp * 0.2));
    // Sin llegar a la cabeza (en plicas cortas, su borde parecía una segunda barra).
    const reach = Math.min(sp * 2.6, Math.abs(h.y - tip) - sp * 0.6), end = Math.round(tip + (up ? reach : -reach)), step = up ? 1 : -1;
    for (; up ? y <= end : y >= end; y += step) {
      if (b[y * w + x]) run++;
      else { if (run >= sp * 0.28 && run <= sp * 1.0) n++; else if (run > sp * 1.0) n += Math.round(run / (sp * 0.7)); run = 0; }
    }
    if (run >= sp * 0.28) n++;
    best = Math.max(best, Math.min(n, 4));
  }
  return best;
}

// Puntillos y silencios: formas sueltas dentro del pentagrama que no son notas ni plicas.
export function findSmall(cl, cc, staves, heads, verts) {
  const dots = [], rests = [], cand = [];
  // Nota que parecía un silencio de negra (en ediciones antiguas, corchea de cabeza pequeña con el corchete curvado
  // hasta la plica): tiene una plica recta, fina y larga en una columna, y la cabeza en un extremo, al lado de la plica.
  const stemNote = (c, s, si) => {
    const sp = s.sp, w = cl.w, lab = cc.lab;
    let best = null;
    for (let x = c.x0; x <= c.x1; x++) {
      let run = 0, a = -1;
      for (let y = c.y0; y <= c.y1 + 1; y++) {
        if (y <= c.y1 && lab[y * w + x] === c.id) { if (!run) a = y; run++; continue; }
        if (run && (!best || run > best.len)) best = { x, y0: a, y1: y - 1, len: run };
        run = 0;
      }
    }
    if (!best || best.len < sp * 1.8) return null;
    const box = (x0, y0, x1, y1) => {
      let n = 0, sx = 0;
      for (let y = Math.max(c.y0, Math.round(y0)); y <= Math.min(c.y1, Math.round(y1)); y++) for (let x = Math.max(c.x0, Math.round(x0)); x <= Math.min(c.x1, Math.round(x1)); x++) if (lab[y * w + x] === c.id) { n++; sx += x; }
      return { n, x: n ? sx / n : 0 };
    };
    // Fina: a media plica, la tinta de esa fila no pasa de un cuarto de espacio (el zigzag del silencio es más grueso).
    const ym = Math.round((best.y0 + best.y1) / 2);
    let l = best.x, r = best.x; while (l > c.x0 && lab[ym * w + l - 1] === c.id) l--; while (r < c.x1 && lab[ym * w + r + 1] === c.id) r++;
    if (r - l + 1 > sp * 0.25) return null;
    const g = Math.max(2, Math.round(sp * 0.06)), need = sp * sp * 0.15;
    const topR = box(best.x + g, best.y0, c.x1, best.y0 + sp * 0.8), botL = box(c.x0, best.y1 - sp * 0.8, best.x - g, best.y1);
    let up, hd;
    if (topR.n >= need && topR.n >= botL.n) { up = false; hd = topR; } else if (botL.n >= need) { up = true; hd = botL; } else return null;
    const hy0 = up ? best.y1 - sp * 0.4 : best.y0 + sp * 0.4, step = Math.round((hy0 - s.lineY(0, hd.x)) / (sp / 2));
    const flag = up ? box(best.x + g, best.y0, c.x1, best.y0 + sp * 1.2) : box(best.x + g, best.y1 - sp * 1.2, c.x1, best.y1);
    const stem = { x: best.x, y0: best.y0, y1: best.y1, wd: r - l + 1 };
    const head = { staff: si, step, x: hd.x, y: s.lineY(0, hd.x) + step * sp / 2, kind: 'llena', score: 1.5, inner: 1, ring: 0.8, up: up ? stem : null, dn: up ? null : stem, beams: flag.n >= sp * sp * 0.05 ? 1 : 0 };
    return { head, stem };
  };
  const used = (c, sp) => heads.some((h) => Math.abs(h.x - (c.x0 + c.x1) / 2) < sp * 0.8 && Math.abs(h.y - (c.y0 + c.y1) / 2) < sp * 0.8) || verts.some((v) => v.x >= c.x0 - sp * 0.45 && v.x <= c.x1 + sp * 0.45 && v.y0 <= c.y1 + sp * 0.3 && v.y1 >= c.y0 - sp * 0.3); // pegado a una plica: es su corchete, no un silencio
  // Corchete de una nota, separado de su plica: pegado a su derecha (a menos de 0,9 espacios; un silencio de verdad queda
  // a 1,4 o más) y entre la punta y la cabeza.
  const flag = (c, sp) => {
    const h = heads.find((q) => [q.up, q.dn].some((v, k) => v && c.x0 - v.x > sp * 0.1 && c.x0 - v.x < sp * 0.9 && c.y0 > v.y0 - sp * 0.5 && c.y1 < v.y1 + sp * 0.5 && (k ? c.y0 > q.y + sp * 0.4 : c.y1 < q.y + sp * 0.5)));
    if (h && !h.beams && h.kind === 'llena' && (c.y1 - c.y0) > sp) h.beams = 1;
    return !!h;
  };
  const small = [];
  // Lee una pieza como puntillo; `far` (en espacios) es la distancia máxima a la nota si la página los dibuja lejos.
  const asDot = (c, si, far) => {
    const s = staves[si], sp = s.sp, cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, wd = (c.x1 - c.x0 + 1) / sp, ht = (c.y1 - c.y0 + 1) / sp;
    if (wd < 0.18 || wd > 0.72 || ht < 0.18 || ht > 1.06) return false;
    const fill = c.n / ((c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1)), step = (cy - s.lineY(0, cx)) / (sp / 2);
    // Puntillo: redondo y pequeño, a la derecha de una cabeza.
    const onLine = Math.abs(step / 2 - Math.round(step / 2)) * 2 < 0.45 && step > -1 && step < 9; // sobre una línea del pentagrama
    if (wd > 0.18 && wd < 0.6 && ht > 0.18 && ht < 0.6 && fill > 0.45 && wd / ht < 1.6 && ht / wd < 1.6 && !onLine) {
      const h = heads.find((q) => q.staff === si && cx - q.x > sp * 0.6 && cx - q.x < sp * (far || 2.2) && Math.abs(cy - q.y) < sp * 0.75);
      if (h) dots.push({ staff: si, x: cx, y: cy, head: h }); else if (!far) cand.push({ staff: si, x: cx, y: cy, sp });
      return true;
    }
    // Puntillo pegado a una línea (copia gruesa): sin las filas de la línea vuelve a ser pequeño y redondo, en el espacio;
    // solo si hay una cabeza justo a su izquierda.
    if (wd > 0.18 && wd < 0.6 && ht >= 0.6 && ht < 1.0) {
      const band = Math.max(2, sp * 0.15), isLine = (y) => { for (let i = 0; i < 5; i++) if (Math.abs(y - s.lineY(i, cx)) <= band) return true; return false; };
      let y0 = 1e9, y1 = -1, n = 0;
      for (let y = c.y0; y <= c.y1; y++) { if (isLine(y)) continue; for (let x = c.x0; x <= c.x1; x++) if (cc.lab[y * cl.w + x] === c.id) { n++; y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
      const th = (y1 - y0 + 1) / sp, ty = (y0 + y1) / 2, ts = (ty - s.lineY(0, cx)) / (sp / 2);
      if (y1 >= 0 && th > 0.18 && th < 0.6 && n / ((c.x1 - c.x0 + 1) * (y1 - y0 + 1)) > 0.45 && Math.abs(ts / 2 - Math.round(ts / 2)) * 2 >= 0.45) {
        const h = heads.find((q) => q.staff === si && cx - q.x > sp * 0.6 && cx - q.x < sp * (far || 2.2) && Math.abs(ty - q.y) < sp * 0.75);
        if (h) { dots.push({ staff: si, x: cx, y: ty, head: h }); return true; }
      }
    }
    // Puntillo gordo o con un trozo de línea colgando: se mide su parte ancha y tiene que estar justo donde va el de esa
    // nota (en su espacio, o en el de arriba o abajo si la nota está en una línea) y a su distancia.
    if (wd > (far ? 0.28 : 0.4) && wd < 0.72 && ht > 0.4 && ht < 1.06 && (wd >= 0.6 || ht >= 0.6) && fill > 0.42 && c.n > sp * sp * (far ? 0.1 : 0.13)) {
      const R = []; let mx = 0;
      for (let y = c.y0; y <= c.y1; y++) { let n = 0; for (let x = c.x0; x <= c.x1; x++) if (cc.lab[y * cl.w + x] === c.id) n++; R.push(n); mx = Math.max(mx, n); }
      const tol = far ? 0.3 : 0.22;
      let a = 0, z = R.length - 1; while (R[a] < mx * 0.6) a++; while (R[z] < mx * 0.6) z--;
      const ty = c.y0 + (a + z) / 2, th = (z - a + 1) / sp;
      const h = th > 0.28 && th < 0.7 && heads.find((q) => q.staff === si && cx - q.x > sp * 0.9 && cx - q.x < sp * (far || (q.kind !== 'hueca' ? 1.45 : 2.1)) && (far && (q.step < 0 || q.step > 8) ? Math.abs(ty - q.y) < sp * 0.7 : q.step % 2 ? Math.abs(ty - q.y) < sp * tol : Math.abs(Math.abs(ty - q.y) - sp * 0.5) < sp * tol));
      if (h && !dots.some((d) => d.head === h)) { dots.push({ staff: si, x: cx, y: ty, head: h }); return true; }
    }
    return false;
  };
  cc.comps.forEach((c) => {
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
    // Hasta 2,6 espacios fuera (puntillos de notas con líneas adicionales); los silencios tienen sus propios límites de altura.
    const si = staves.findIndex((s) => cx >= s.x0 && cx <= s.x1 && cy > s.lineY(0, cx) - s.sp * 2.6 && cy < s.lineY(4, cx) + s.sp * 2.6);
    if (si < 0) return;
    const s = staves[si], sp = s.sp, wd = (c.x1 - c.x0 + 1) / sp, ht = (c.y1 - c.y0 + 1) / sp, fill = c.n / ((c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1));
    // Alteración ya leída (y borrada) con su nota justo a la derecha: no es un silencio.
    if (c.acc && heads.some((h) => h.staff === si && h.x > c.x1 && h.x - c.x1 < sp * 3.5 && Math.abs(h.y - c.acc.y) < sp * 0.6)) return; // (varias alteraciones seguidas: la nota puede quedar más lejos)
    const step = (cy - s.lineY(0, cx)) / (sp / 2);
    if (wd < 0.72 && ht < 1.06) small.push([c, si]);
    if (asDot(c, si, 0)) return;
    if (wd > 0.18 && wd < 0.6 && ht > 0.18 && ht < 0.6) {
      return; // resto de línea u otra mota
    }
    // Silencio de corchea cuya bolita se leyó como una negra sin plica (una cabeza negra siempre lleva plica): la
    // forma manda; es un silencio y esa «nota» se quita.
    const r8 = ht > 1.1 && ht <= 2.4 && wd > 0.5 && wd < 1.45 && step > 1 && step < 7 && fill > 0.18 && fill < 0.6;
    const on = heads.filter((h) => h.staff === si && h.x >= c.x0 - sp * 0.2 && h.x <= c.x1 + sp * 0.2 && h.y >= c.y0 && h.y <= c.y1);
    if (r8 && on.length === 1 && // (la bolita puede salir hueca: una redonda de verdad no tiene el rabito del silencio)
      !on[0].up && !on[0].dn && on[0].y < cy && !verts.some((v) => v.x >= c.x0 && v.x <= c.x1 && v.y0 <= c.y1 && v.y1 >= c.y0)) {
      on[0].rest = true; rests.push({ staff: si, x: c.x0, y: cy, kind: 0.5 }); return;
    }
    if (used(c, sp) || c.n < sp * sp * 0.15 || (flag(c, sp))) return;
    // Silencio de redonda o de blanca: bloque macizo bajo/sobre la línea del centro.
    // (algo más alto si es un rectángulo macizo: con un trozo de la línea de la que cuelga llega a 0,8; una cabeza es un óvalo)
    if (wd > 0.7 && wd < 1.7 && ht > 0.25 && (ht < 0.75 || (ht < 0.95 && fill > 0.85)) && fill > 0.65 && step > 0.5 && step < 7.5) {
      // El de redonda cuelga de una línea; el de blanca se apoya en ella (en dos voces van más arriba o más abajo).
      const t0 = (c.y0 - s.lineY(0, cx)) / (sp / 2), t1 = (c.y1 - s.lineY(0, cx)) / (sp / 2), off = (v) => Math.abs(v / 2 - Math.round(v / 2)) * 2;
      // (un trozo de línea temblorosa que no se borró: fino y con la línea por el medio, no colgando ni apoyado)
      if (ht < 0.5 && off(step) < 0.25) return;
      const kind = off(t1) + 0.3 < off(t0) ? 2 : off(t0) + 0.3 < off(t1) ? 'W' : step < 3.2 ? 'W' : 2;
      rests.push({ staff: si, x: c.x0, y: cy, kind });
      return;
    }
    // Silencio de negra: alto (2,3–3,4 espacios; el de corchea mide unos 1,9), estrecho, centrado en el pentagrama.
    if (ht > 2.3 && ht < 3.5 && wd > 0.45 && wd < 1.3 && step > 1.5 && step < 6.5 && fill > 0.2 && fill < 0.65) {
      const n = stemNote(c, s, si);
      if (n) { heads.push(n.head); verts.push(n.stem); return; }
      rests.push({ staff: si, x: c.x0, y: cy, kind: 1 }); return;
    }
    // Silencio de corchea: 1,2–2 espacios, con su bolita arriba.
    if (ht > 1.1 && ht <= 2.3 && wd > 0.5 && wd < 1.3 && step > 1 && step < 7 && fill > 0.18 && fill < 0.6) rests.push({ staff: si, x: c.x0, y: cy, kind: 0.5 });
  });
  // Silencio de corchea partido al borrar una línea: la bolita con su gancho y, justo debajo, el palito sueltos. La
  // bolita sola parecía una cabeza hueca sin plica (sobraba una nota y faltaba el silencio).
  cc.comps.forEach((c) => {
    const cx = (c.x0 + c.x1) / 2, si = staves.findIndex((s) => cx >= s.x0 && cx <= s.x1 && c.y1 > s.lineY(0, cx) - s.sp && c.y0 < s.lineY(4, cx) + s.sp);
    if (si < 0) return;
    const s = staves[si], sp = s.sp, wd = (c.x1 - c.x0 + 1) / sp, ht = (c.y1 - c.y0 + 1) / sp;
    if (wd < 0.6 || wd > 1.4 || ht < 0.6 || ht > 1.7) return;
    const d = cc.comps.find((q) => q !== c && (q.x1 - q.x0 + 1) / sp < 0.45 && q.x0 >= c.x0 - sp * 0.1 && q.x1 <= c.x1 + sp * 0.2 && q.y0 > c.y0 + sp * 0.4 && q.y0 - c.y1 < sp * 0.45 && (q.y1 - q.y0 + 1) / sp > 0.4 && (q.y1 - q.y0 + 1) / sp < 1.8);
    if (!d) return;
    const y0 = c.y0, y1 = Math.max(c.y1, d.y1), H = (y1 - y0 + 1) / sp, cy = (y0 + y1) / 2, step = (cy - s.lineY(0, cx)) / (sp / 2);
    if (H < 1.1 || H > 2.4 || step < 1 || step > 7) return;
    // (con una plica al lado es el corchete de una nota; el palito suelto puede haber salido como vertical: ese no cuenta)
    if (verts.some((v) => v.x >= c.x0 - sp * 0.3 && v.x <= c.x1 + sp * 0.3 && v.y0 <= y1 && v.y1 >= y0 && !(v.x >= d.x0 - 1 && v.x <= d.x1 + 1 && v.y0 >= d.y0 - 2))) return;
    if (heads.some((h) => h.staff === si && (h.up || h.dn) && Math.abs(h.x - cx) < sp * 0.8 && Math.abs(h.y - cy) < sp * 2)) return;
    if (rests.some((r) => r.staff === si && Math.abs(r.x - c.x0) < sp * 0.8)) return;
    heads.filter((h) => h.staff === si && !h.up && !h.dn && h.x >= c.x0 - sp * 0.3 && h.x <= c.x1 + sp * 0.3 && h.y >= c.y0 - sp * 0.3 && h.y <= c.y1 + sp * 0.3).forEach((h) => { h.rest = true; });
    rests.push({ staff: si, x: c.x0, y: cy, kind: 0.5 });
  });
  // Páginas que dibujan los puntillos lejos de la nota (copias a mano: a unos 2 espacios, cuando lo normal es 1,1–1,5):
  // el límite sale de la distancia que usa la propia página, y se repasan las piezas que quedaron un poco más allá.
  const ds = dots.map((d) => (d.x - d.head.x) / staves[d.staff].sp).sort((a, b) => a - b), md = ds[ds.length >> 1];
  if (ds.length >= 6 && md > 1.6) {
    small.forEach(([c, si]) => {
      const cx = (c.x0 + c.x1) / 2, sp = staves[si].sp;
      if (dots.some((d) => d.staff === si && Math.abs(d.x - cx) < sp * 0.3 && d.y > c.y0 - 2 && d.y < c.y1 + 2)) return;
      const n = dots.length; asDot(c, si, Math.min(2.7, md + 0.6));
      if (dots.length > n) for (let i = cand.length - 1; i >= 0; i--) if (cand[i].staff === si && Math.abs(cand[i].x - cx) < 1 && cand[i].y >= c.y0 && cand[i].y <= c.y1) cand.splice(i, 1);
    });
  }
  // Doble puntillo: el segundo, justo a la derecha del primero y a su altura.
  cand.slice().forEach((d) => { const p = dots.find((q) => q.head && q.staff === d.staff && d.x - q.x > d.sp * 0.4 && d.x - q.x < d.sp * 1.3 && Math.abs(d.y - q.y) < d.sp * 0.3); if (p) { dots.push({ staff: d.staff, x: d.x, y: d.y, head: p.head }); cand.splice(cand.indexOf(d), 1); } });
  // Puntillo de un silencio (negra con puntillo, etc.): a su derecha, a media altura.
  cand.forEach((d) => { const r = rests.find((q) => q.staff === d.staff && d.x - q.x > d.sp * 0.5 && d.x - q.x < d.sp * 2.6 && Math.abs(d.y - q.y) < d.sp * 1.2); if (r) dots.push({ staff: d.staff, x: d.x, y: d.y, rest: r }); });
  // (tamaño de cada puntillo, para distinguir una mota: fixByMeter)
  dots.forEach((d) => { const sp = staves[d.staff].sp, c = cc.comps.find((c) => d.x >= c.x0 && d.x <= c.x1 && d.y >= c.y0 && d.y <= c.y1); if (c) d.n = c.n / (sp * sp); });
  return { dots, rests };
}

// Sistemas: pentagramas unidos por tinta a la izquierda (corchete o línea del sistema).
export function groupSystems(cl, staves) {
  const { w, b } = cl, groups = [];
  staves.forEach((s, i) => {
    const prev = staves[i - 1];
    let joined = false;
    if (prev) {
      for (let x = Math.round(Math.min(s.x0, prev.x0) - s.sp * 3.5); x <= Math.round(Math.min(s.x0, prev.x0) + s.sp * 0.5) && !joined; x++) {
        const a = Math.round(prev.lineY(4, x)), z = Math.round(s.lineY(0, x));
        let n = 0; for (let y = a; y <= z; y++) if (x >= 0 && x < w && b[y * w + x]) n++;
        if (z > a && n > (z - a) * 0.6) joined = true;
      }
    }
    if (joined) groups[groups.length - 1].push(i); else groups.push([i]);
  });
  // Además: entre sistemas hay más espacio que entre pentagramas del mismo sistema. Grupos separados por un hueco
  // normal se unen (el coro y el órgano, por ejemplo, aunque su línea izquierda tenga cortes).
  const gap = (i) => staves[i].lineY(0, staves[i].x0 + 50) - staves[i - 1].lineY(4, staves[i - 1].x0 + 50);
  const inner = [];
  groups.forEach((g) => g.slice(1).forEach((i) => inner.push(gap(i))));
  if (inner.length) {
    const med = inner.sort((x, y) => x - y)[Math.floor(inner.length / 2)];
    for (let k = groups.length - 1; k > 0; k--) if (gap(groups[k][0]) < med * 1.12) { groups[k - 1] = groups[k - 1].concat(groups[k]); groups.splice(k, 1); }
  }
  return groups;
}

// Alteraciones (♯ ♮ ♭) delante de las notas: formas altas y estrechas con trazos verticales.
// Se clasifican por sus trazos y se borran de la imagen para que no parezcan cabezas de nota.
// Una nota suelta (cabeza y plica, con las líneas borradas) mide lo que un becuadro o un bemol. Se distingue por la forma: la
// cabeza está en una punta y lo demás es un solo palo fino, a la derecha si sube y a la izquierda si baja (en el bemol, el
// palo que sube va a la izquierda; el becuadro y el sostenido tienen dos).
function noteShape(cc, w, c, sp) {
  const rows = [];
  for (let y = c.y0; y <= c.y1; y++) { let a = -1, z = -1; for (let x = c.x0; x <= c.x1; x++) if (cc.lab[y * w + x] === c.id) { if (a < 0) a = x; z = x; } rows.push([a, z]); }
  return [1, -1].some((d) => { // 1: cabeza abajo, plica arriba
    const R = d > 0 ? rows : rows.slice().reverse(), n = R.length - Math.round(sp * 1.15), P = R.slice(0, Math.max(0, n)).filter((r) => r[0] >= 0), H = R.slice(Math.max(0, n)).filter((r) => r[0] >= 0);
    if (n < sp * 0.9 || P.length < n * 0.8 || !H.length) return false;
    const thin = P.filter((r) => r[1] - r[0] + 1 <= sp * 0.35);
    if (thin.length < P.length * 0.9) return false;
    const m = thin.map((r) => (r[0] + r[1]) / 2).sort((a, b) => a - b), mid = m[m.length >> 1];
    if (m[m.length - 1] - m[0] > sp * 0.4) return false;
    const fat = H.filter((r) => r[1] - r[0] + 1 >= sp * 0.75), x0 = Math.min.apply(null, H.map((r) => r[0])), x1 = Math.max.apply(null, H.map((r) => r[1]));
    if (fat.length < sp * 0.4 || x1 - x0 + 1 < sp * 0.9) return false;
    const q = (mid - x0) / (x1 - x0);
    return d > 0 ? q > 0.65 : q < 0.35;
  });
}

export function findAccidentals(cl, cc, staves, headerEnd) {
  const { w, b } = cl, out = [], erase = [];
  cc.comps.forEach((c) => {
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
    const si = staves.findIndex((s) => cx > headerEnd[staves.indexOf(s)] && cx <= s.x1 && cy > s.lineY(0, cx) - s.sp * 2.5 && cy < s.lineY(4, cx) + s.sp * 2.5);
    if (si < 0) return;
    const s = staves[si], sp = s.sp, ht = (c.y1 - c.y0 + 1) / sp, wd = (c.x1 - c.x0 + 1) / sp;
    if (ht < 1.6 || ht > 3.6 || wd < 0.3 || wd > 1.25) return;
    // Trazos verticales: columnas con un tramo de tinta de más de 1,1 espacios (de esta forma).
    const strokes = [];
    let inS = false;
    for (let x = c.x0; x <= c.x1; x++) {
      let run = 0, best = 0, a = 0, lo = 0, hi = 0;
      for (let y = c.y0; y <= c.y1; y++) { if (b[y * w + x] && cc.lab[y * w + x] === c.id) { if (!run) a = y; run++; if (run > best) { best = run; lo = a; hi = y; } } else run = 0; }
      const long = best > sp * 1.1;
      if (long && !inS) strokes.push({ x, x1: x, lo, hi }); else if (long && inS) { const t = strokes[strokes.length - 1]; t.x1 = x; t.lo = Math.min(t.lo, lo); t.hi = Math.max(t.hi, hi); }
      inS = long;
    }
    if (!strokes.length || strokes.length > 2) return;
    const fill = c.n / ((c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1));
    let kind = null, y = cy;
    // (los trazos del becuadro y el sostenido son finos: una cabeza pegada a su plica, con las líneas borradas, también
    // tiene columnas de más de un espacio, pero anchas)
    if (strokes.length === 2 && (sp < 30 || strokes.every((t) => t.x1 - t.x + 1 <= sp * 0.3))) {
      const [l, r] = strokes, off = ((l.lo - r.lo) + (l.hi - r.hi)) / 2 / sp; // natural: el trazo izquierdo sube, el derecho baja
      kind = Math.abs(off) > 0.35 ? 'n' : '#';
    } else if (strokes.length === 1) {
      // Bemol: un trazo y una panza a su derecha en la parte de abajo.
      const t = strokes[0], right = c.x1 - t.x, low = (c.y1 - c.y0) * 0.6 + c.y0;
      let panza = 0, fuera = 0; for (let yy = Math.round(low); yy <= c.y1; yy++) for (let x = t.x + 2; x <= c.x1; x++) if (b[yy * w + x] && cc.lab[yy * w + x] === c.id) { panza++; if (x > t.x1) fuera++; }
      // (algo de panza fuera del trazo: la plica de una nota con la cabeza arriba, sola abajo, no es un bemol)
      if (right > sp * 0.35 && panza > sp * sp * 0.15 && fill < 0.6 && (sp < 30 || fuera > sp * sp * 0.04)) { kind = 'b'; y = c.y1 - sp * 0.45; }
    }
    if (!kind) return;
    if (noteShape(cc, w, c, sp)) return;
    // El silencio de corchea también tiene una bolita y un palo, pero nada abajo a la izquierda (una alteración de verdad
    // tiene ahí el pie de su trazo izquierdo); y el palo de un bemol va a la izquierda del todo, no en medio.
    const part = (x0, x1, y0, y1) => { let n = 0, m = 0; for (let yy = Math.round(y0); yy <= y1; yy++) for (let x = Math.round(x0); x <= x1; x++) { m++; if (cc.lab[yy * w + x] === c.id) n++; } return n / m; };
    const st0 = (cy - s.lineY(0, cx)) / (sp / 2), mx = (c.x0 + c.x1) / 2;
    if (ht < 2.5 && st0 > 1 && st0 < 7 && part(c.x0, mx, cy, c.y1) < 0.2 && part(c.x0, mx, c.y0, cy) > 0.4 && part(mx, c.x1, cy, c.y1) > 0.28) { erase.push(c); return; } // (se borra igual: que no parezca una cabeza)
    if (kind === 'b' && strokes[0].x - c.x0 > sp * 0.3) { erase.push(c); return; }
    out.push({ staff: si, x: c.x0, x1: c.x1, y, kind });
    erase.push(c); c.acc = { y, staff: si }; // (para que luego no se tome por un silencio)
  });
  // Becuadro o sostenido partido en dos: sus barritas caen sobre las líneas del pentagrama y al borrarlas cada mitad (un
  // trazo con un trozo de barra) queda suelta. Dos piezas altas y estrechas pegadas, una al lado de la otra, son uno.
  const tall = cc.comps.filter((c) => !c.acc && c.n > 3).map((c) => {
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
    const si = staves.findIndex((s) => cx > headerEnd[staves.indexOf(s)] && cx <= s.x1 && cy > s.lineY(0, cx) - s.sp * 2.5 && cy < s.lineY(4, cx) + s.sp * 2.5);
    if (si < 0) return null;
    const sp = staves[si].sp, ht = (c.y1 - c.y0 + 1) / sp, wd = (c.x1 - c.x0 + 1) / sp;
    return ht >= 1.5 && ht <= 3.2 && wd <= 0.5 ? { c, si, sp } : null;
  }).filter(Boolean).sort((p, q) => p.c.x0 - q.c.x0);
  tall.forEach((A, k) => {
    const B = tall.find((q, j) => j > k && q.si === A.si && !q.c.acc && q.c.x0 >= A.c.x0 && q.c.x0 - A.c.x1 <= Math.max(2, A.sp * 0.15) && Math.min(q.c.y1, A.c.y1) > Math.max(q.c.y0, A.c.y0));
    if (!B || A.c.acc) return;
    const a = A.c, z = B.c, sp = A.sp, gap = z.x0 - a.x1, ov = Math.min(a.y1, z.y1) - Math.max(a.y0, z.y0);
    if (gap < 0 || gap > Math.max(2, sp * 0.15) || ov < Math.min(a.y1 - a.y0, z.y1 - z.y0) * 0.5) return;
    const y0 = Math.min(a.y0, z.y0), y1 = Math.max(a.y1, z.y1);
    if ((y1 - y0 + 1) / sp > 3.6 || (z.x1 - a.x0 + 1) / sp > 1.25) return;
    const off = ((a.y0 - z.y0) + (a.y1 - z.y1)) / 2 / sp, kind = Math.abs(off) > 0.35 ? 'n' : '#', y = (y0 + y1) / 2;
    out.push({ staff: A.si, x: a.x0, x1: z.x1, y, kind });
    [a, z].forEach((c) => { erase.push(c); c.acc = { y, staff: A.si }; });
  });
  // Borrarlas de la imagen limpia.
  erase.forEach((c) => { for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) if (cc.lab[y * w + x] === c.id) b[y * w + x] = 0; });
  if (erase.length) INTEG.delete(cl); // (la suma de tinta guardada era de antes de borrarlas: las notas se buscaban aún con ellas)
  return out;
}

// Sistemas (versión 2): pentagramas con las barras de compás alineadas en vertical, o unidos por tinta a la izquierda.
export function groupSystems2(cl, staves, verts, heads) {
  const isStem = (v) => heads.some((h) => h.up === v || h.dn === v);
  const bars = staves.map((s) => verts.filter((v) => !isStem(v) && v.y0 <= s.lineY(0, v.x) + s.sp * 0.7 && v.y1 >= s.lineY(4, v.x) - s.sp * 0.7 && v.y1 - v.y0 < s.sp * 40 && v.x > s.x0 + s.sp * 3 && v.x < s.x1 - s.sp).map((v) => v.x));
  // Barras que atraviesan dos pentagramas (de arriba del primero a abajo del segundo) también cuentan.
  const span = (i) => verts.some((v) => !isStem(v) && Math.abs(v.y0 - staves[i - 1].lineY(0, v.x)) < staves[i].sp && Math.abs(v.y1 - staves[i].lineY(4, v.x)) < staves[i].sp && v.x > staves[i].x0 + staves[i].sp * 3);
  // Como un músico: la línea vertical del principio del sistema (a la izquierda de todo, antes de la clave) une sus
  // pentagramas aunque las barras de compás vayan aparte (el coro con las suyas y el piano con las suyas). Sale de
  // la línea de arriba de un pentagrama y acaba en la de abajo de otro, y pasa por el hueco entre estos dos.
  const onTop = (y, x) => staves.some((q) => Math.abs(y - q.lineY(0, x)) < q.sp), onBot = (y, x) => staves.some((q) => Math.abs(y - q.lineY(4, x)) < q.sp);
  const leftLine = (i) => {
    const p = staves[i - 1], q = staves[i], sp = q.sp, xl = Math.min(p.x0, q.x0);
    return verts.some((v) => v.x > xl - sp * 2 && v.x < xl + sp * 3 && v.y0 <= p.lineY(4, v.x) && v.y1 >= q.lineY(0, v.x) && onTop(v.y0, v.x) && onBot(v.y1, v.x));
  };
  // La línea del principio seguida en la imagen, fila a fila (puede ir algo inclinada): en un escaneo torcido, pegada al
  // corchete del coro, no sale como vertical suelta (sale demasiado ancha).
  const traceDown = (xl, ya, yz, sp) => {
    const { w, b } = cl;
    for (let x0 = Math.max(3, xl - Math.round(sp * 2)); x0 <= xl + Math.round(sp * 3); x0 += 2) {
      if (!b[ya * w + x0]) continue;
      let x = x0, y = ya, miss = 0;
      for (; y <= yz; y++) {
        if (b[y * w + x]) { miss = 0; continue; }
        if (b[y * w + x - 1]) x--; else if (b[y * w + x + 1]) x++; else if (b[y * w + x - 2]) x -= 2; else if (b[y * w + x + 2]) x += 2;
        else if (++miss > sp * 0.2) break; else continue; // (un corte pequeño: donde se borró una línea del pentagrama)
        miss = 0;
        if (Math.abs(x - x0) > sp) break;
      }
      if (y > yz) return true;
    }
    return false;
  };
  const left = groupSystems(cl, staves.slice(0)); // incluye la regla de espacios; solo se usa su parte de «tinta a la izquierda»
  const inkJoin = new Set(); left.forEach((g) => g.slice(1).forEach((i) => inkJoin.add(i)));
  const groups = [];
  staves.forEach((s, i) => {
    let joined = false;
    if (i) {
      const a = bars[i - 1], b = bars[i], sp = s.sp;
      const match = a.filter((x) => b.some((y) => Math.abs(x - y) < sp * 0.6)).length;
      const aligned = a.length >= 2 && b.length >= 2 && match >= Math.min(a.length, b.length) * 0.6;
      // (o esa línea seguida fila a fila por el hueco: entre solistas y coro el hueco, con tres líneas de letra, es enorme
      // y la línea no sale como una vertical suelta)
      const p = staves[i - 1], xl = Math.round(Math.min(p.x0, s.x0));
      joined = aligned || span(i) || leftLine(i) || traceDown(xl, Math.round(p.lineY(4, xl)), Math.round(s.lineY(0, xl)), sp);
    }
    if (joined) groups[groups.length - 1].push(i); else groups.push([i]);
  });
  // Si una sola línea del principio va de arriba del primero a abajo del último, el sistema es seguro: ninguna regla
  // de la obra (el tamaño de sistema más común) lo vuelve a partir.
  groups.forEach((g) => {
    if (g.length < 2) return;
    const a = staves[g[0]], z = staves[g[g.length - 1]], sp = a.sp, xl = Math.min(...g.map((i) => staves[i].x0));
    if (verts.some((v) => v.x > xl - sp * 2 && v.x < xl + sp * 3 && Math.abs(v.y0 - a.lineY(0, v.x)) < sp && Math.abs(v.y1 - z.lineY(4, v.x)) < sp)) g.sure = true;
    else if (traceDown(Math.round(xl), Math.round(a.lineY(0, xl)), Math.round(z.lineY(4, xl)), sp)) g.sure = true;
  });
  return groups;
}

// Profundidad de la tinta (idea de Audiveris: transformada de distancia chamfer 3-4): para cada píxel negro,
// distancia al blanco más cercano en unidades de 1/3 de píxel. Una cabeza negra es «profunda»; una blanca, una plica
// o una línea, no. Sirve para separar llenas de huecas y para quedarse con las barras gruesas.
export function inkDepth(bin) {
  const { w, h, b } = bin, D = new Uint16Array(w * h), BIG = 60000;
  for (let i = 0; i < w * h; i++) D[i] = b[i] ? BIG : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!D[i]) continue;
    let m = D[i];
    if (x > 0) m = Math.min(m, D[i - 1] + 3); else m = Math.min(m, 3);
    if (y > 0) { m = Math.min(m, D[i - w] + 3); if (x > 0) m = Math.min(m, D[i - w - 1] + 4); if (x < w - 1) m = Math.min(m, D[i - w + 1] + 4); } else m = Math.min(m, 3);
    D[i] = m;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; if (!D[i]) continue;
    let m = D[i];
    if (x < w - 1) m = Math.min(m, D[i + 1] + 3); else m = Math.min(m, 3);
    if (y < h - 1) { m = Math.min(m, D[i + w] + 3); if (x < w - 1) m = Math.min(m, D[i + w + 1] + 4); if (x > 0) m = Math.min(m, D[i + w - 1] + 4); } else m = Math.min(m, 3);
    D[i] = m;
  }
  return D;
}
// Máxima profundidad (en píxeles) en un rectángulo.
export function maxDepth(D, w, x0, y0, x1, y1) {
  let m = 0;
  for (let y = Math.round(y0); y <= Math.round(y1); y++) for (let x = Math.round(x0); x <= Math.round(x1); x++) { const v = D[y * w + x]; if (v > m) m = v; }
  return m / 3;
}

// Ligaduras (y ligaduras de expresión): curva fina casi horizontal, de una sola línea por columna, que se comba.
// No son la raya recta de la letra (sin curva) ni un regulador de cresc./dim. (dos líneas que se abren).
export function findArcs(cl, cc, staves, heads) {
  const { w, b } = cl, out = [];
  cc.comps.forEach((c) => {
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
    const si = staves.findIndex((s) => cx >= s.x0 - s.sp && cx <= s.x1 + s.sp && cy > s.lineY(0, cx) - s.sp * 3 && cy < s.lineY(4, cx) + s.sp * 3);
    if (si < 0) return;
    const sp = staves[si].sp, W = c.x1 - c.x0 + 1, H = c.y1 - c.y0 + 1;
    if (W < sp * 1.2 || W > sp * 16 || H < sp * 0.25 || H > sp * 2.2 || W < H * 2) return;
    // Columna a columna: tramos de tinta y altura media.
    let runs = 0, cols = 0, thick = 0;
    const mid = [];
    for (let x = c.x0; x <= c.x1; x++) {
      let r = 0, inR = false, n = 0, sy = 0;
      for (let y = c.y0; y <= c.y1; y++) { const on = b[y * w + x] && cc.lab[y * w + x] === c.id; if (on) { n++; sy += y; if (!inR) r++; } inR = on; }
      if (n) { cols++; runs += r; thick += n; mid.push([x, sy / n]); }
    }
    if (!cols || runs / cols > 1.25 || thick / cols > sp * 0.38) return;
    const at = (f) => { const x = c.x0 + W * f; let best = null; mid.forEach((p) => { if (!best || Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p; }); return best[1]; };
    const sag = at(0.5) - (at(0.1) + at(0.9)) / 2;
    if (Math.abs(sag) < sp * 0.15) return; // recta: raya de la letra
    // Que no sea parte de una nota (una cabeza dentro del arco no es ligadura).
    if (heads.some((h) => h.staff === si && Math.abs(h.x - cx) < sp * 0.5 && Math.abs(h.y - cy) < sp * 0.4)) return;
    out.push({ staff: si, x0: c.x0, x1: c.x1, y: cy, sag });
  });
  return out;
}

// Ligaduras pegadas a las líneas: al borrar el pentagrama desaparecen. Como un músico, se buscan entre dos cabezas
// seguidas a la misma altura: en la imagen con líneas, una curva fina que va de una a otra por debajo o por encima.
export function findTies(bin, staves, heads, met, arcs) {
  const { w, h: H, b } = bin, out = [], T = met.line;
  const onLine = (s, x, y) => { // líneas del pentagrama y adicionales
    const y0 = s.lineY(0, x), y4 = s.lineY(4, x), e = T / 2 + 1;
    for (let i = 0; i < 5; i++) if (Math.abs(y - s.lineY(i, x)) <= e) return true;
    for (let k = 1; k <= 4; k++) if (Math.abs(y - (y0 - k * s.sp)) <= e || Math.abs(y - (y4 + k * s.sp)) <= e) return true;
    return false;
  };
  const med = (a) => { const s = a.slice().sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  heads.forEach((h1, k) => {
    const s = staves[h1.staff], sp = s.sp;
    let h2 = null;
    for (let j = k + 1; j < heads.length; j++) { const o = heads[j]; if (o.staff !== h1.staff) break; if (o.step === h1.step && o.x > h1.x + sp) { h2 = o; break; } }
    if (!h2 || h2.x - h1.x > sp * 12) return;
    if (arcs.some((a) => a.staff === h1.staff && a.x0 > h1.x - sp && a.x0 < h1.x + sp * 2.5 && a.x1 > h2.x - sp * 2.5 && a.x1 < h2.x + sp)) return;
    const xa = Math.round(h1.x + sp * 0.55), xz = Math.round(h2.x - sp * 0.55);
    if (xz - xa < sp * 0.5) return;
    for (const dir of [1, -1]) {
      const prof = [];
      for (let x = xa; x <= xz; x++) {
        let row = null;
        for (let d = Math.round(sp * 0.3); d <= Math.round(sp * 1.6); d++) {
          const y = Math.round(h1.y + (h2.y - h1.y) * (x - xa) / Math.max(1, xz - xa) + dir * d);
          if (y < 1 || y >= H - 1 || !b[y * w + x] || onLine(s, x, y)) continue;
          let a = y, z = y; while (a > 0 && b[(a - 1) * w + x] && !onLine(s, x, a - 1)) a--; while (z < H - 1 && b[(z + 1) * w + x] && !onLine(s, x, z + 1)) z++; // (sin contar la línea que toca)
          row = z - a + 1 > sp * 1.5 ? null : { y, t: z - a + 1 }; break; // (una barra de compás que cruza no es la curva)
        }
        prof.push(row);
      }
      const got = prof.filter(Boolean);
      if (got.length < prof.length * 0.7) continue;
      if (got.filter((r) => r.t <= sp * 0.6).length < got.length * 0.8 || med(got.map((r) => r.t)) > sp * 0.35) continue; // fina (no cabezas, plicas ni barras de corchea)
      let smooth = 0, pairs = 0;
      for (let i = 1; i < prof.length; i++) if (prof[i] && prof[i - 1]) { pairs++; if (Math.abs(prof[i].y - prof[i - 1].y) <= Math.max(3, sp * 0.25)) smooth++; }
      if (!pairs || smooth < pairs * 0.85) continue;
      const n = prof.length, part = (f0, f1) => prof.slice(Math.floor(n * f0), Math.max(Math.floor(n * f0) + 1, Math.ceil(n * f1))).filter(Boolean).map((r) => r.y);
      const ends = part(0, 0.2).concat(part(0.8, 1)), mid = part(0.35, 0.65);
      if (!ends.length || !mid.length) continue;
      const sag = med(mid) - med(ends);
      // Se comba hacia fuera de las cabezas; los extremos suelen quedar tapados por la línea o la cabeza, así que basta
      // con que no se doble hacia dentro y que en medio se aleje al menos medio espacio de la cabeza.
      if (sag * dir < 0 || Math.abs(med(mid) - h1.y) < sp * 0.5) continue;
      out.push({ staff: h1.staff, x0: xa, x1: xz, y: med(got.map((r) => r.y)), sag, tie: true });
      break;
    }
  });
  // Ligadura que sigue en el sistema siguiente: desde la última nota del pentagrama hasta su final, una curva fina por
  // debajo o por encima (music.js la une con la primera nota igual del sistema siguiente).
  staves.forEach((s, si) => {
    const sp = s.sp, hs = heads.filter((h) => h.staff === si).sort((p, q) => p.x - q.x), h1 = hs[hs.length - 1];
    if (!h1 || h1.x < s.x1 - sp * 6) return;
    if (arcs.concat(out).some((a) => a.staff === si && a.x1 > h1.x)) return;
    const last = hs.filter((h) => Math.abs(h.x - h1.x) < sp * 0.6);
    for (const h of last) {
      const xa = Math.round(h.x + sp * 0.6), xz = Math.round(s.x1 - sp * 0.4);
      if (xz - xa < sp * 0.8) continue;
      let done = false;
      for (const dir of [1, -1]) {
        const prof = [];
        for (let x = xa; x <= xz; x++) {
          let row = null;
          for (let d = Math.round(sp * 0.3); d <= Math.round(sp * 1.4); d++) {
            const y = Math.round(h.y + dir * d);
            if (y < 1 || y >= H - 1 || !b[y * w + x] || onLine(s, x, y)) continue;
            let a = y, z = y; while (a > 0 && b[(a - 1) * w + x] && !onLine(s, x, a - 1)) a--; while (z < H - 1 && b[(z + 1) * w + x] && !onLine(s, x, z + 1)) z++; // (sin contar la línea que toca)
            row = z - a + 1 > sp * 1.5 ? null : { y, t: z - a + 1 }; break; // (una barra de compás que cruza no es la curva)
          }
          prof.push(row);
        }
        const got = prof.filter(Boolean);
        if (got.length < prof.length * 0.5 || med(got.map((r) => r.t)) > sp * 0.35 || got.filter((r) => r.t <= sp * 0.6).length < got.length * 0.8) continue;
        let smooth = 0, pairs = 0;
        for (let i = 1; i < prof.length; i++) if (prof[i] && prof[i - 1]) { pairs++; if (Math.abs(prof[i].y - prof[i - 1].y) <= Math.max(3, sp * 0.25)) smooth++; }
        if (!pairs || smooth < pairs * 0.85 || Math.abs(med(got.map((r) => r.y)) - h.y) < sp * 0.5) continue;
        out.push({ staff: si, x0: xa, x1: xz, y: med(got.map((r) => r.y)), sag: dir, tie: true });
        done = true; break;
      }
      if (done) break;
    }
  });
  return out;
}

// Cifra de abajo del compás (4, 8 o 2): con ella y la duración del compás (que da el ritmo) sale la de arriba.
// Como la ve un músico: el 8 tiene dos huecos cerrados; el 4, una barra ancha con el palo por debajo; el 2, la base ancha abajo.
// Los huecos se buscan con las líneas puestas (una línea nunca abre un hueco); los anchos, quitando solo las líneas puras.
export function readTimeBottom(bin, s, g, T) {
  const sp = s.sp, { w, b } = bin;
  const runOf = (x, y) => { let a = y, z = y; while (b[(a - 1) * w + x]) a--; while (b[(z + 1) * w + x]) z++; return [a, z]; };
  const lineAt = (x, y) => { for (let i = 0; i < 5; i++) if (Math.abs(y - s.lineY(i, x)) <= T / 2 + 1) return true; return false; };
  const ink = (x, y) => { if (!b[y * w + x]) return false; if (lineAt(x, y)) { const r = runOf(x, y); if (r[1] - r[0] + 1 <= T + 1) return false; } return true; };
  const xa = Math.round(g.x0 - 1), xz = Math.round(g.x1 + 1), xm = (xa + xz) / 2;
  const y0 = Math.round(s.lineY(2, xm) + T / 2 + 1), y1 = Math.round(s.lineY(4, xm) + sp * 0.2);
  let X0 = 1e9, X1 = -1, Y0 = 1e9, Y1 = -1;
  for (let y = y0; y <= y1; y++) for (let x = xa; x <= xz; x++) if (ink(x, y)) { X0 = Math.min(X0, x); X1 = Math.max(X1, x); Y0 = Math.min(Y0, y); Y1 = Math.max(Y1, y); }
  if (X1 < 0) return null;
  const W = X1 - X0 + 1, H = Y1 - Y0 + 1;
  if (H < sp * 1.2 || W < H * 0.45) return null;
  // Para los huecos, la caja se alarga hasta incluir las líneas de arriba y abajo (pueden cerrar un hueco del 8).
  const E = T + 2, RH = H + 2 * E, raw = (x, y) => !!b[(Y0 - E + y) * w + X0 + x], at = (x, y) => ink(X0 + x, Y0 + y), lab = new Uint8Array(W * RH);
  let holes = 0;
  for (let yy = 0; yy < RH; yy++) for (let xx = 0; xx < W; xx++) {
    if (lab[yy * W + xx] || raw(xx, yy)) continue;
    const st = [[xx, yy]]; lab[yy * W + xx] = 1; let edge = false, n = 0;
    while (st.length) { const [x, y] = st.pop(); n++; if (x === 0 || y === 0 || x === W - 1 || y === RH - 1) edge = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= RH || lab[ny * W + nx] || raw(nx, ny)) continue; lab[ny * W + nx] = 1; st.push([nx, ny]); } }
    if (!edge && n >= Math.max(3, sp * sp * 0.03)) holes++;
  }
  if (holes >= 2) return 8;
  const run = (y) => { let r = 0, c = 0; for (let x = 0; x < W; x++) { if (at(x, y)) { r++; c = Math.max(c, r); } else r = 0; } return c / W; };
  // Primera fila ancha desde arriba (en el 4, la barra; en el 2, la base) y, debajo, ¿un palo estrecho? (el pie del 4 puede ser ancho)
  let yb = -1; for (let y = Math.floor(H * 0.4); y < H && yb < 0; y++) if (run(y) >= 0.75) yb = y;
  if (yb < 0) return null;
  let narrow = 0; for (let y = yb + 1; y <= Math.min(H - 1, yb + H * 0.4); y++) { const r = run(y); if (r > 0 && r <= 0.7) narrow++; }
  return narrow >= H * 0.12 ? 4 : 2;
}

// Cambios de clave a mitad de pentagrama (a menudo más pequeñas): formas que se parecen, a escala, a una clave de
// sol o de fa del principio de la página. Si no, la clave se leía como notas y lo que venía detrás, con la clave equivocada.
// T: plantillas {clef, b (rejilla), gw, gh, h (alto en espacios), dy (arriba respecto a la línea de arriba, en espacios)}.
export function clefTemplate(cl, cc, s, d, clef) {
  const sp = s.sp, zone = zoneOf(cc, s, d.cs - sp, d.ce + sp);
  const seed = zone.filter((c) => (c.x0 + c.x1) / 2 >= d.cs && (c.x0 + c.x1) / 2 <= d.ce && c.x1 - c.x0 < sp * 4).sort((p, q) => q.n - p.n)[0];
  if (!seed) return null;
  const B = boxOf(seed, zone, sp), gw = 10, gh = Math.max(6, Math.min(36, Math.round(gw * (B.y1 - B.y0 + 1) / Math.max(1, B.x1 - B.x0 + 1))));
  return { clef, gw, gh, b: grid(cl, B.x0, B.y0, B.x1, B.y1, gw, gh), h: (B.y1 - B.y0 + 1) / sp, w: (B.x1 - B.x0 + 1) / sp, dy: (B.y0 - s.lineY(0, B.x0)) / sp };
}
const zoneOf = (cc, s, xa, xb) => cc.comps.filter((c) => c.n > s.sp && c.x0 > xa && c.x1 < xb && c.y1 > s.lineY(0, c.x0) - s.sp * 4 && c.y0 < s.lineY(4, c.x0) + s.sp * 4);
// Una forma con los trozos que caen en su misma franja (al borrar las líneas la clave se parte).
function boxOf(c, zone, sp) {
  const B = { x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 }, pad = sp * 0.15;
  zone.forEach((o) => { if (o !== c && o.x0 >= c.x0 - pad && o.x1 <= c.x1 + pad && o.y0 <= c.y1 + sp * 0.3 && o.y1 >= c.y0 - sp * 0.3) { B.x0 = Math.min(B.x0, o.x0); B.x1 = Math.max(B.x1, o.x1); B.y0 = Math.min(B.y0, o.y0); B.y1 = Math.max(B.y1, o.y1); } });
  return B;
}
function grid(cl, x0, y0, x1, y1, gw, gh) {
  const g = new Float32Array(gw * gh), W = x1 - x0 + 1, H = y1 - y0 + 1;
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const a = Math.floor(x0 + (i * W) / gw), b = Math.max(a + 1, Math.floor(x0 + ((i + 1) * W) / gw)), c = Math.floor(y0 + (j * H) / gh), e = Math.max(c + 1, Math.floor(y0 + ((j + 1) * H) / gh));
    let n = 0, t = 0;
    for (let y = c; y < e; y++) for (let x = a; x < b; x++) { t++; if (x >= 0 && y >= 0 && x < cl.w && y < cl.h && cl.b[y * cl.w + x]) n++; }
    g[j * gw + i] = t ? n / t : 0;
  }
  return g;
}
function corr(a, b) {
  const n = a.length; let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { const p = a[i] - ma, q = b[i] - mb; sab += p * q; saa += p * p; sbb += q * q; }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}
export function findClefChanges(cl, cc, staves, ends, T) {
  const out = [];
  if (!T.length) return out;
  staves.forEach((s, i) => {
    const sp = s.sp;
    const zone = zoneOf(cc, s, ends[i] + sp, s.x1);
    const seen = [];
    const inkAt = (x, y) => cl.b[Math.round(y) * cl.w + Math.round(x)];
    // Un punto: tinta en el centro, nada a 0,5 espacios arriba ni abajo, en una columna a la derecha de la forma.
    const dot = (B, yy) => { for (let x = B.x1 + 1; x < B.x1 + sp * 0.9; x++) { let n = 0; for (let y = yy - sp * 0.3; y <= yy + sp * 0.3; y++) if (inkAt(x, y)) n++; if (n >= 2 && !inkAt(x, yy - sp * 0.55) && !inkAt(x, yy + sp * 0.55)) return true; } return false; };
    const dots = (B) => dot(B, s.lineY(0, B.x1) + sp * 0.5) && dot(B, s.lineY(0, B.x1) + sp * 1.5);
    zone.forEach((c) => {
      if (c.y1 - c.y0 < sp * 1.8 || c.x1 - c.x0 > sp * 3.5 || c.x1 - c.x0 < sp * 0.8) return;
      if (seen.some((q) => c.x0 >= q.x0 && c.x1 <= q.x1 && c.y0 >= q.y0 && c.y1 <= q.y1)) return;
      const B = boxOf(c, zone, sp), top = s.lineY(0, B.x0), bot = s.lineY(4, B.x0), h = (B.y1 - B.y0 + 1) / sp, w = (B.x1 - B.x0 + 1) / sp;
      let best = null;
      T.forEach((t) => {
        const k = h / t.h;
        if (k < 0.55 || k > 1.15 || Math.abs(w / t.w / k - 1) > 0.3) return;
        // Donde va cada clave: la de sol sobresale por arriba y por abajo; la de fa empieza en la línea de arriba,
        // no baja del pentagrama y lleva sus dos puntos a la derecha, a los lados de la cuarta línea.
        if (t.clef === 'G' && (w < 1.8 || h < 4.5 || B.y0 > top - sp * 0.4 || B.y1 < bot + sp * 0.5)) return;
        if (t.clef === 'F' && (w < 1.5 || h < 2.2 || h > 3.9 || Math.abs(B.y0 - top) > sp * 0.6 || B.y1 > bot || !dots(B))) return;
        const sc = corr(t.b, grid(cl, B.x0, B.y0, B.x1, B.y1, t.gw, t.gh));
        if (!best || sc > best.sc) best = { clef: t.clef, sc, k };
      });
      if (best && best.sc > 0.6) { seen.push(B); out.push({ staff: i, clef: best.clef, x: B.x0, x1: B.x1, y0: B.y0, y1: B.y1, sc: best.sc }); }
    });
  });
  return out;
}
