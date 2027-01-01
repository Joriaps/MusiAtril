// Partituras escaneadas: saca la imagen de cada página, la analiza (omrpage.js) y pasa el resultado por el mismo
// análisis musical que las digitales (music.js). Sin async/await: tiene que funcionar en iOS 10.
import { analysePage, buildPage } from './omrpage.js';
import { analyseAll, summarize, partAt } from './music.js';
import { inkOf } from './omr.js';

// Imagen en gris de una página: la imagen escaneada más grande que lleva dentro (a su resolución original);
// si no hay ninguna y estamos en un navegador, se dibuja la página en un lienzo.
export function pageGray(pg, OPS) {
  return rawImage(pg, OPS).then((r) => { const g = r.raw ? fromImage(r.raw) : r.gray && shrink(r.gray); if (g) g.place = r.place; return g; });
}
// Dónde va la imagen dentro de la página (de 0 a 1): muchos escaneos dejan margen alrededor. Se sigue la matriz con la
// que se pinta (sin giros: escaneos normales).
function placeOf(ol, OPS, k, view) {
  let m = [1, 0, 0, 1, 0, 0];
  const st = [], mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  for (let i = 0; i < k; i++) { const f = ol.fnArray[i]; if (f === OPS.save) st.push(m); else if (f === OPS.restore) m = st.pop() || m; else if (f === OPS.transform) m = mul(m, ol.argsArray[i]); }
  const W = (view[2] - view[0]) || 1, H = (view[3] - view[1]) || 1;
  if (Math.abs(m[1]) > 1e-6 || Math.abs(m[2]) > 1e-6 || !m[0] || !m[3]) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: (Math.min(m[4], m[4] + m[0]) - view[0]) / W, y: (view[3] - Math.max(m[5], m[5] + m[3])) / H, w: Math.abs(m[0]) / W, h: Math.abs(m[3]) / H };
}
// La imagen tal cual viene en el PDF ({raw}: sin convertir, para pasarla al proceso aparte) o, si no hay, dibujada ({gray}).
export function rawImage(pg, OPS) {
  return pg.getOperatorList().then((ol) => {
    let best = null, at = 0;
    for (let i = 0; i < ol.fnArray.length; i++) {
      if (ol.fnArray[i] !== OPS.paintImageXObject) continue;
      let im = null;
      try { im = pg.objs.get(ol.argsArray[i][0]); } catch (e) { im = null; }
      if (im && im.data && (!best || im.width * im.height > best.width * best.height)) { best = im; at = i; }
    }
    if (best && best.width * best.height > 250000) return { raw: best, place: placeOf(ol, OPS, at, pg.view || [0, 0, 1, 1]) };
    if (typeof document === 'undefined') return { gray: null };
    // Página dibujada: si el pentagrama sale pequeño se vuelve a dibujar más grande (más nítido que ampliar la imagen).
    return render(pg, 1).then((gray) => { const f = SPT ? spFactor(gray) : 1; return f > 1.15 ? render(pg, f) : gray; })
      .then((gray) => { gray.norm = true; return { gray, place: { x: 0, y: 0, w: 1, h: 1 } }; });
  });
}
export function fromImage(best) {
  const n = best.width * best.height, g = new Uint8Array(n), d = best.data;
  if (best.kind === 1) { // 1 bit por píxel
    const row = (best.width + 7) >> 3;
    for (let y = 0; y < best.height; y++) for (let x = 0; x < best.width; x++) g[y * best.width + x] = (d[y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
  } else {
    const c = best.kind === 2 ? 3 : 4;
    for (let i = 0; i < n; i++) g[i] = (d[i * c] * 0.3 + d[i * c + 1] * 0.59 + d[i * c + 2] * 0.11) | 0;
  }
  return shrink({ w: best.width, h: best.height, g });
}
// Escaneos muy grandes: se reducen (media de cada bloque) a unos MAXW píxeles de ancho; sobra detalle y va mucho más rápido.
export let MAXW = 0; // probado: reducir pierde precisión (Lion 57 → 41 %) y apenas ahorra tiempo
export let MINW = 1300;
export function setMinW(v) { MINW = v; }
export function setMaxW(v) { MAXW = v; }
// Se mide la distancia entre líneas del pentagrama y se amplía la página para que sea de unos SPT píxeles: así todas las
// reglas del lector (en píxeles) trabajan a la misma escala, venga el escaneo con la resolución que venga.
export let SPT = 24, MAXPX = 3000; // probado: 24 px y 3000 de ancho (media 49,7 → 52,9 %; más escala apenas mejora y tarda más)
export function setSpT(v, mx) { SPT = v; if (mx) MAXPX = mx; }
function resize(im, f) {
  const W = Math.round(im.w * f), H = Math.round(im.h * f), g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) { const sy = Math.min(im.h - 1.001, Math.max(0, (y + 0.5) / f - 0.5)), y0 = Math.floor(sy), fy = sy - y0; for (let x = 0; x < W; x++) { const sx = Math.min(im.w - 1.001, Math.max(0, (x + 0.5) / f - 0.5)), x0 = Math.floor(sx), fx = sx - x0, i = y0 * im.w + x0; g[y * W + x] = (im.g[i] * (1 - fx) + im.g[i + 1] * fx) * (1 - fy) + (im.g[i + im.w] * (1 - fx) + im.g[i + im.w + 1] * fx) * fy; } }
  return { w: W, h: H, g };
}
// Cuánto hay que ampliar: la distancia entre líneas es la mediana de los pentagramas encontrados (una portada sin
// pentagramas no se amplía).
export function spFactor(im) {
  const st = inkOf(im).st.map((q) => q.sp).sort((a, b) => a - b), sp = st.length >= 2 && st[st.length >> 1] >= 6 ? st[st.length >> 1] : 0, f = sp ? Math.min(4, SPT / sp, MAXPX / im.w) : 1;
  return f;
}
export function shrink(im) {
  if (im.norm) return im;
  if (SPT) { const f = spFactor(im); return f > 1.15 ? resize(im, f) : im; }
  // Escaneos de muy poca resolución: se amplían al doble (interpolando) para que las líneas finas no desaparezcan.
  if (MINW && im.w < MINW) {
    const W = im.w * 2, H = im.h * 2, g = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) { const sy = Math.min(im.h - 1.001, Math.max(0, (y - 0.5) / 2)), y0 = Math.floor(sy), fy = sy - y0; for (let x = 0; x < W; x++) { const sx = Math.min(im.w - 1.001, Math.max(0, (x - 0.5) / 2)), x0 = Math.floor(sx), fx = sx - x0, i = y0 * im.w + x0; g[y * W + x] = (im.g[i] * (1 - fx) + im.g[i + 1] * fx) * (1 - fy) + (im.g[i + im.w] * (1 - fx) + im.g[i + im.w + 1] * fx) * fy; } }
    return { w: W, h: H, g };
  }
  if (!MAXW || im.w <= MAXW * 1.15) return im;
  const f = im.w / MAXW, W = Math.round(im.w / f), H = Math.round(im.h / f), g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) { const y0 = Math.floor(y * f), y1 = Math.max(y0 + 1, Math.floor((y + 1) * f)); for (let x = 0; x < W; x++) { const x0 = Math.floor(x * f), x1 = Math.max(x0 + 1, Math.floor((x + 1) * f)); let t = 0; for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) t += im.g[yy * im.w + xx]; g[y * W + x] = t / ((y1 - y0) * (x1 - x0)); } }
  return { w: W, h: H, g };
}
// Página dibujada (PDF sin imagen: p. ej. hecho con un programa que dibuja las notas como trazos).
function render(pg, k) {
  const v1 = pg.getViewport({ scale: 1 }), scale = Math.min(3, 2200 / v1.width) * k, vp = pg.getViewport({ scale });
  const cv = document.createElement('canvas');
  cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  return pg.render({ canvasContext: ctx, viewport: vp }).promise.then(() => {
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data, n = cv.width * cv.height, g = new Uint8Array(n);
    for (let i = 0; i < n; i++) g[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) | 0;
    cv.width = cv.height = 1; // suelta la memoria del lienzo (importante en el iPad)
    return { w: Math.round(vp.width), h: Math.round(vp.height), g };
  });
}

// Cabezas dudosas (algo de blanco dentro): si a su compás le falta justo lo que ganaría siendo blanca, lo es.
function fixByRhythm(res, r, full0) {
  const flips = new Set();
  res.forEach((R, pi) => {
    R.st.forEach((s, i) => {
      const full = typeof full0 === 'function' ? full0(pi, i) : full0;
      const bars = R.verts.filter((v) => Math.abs(v.y0 - s.lineY(0, v.x)) < s.sp * 0.6 && Math.abs(v.y1 - s.lineY(4, v.x)) < s.sp * 0.6 && !R.heads.some((h) => h.up === v || h.dn === v)).map((v) => v.x).sort((a, b) => a - b);
      const barOf = (x) => bars.filter((b) => b < x).length;
      // (tras un cambio de compás escrito a mitad de sistema no se sabe lo que dura cada compás: no se toca)
      const tsFrom = Math.min(...(R.tsMid || []).filter((t) => t.staff === i).map((t) => barOf(t.x0)));
      const inStaff = (n) => n.pg === pi && n.y <= R.V0[i] + s.sp * 6 && n.y >= R.V0[i] - s.sp * 10;
      // (no en el piano: suma las notas de cada acorde y no cuadra nunca; su ritmo lo resuelve music.js compás a compás)
      Object.keys(r.voices).filter((id) => !/p$/.test(id)).forEach((id) => {
        const sums = {};
        r.voices[id].filter(inStaff).forEach((n) => { const b = barOf(n.x); sums[b] = (sums[b] || 0) + n.dur; });
        Object.keys(sums).forEach((b) => {
          const miss = full - sums[b];
          if (miss < 0.24 || +b >= tsFrom) return;
          const cand = R.heads.filter((h) => h.staff === i && barOf(h.x) === +b && h.kind === 'llena' && (h.up || h.dn) && h.inner !== undefined && h.inner < 0.97)
            .map((h) => ({ h, n: r.voices[id].filter((n) => inStaff(n) && Math.abs(n.x - (h.up ? h.up.x - s.sp * 1.33 : h.dn ? h.dn.x : h.x)) < s.sp * 0.5)[0] }))
            .filter((c) => c.n && Math.abs(c.n.dur - miss) < 0.01).sort((a, b) => a.h.inner - b.h.inner);
          if (cand.length) flips.add(cand[0].h.id);
        });
      });
    });
  });
  return flips;
}


// Lo que no puede ser por el compás, como lo ve un músico (marcas para buildPage, con el id de la cabeza):
// w: redonda en un compás de menos de cuatro negras (3/4, 6/8, 2/4): es una blanca a la que no se le vio la plica.
// f: corchea suelta cuando al compás le falta justo media negra: era una negra (una letra tocaba la punta de la plica).
// q: silencio de corchea en ese mismo caso: era de negra, partido al borrar las líneas.
// n: blanca con el centro casi lleno cuando el compás se pasa justo una negra: era negra (fotocopia con una mota blanca).
// d: puntillo mucho más pequeño que los de la página que hace que el compás se pase justo lo que vale: era una mota.
// +: una blanca sola en un compás de tres negras: lleva puntillo aunque no se vea.
function fixByMeter(res, r, fullOf) {
  const out = new Set();
  res.forEach((R, pi) => {
    const area = (R.dots || []).map((d) => d.n).filter(Boolean).sort((a, b) => a - b), small = area.length >= 6 ? area[area.length >> 1] * 0.65 : 0;
    R.st.forEach((s, i) => {
      const full = fullOf(pi, i), sp = s.sp;
      const mine = R.heads.filter((h) => h.staff === i && h.gx !== undefined);
      if (full < 4) mine.forEach((h) => { if (h.kind === 'hueca' && !h.up && !h.dn) out.add('w' + h.id); });
      const bars = R.verts.filter((v) => Math.abs(v.y0 - s.lineY(0, v.x)) < sp * 0.6 && Math.abs(v.y1 - s.lineY(4, v.x)) < sp * 0.6 && !R.heads.some((h) => h.up === v || h.dn === v)).map((v) => v.x).sort((a, b) => a - b);
      const barOf = (x) => bars.filter((b) => b < x).length, tsFrom = Math.min(...(R.tsMid || []).filter((t) => t.staff === i).map((t) => barOf(t.x0)));
      Object.keys(r.voices).filter((id) => !/p$/.test(id)).forEach((id) => {
        const B = {}, headOf = (n) => mine.find((h) => Math.abs(h.gx - n.x) < 1 && Math.abs(h.gy - n.y) < 1);
        [].concat(...r.voices[id].map((n) => (n.cont && n.cont.length ? [Object.assign({}, n, { dur: n.dur - n.cont.reduce((a, c) => a + c.dur, 0), cont: null })].concat(n.cont) : [n]))).forEach((n) => { if (n.pg !== pi || n.y > R.V0[i] + sp * 6 || n.y < R.V0[i] - sp * 10) return; const b = barOf(n.x); (B[b] = B[b] || []).push(n); });
        Object.keys(B).forEach((b) => {
          if (+b >= tsFrom) return;
          // (una nota ligada lleva dentro las que siguen: aquí cuenta cada una en su compás)
          const L = B[b].filter((n, k, a) => !k || Math.abs(n.t - a[k - 1].t) > 0.001), diff = L.reduce((a, n) => a + n.dur, 0) - full, eq = (a, c) => Math.abs(a - c) < 0.01;
          // (tras una negra, la corchea suelta será buena y lo que falta, el puntillo de la negra: no se toca)
          if (eq(diff, -0.5)) { const c = L.filter((n) => eq(n.dur, 0.5)), h = c.length === 1 && !c[0].rest && headOf(c[0]), pv = h && L[L.indexOf(c[0]) - 1], hint = pv && !pv.rest && eq(pv.dur, 1); if (h) { if (!hint) mine.filter((o) => o === h || ((h.up || h.dn) && (o.up || o.dn) === (h.up || h.dn))).forEach((o) => out.add('f' + o.id)); } else if (c.length === 1 && c[0].rest) out.add('q' + pi + ':' + i + ':' + Math.round(c[0].x)); }
          if (eq(diff, 1)) { const c = L.filter((n) => !n.rest && eq(n.dur, 2)).map(headOf).filter((h) => h && h.kind === 'hueca' && (h.up || h.dn) && h.inner > 0.6).sort((a, c2) => c2.inner - a.inner); if (c.length) { out.add('n' + c[0].id); return; } }
          if (diff > 0.2) { const c = L.filter((n) => !n.rest && (eq(n.dur, 3) || eq(n.dur, 1.5) || eq(n.dur, 0.75))); if (c.length === 1 && eq(c[0].dur / 3, diff)) { const h = headOf(c[0]), D = h && R.dots.filter((d) => d.head === h); if (D && D.length && D.every((d) => d.n < small)) out.add('d' + h.id); } }
          if (eq(full, 3) && L.length === 1 && !L[0].rest && eq(L[0].dur, 2)) { const h = headOf(L[0]); if (h) out.add('+' + h.id); }
        });
      });
    });
  });
  return out;
}

// De las páginas ya analizadas a la partitura: armadura votada, tamaño de sistema, compás por el ritmo y blancas corregidas.
export const BLANK = { w: 8, h: 8, g: new Uint8Array(64).fill(255) };
const top = (o, cmp) => Object.keys(o).sort(cmp)[0];

// Como un músico: todos los sistemas de una obra repiten el mismo orden de claves (p. ej. sol-sol-sol-fa).
// Se busca ese patrón, se cortan los grupos que juntan varios sistemas y se corrige una clave mal leída.
export function bySystemPattern(As) {
  const clefs = (A, g) => g.map((i) => A.hdr[i].clef === 'G8' ? 'G' : A.hdr[i].clef);
  const cnt = {};
  As.forEach((A) => (A.groups0 || []).forEach((g) => { if (g.length >= 2) { const k = clefs(A, g).join(''); cnt[k] = (cnt[k] || 0) + 1; } }));
  const P = top(cnt, (a, b) => cnt[b] - cnt[a] || b.length - a.length);
  if (!P || cnt[P] < 2) return null;
  const n = P.length, near = (c) => { let d = 0; for (let k = 0; k < n; k++) if (c[k] !== P[k]) d++; return d === 0 || (n >= 3 && d <= Math.max(1, Math.floor(n / 3))); };
  let fixed = 0, split = 0;
  As.forEach((A) => {
    if (!A.groups0) return;
    const out = [], keep = new Set();
    A.groups0.forEach((g) => {
      const c = clefs(A, g);
      if (g.length === n) { out.push(g); if (near(c)) g.forEach((i, k) => { if (c[k] !== P[k]) { A.hdr[i].clef = P[k]; fixed++; } }); return; }
      // (voz y piano: un sistema entero aunque la obra empiece con el piano solo; el piano, al final y una sola vez)
      const pp = (A.piano || []), onePiano = g.length > n && g.filter((i) => pp.indexOf(i) >= 0).length === 2 && pp.indexOf(g[g.length - 1]) >= 0 && pp.indexOf(g[g.length - 2]) >= 0;
      // (solistas encima del sistema de siempre: el patrón entero abajo y hasta tres pentagramas más arriba)
      const soloists = g.length > n && g.length <= n + 3 && near(c.slice(g.length - n)) && !near(c.slice(0, n));
      if (onePiano || A.byPeriod || soloists || g.sure) keep.add(g); // (o la página dice su tamaño de sistema por la repetición de las claves)
      if (g.length < n || onePiano || A.byPeriod || soloists || g.sure) { out.push(g); return; }
      // Grupo con varios sistemas: se cortan trozos del tamaño del patrón donde encaje.
      let k = 0, rest = [];
      while (k < g.length) {
        if (k + n <= g.length && near(c.slice(k, k + n))) {
          if (rest.length) { out.push(rest); rest = []; }
          const part = g.slice(k, k + n); part.forEach((i, j) => { if (c[k + j] !== P[j]) { A.hdr[i].clef = P[j]; fixed++; } });
          out.push(part); split++; k += n;
        } else rest.push(g[k++]);
      }
      if (rest.length) out.push(rest);
    });
    // Trozos sueltos seguidos que juntos forman el patrón: un sistema. Y nada más largo que el patrón.
    // (pero no dos trozos con su piano cada uno: son dos sistemas de voz y piano)
    const fin = [], hasP = (x) => x.some((i) => (A.piano || []).indexOf(i) >= 0);
    out.forEach((g) => { const prev = fin[fin.length - 1]; if (prev && prev.length < n && !keep.has(g) && !keep.has(prev) && !(hasP(prev) && hasP(g)) && prev.length + g.length === n && near(clefs(A, prev.concat(g)))) { fin[fin.length - 1] = prev.concat(g); } else fin.push(g); });
    A.groups0 = [].concat(...fin.map((g) => (g.length > n && !keep.has(g) ? Array.from({ length: Math.ceil(g.length / n) }, (_, k) => g.slice(k * n, (k + 1) * n)) : [g])));
  });
  // La clave de sol con un 8 debajo (tenor) se confunde con la de sol: si en ese sitio del sistema aparece a menudo, va en todos.
  let g8 = 0;
  for (let k = 0; k < n; k++) {
    if (P[k] !== 'G') continue;
    let a = 0, b = 0;
    As.forEach((A) => (A.groups0 || []).forEach((g) => { if (g.length === n) { if (A.hdr[g[k]].clef === 'G8') a++; else b++; } }));
    if (a && a >= (a + b) * 0.25) As.forEach((A) => (A.groups0 || []).forEach((g) => { if (g.length === n && A.hdr[g[k]].clef !== 'G8') { A.hdr[g[k]].clef = 'G8'; g8++; } }));
  }
  return { P, fixed, split, g8 };
}

// Armadura de cada sistema, como un músico: la que marcan sus pentagramas, contrastada con el sistema de antes y
// el de después (un pentagrama o un sistema mal leído no la cambia; un cambio de número de la obra, que sigue, sí).
// Lo que casi no se lee (una portada o un texto tomados por pentagramas) no vota: lleva la del sistema de antes.
// Devuelve, por página, la armadura de cada pentagrama (los que no van en ningún sistema, la de la obra).
export function keysBySystem(As, key) {
  const all = [];
  As.forEach((A, p) => (A.groups0 || []).forEach((g) => {
    const d = {}; let T = 0;
    g.forEach((i) => { const k = A.hdr[i] && A.hdr[i].key; if (k && k.score > 0) { d[k.key] = (d[k.key] || 0) + k.score; T += k.score; } });
    const c = Math.min(1, T); Object.keys(d).forEach((k) => { d[k] *= c / T; }); // (un pentagrama suelto pesa menos)
    all.push({ p, g, d, ok: T >= 0.3 });
  }));
  const seq = all.filter((s) => s.ok), out = As.map((A) => (A.st || []).map(() => key));
  seq.forEach((s, j) => {
    const sc = {}, add = (o, w) => { if (o) Object.keys(o.d).forEach((k) => { sc[k] = (sc[k] || 0) + o.d[k] * w; }); };
    add(s, 1); add(seq[j - 1], 0.6); add(seq[j + 1], 0.6); add(seq[j - 2], 0.3); add(seq[j + 2], 0.3);
    s.k = +top(sc, (a, b) => sc[b] - sc[a] || (+a === key ? -1 : +b === key ? 1 : 0));
  });
  let last = seq.length ? seq[0].k : key;
  all.forEach((s) => { if (s.ok) last = s.k; s.g.forEach((i) => { out[s.p][i] = last; }); });
  return out;
}

// Pasada por toda la obra antes de leer: las páginas de música salen todas con el mismo tamaño de pentagrama
// (se escalan a SPT). Una portada con dibujos, una página de texto o el reverso que se transparenta dan
// «pentagramas» de rayas muy juntas: si su espacio entre líneas no llega a 0,4 del de las páginas de música,
// esa página se deja vacía (así no salen notas, armaduras ni compases inventados). Con una sola página no se compara.
export function musicPages(As) {
  const med = (A) => { const s = (A.st || []).map((x) => x.sp).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
  const ref = Math.max(0, ...As.filter((A) => A.st && A.st.length >= 2).map(med));
  return As.map((A) => {
    if (!A.st || !A.st.length || !(med(A) < ref * 0.4)) return A;
    return analysePage(BLANK);
  });
}

// Compás de cada sistema, como la armadura: lo que suman casi todos sus compases (leídos de prueba en 4/4),
// contrastado con los sistemas de al lado. En una obra larga cada número puede ir en su compás (4/4, 3/4, 6/8…).
// Votan las voces (lo que suma cada compás) y el piano (con qué duración se llena justo cada compás, de la primera nota a
// la última: opts.pianoFit de music.js; lo que suma en esta lectura de prueba no dice nada, se le hace durar el 4/4).
// Un compás escrito al empezar un sistema en todos sus pentagramas es un número nuevo: los sistemas de antes no cuentan, y
// si es una «C» manda ella (4/4 o 2/2: cuatro negras).
// Devuelve 'pág:sistema' → duración del compás en negras (solo donde no es la de la obra).
export function barsBySystem(r1, bar, OK, fit, bound) {
  const per = {}, sysOf = (k) => k.slice(k.indexOf('|') + 1).split(':').slice(0, 2).join(':');
  Object.keys(r1.barSum).forEach((k) => {
    if (fit && /p\|/.test(k)) return;
    const q = Math.round(r1.barSum[k] * 4) / 4, o = per[sysOf(k)] = per[sysOf(k)] || { n: 0, c: {} }; o.n++;
    if (OK.indexOf(q) >= 0) o.c[q] = (o.c[q] || 0) + 1;
  });
  Object.keys(fit || {}).forEach((sy) => { const o = per[sy] = per[sy] || { n: 0, c: {} }; o.n += fit[sy].n; Object.keys(fit[sy].fit).forEach((q) => { o.c[q] = (o.c[q] || 0) + fit[sy].fit[q]; }); });
  const keys = Object.keys(per).sort((a, b) => { const x = a.split(':'), y = b.split(':'); return x[0] - y[0] || x[1] - y[1]; });
  const seg = {}, seg0 = {}; let n = 0; keys.forEach((k) => { if (bound && bound.has(k)) { n++; seg0[n] = k; } seg[k] = n; });
  const seq = keys.map((sy) => { const o = per[sy], w = o.n ? Math.min(1, o.n / 4) / o.n : 0, d = {}; Object.keys(o.c).forEach((q) => { d[q] = o.c[q] * w; }); return { sy, d }; });
  const out = {};
  seq.forEach((o, j) => {
    const sc = {}, add = (x, w) => { if (x && seg[x.sy] === seg[o.sy]) Object.keys(x.d).forEach((q) => { sc[q] = (sc[q] || 0) + x.d[q] * w; }); };
    if (fit) { add(o, 1); [1, 2, 3].forEach((d) => { add(seq[j - d], 1 - d * 0.2); add(seq[j + d], 1 - d * 0.2); }); }
    else { add(o, 1); add(seq[j - 1], 0.6); add(seq[j + 1], 0.6); add(seq[j - 2], 0.3); add(seq[j + 2], 0.3); }
    const c = bound && bound.get(seg0[seg[o.sy]]);
    const q = c || +top(sc, (a, b) => sc[b] - sc[a] || (+a === bar ? -1 : +b === bar ? 1 : 0));
    if (q && q !== bar) out[o.sy] = q;
  });
  return out;
}
export function barsByVoices(r) {
  const per = {}, out = {};
  Object.keys(r.barSum).forEach((k) => { const b = k.slice(k.indexOf('|') + 1); (per[b] = per[b] || []).push(Math.round(r.barSum[k] * 4) / 4); });
  Object.keys(per).forEach((b) => {
    const F = r.sysFull[b.split(':').slice(0, 2).join(':')], v = per[b], c = {};
    v.forEach((q) => { c[q] = (c[q] || 0) + 1; });
    const q = +top(c, (a, b2) => c[b2] - c[a]);
    if (c[q] >= 2 && c[q] >= v.length * 0.6 && Math.abs(q - F) > 0.01 && Math.abs(q - 2 * F) > 0.01 && Math.abs(q - F / 2) > 0.01 && q >= 1 && q <= 6 && Math.abs(q * 2 - Math.round(q * 2)) < 0.01) out[b] = q;
  });
  return out;
}
const meterOfBar = (q) => (q === 1.5 ? [3, 8] : q % 1 ? [Math.round(q * 2), 8] : [q, 4]);

export function scoreFromAnalyses(As0) {
  const As = musicPages(As0), pat = bySystemPattern(As);
  As.forEach((A, p) => { A.pg = p; });
  let res = As.map((A) => buildPage(A));
  const votes = {}, sizes = {};
  res.forEach((R) => Object.keys(R.info.votes || {}).forEach((k) => { votes[k] = (votes[k] || 0) + R.info.votes[k]; }));
  const key = +(top(votes, (a, b) => votes[b] - votes[a]) || 0);
  res.forEach((R) => String(R.info.systems || '').split('+').filter(Boolean).forEach((n) => { sizes[n] = (sizes[n] || 0) + 1; }));
  let sysSize = +(top(sizes, (a, b) => sizes[b] - sizes[a] || b - a) || 0);
  // Si casi no se ven las líneas que unen los sistemas (salen de uno en uno), lo dice la repetición de las claves.
  if (sysSize <= 1) { const per = {}; As.forEach((A) => { if (A.sysPeriod) per[A.sysPeriod] = (per[A.sysPeriod] || 0) + 1; }); const p = +(top(per, (a, b) => per[b] - per[a] || b - a) || 0); if (p > 1) sysSize = p; }
  const keys = keysBySystem(As, key);
  res = As.map((A, p) => buildPage(A, keys[p], null, sysSize));
  const pages = () => res.map((R) => R.page);
  const pianoFit = {}, r1 = analyseAll(pages(), { beats: 4, beatType: 4, voicesSeq: true, pianoFit }), cnt = {}; // (el compás, con lo que suma cada voz leída nota a nota: sin ajustar a nada)
  Object.keys(r1.barSum).forEach((k) => { const q = Math.round(r1.barSum[k] * 4) / 4; cnt[q] = (cnt[q] || 0) + 1; });
  // Solo compases que existen (en negras): 3/8, 2/4, 3/4, 4/4, 9/8, 5/4, 6/4 o 12/8.
  const OK = [1.5, 2, 3, 4, 4.5, 5, 6];
  Object.keys(cnt).forEach((q) => { if (OK.indexOf(+q) < 0) delete cnt[q]; });
  const bar = +top(cnt, (a, b) => cnt[b] - cnt[a]) || 4;
  let meter = meterOfBar(bar);
  // La cifra de abajo, leída en la primera página que tenga compás escrito (mayoría de sus pentagramas):
  // con la duración que da el ritmo sale la de arriba (3 negras con un 8 abajo = 6/8).
  const first = As.find((A) => (A.hdr || []).some((h) => h.tsBot));
  if (first) {
    const bv = {}; first.hdr.forEach((h) => { if (h.tsBot) bv[h.tsBot] = (bv[h.tsBot] || 0) + 1; });
    const bot = +top(bv, (a, b) => bv[b] - bv[a]), t = bar * bot / 4;
    if (bot && Math.abs(t - Math.round(t)) < 0.01 && [2, 3, 4, 5, 6, 7, 9, 12].indexOf(Math.round(t)) >= 0) meter = [Math.round(t), bot];
  }
  const bound = new Map(); // sistema con compás escrito en (casi) todos sus pentagramas → 4 (negras por compás) si es una «C» o «C» partida, si no 0
  res.forEach((R, pi) => R.page.systems.forEach((sy, si) => { const H = sy.map((q) => (As[pi].hdr || [])[R.page.staves.indexOf(q)]).filter(Boolean), T = H.filter((h) => h.time); if (H.length && (H.length <= 3 ? T.length === H.length : T.length >= H.length * 0.75)) { const cs = T.filter((h) => h.tsBox && h.tsBox.c); bound.set(pi + ':' + si, cs.length === T.length ? 4 : 0); } }));
  const full = meter[0] * 4 / meter[1], sysBar = barsBySystem(r1, bar, OK, pianoFit, bound);
  const meterOf = Object.keys(sysBar).length ? (pi, si) => (sysBar[pi + ':' + si] ? meterOfBar(sysBar[pi + ':' + si]) : meter) : null;
  const opts = { beats: meter[0], beatType: meter[1], meterOf };
  const flips = new Set();
  for (let it = 0; it < 3; it++) {
    const r = analyseAll(pages(), Object.assign({}, opts, { voicesSeq: true })); // (blancas y negras corregidas por lo que suma cada voz nota a nota)
    let added = 0;
    const fullOf = (pi, i) => { const P = res[pi].page, si = P.systems.findIndex((sy) => sy.indexOf(P.staves[i]) >= 0); return r.sysFull[pi + ':' + si] || full; };
    [...fixByRhythm(res, r, fullOf), ...fixByMeter(res, r, fullOf)].forEach((x) => { if (!flips.has(x)) { flips.add(x); added++; } });
    if (!added) break;
    res = As.map((A, p) => buildPage(A, keys[p], flips, sysSize));
  }
  // Como un músico: si en un compás casi todas las voces suman lo mismo, y no es lo del compás del sistema, ese compás
  // dura eso (obras que alternan 5/8 y 6/8, un 2/4 suelto en un 4/4…). Nunca el doble ni la mitad (eso es una barra
  // que no se vio o que sobra), y solo duraciones que existen.
  const barQ = barsByVoices(analyseAll(pages(), Object.assign({}, opts, { voicesSeq: true })));
  if (Object.keys(barQ).length) opts.barQ = (pi, si, bi) => barQ[pi + ':' + si + ':' + bi];
  const s = summarize(pages(), Object.assign({}, opts, { voicesSeq: true }));
  s.escaneada = true;
  return { s, key, keys, meter, meterOf, sysBar, res, flips, pat };
}

// Partitura escaneada entera (pdf.js). onStep(i, n) para ir diciendo por qué página va.
// En el navegador el análisis va en un proceso aparte (omr-worker.js): así no corta la música mientras se lee el resto.
// Si no se puede (o falla), se hace aquí como antes.
export function readScanned(pdf, OPS, onStep, onPart) {
  let w = null;
  try { if (typeof window !== 'undefined' && window.Worker) w = new window.Worker('omr-worker.js'); } catch (e) { w = null; }
  if (!w) return readHere(pdf, OPS, onStep, onPart);
  return readApart(w, pdf, OPS, onStep, onPart).then((s) => { w.terminate(); return s; }, (e) => {
    w.terminate();
    if (e && e.apart) return readHere(pdf, OPS, onStep, onPart); // el proceso aparte no arrancó: aquí
    throw e;
  });
}
function readApart(w, pdf, OPS, onStep, onPart) {
  const n = pdf.numPages, waiting = {};
  let seq = 0, started = false;
  const ask = (msg, transfer) => new Promise((ok, ko) => { const id = ++seq; waiting[id] = { ok, ko }; msg.id = id; w.postMessage(msg, transfer || []); });
  w.onmessage = (e) => { const d = e.data, q = waiting[d.id]; if (!q) return; delete waiting[d.id]; started = true; if (d.error) q.ko(new Error(d.error)); else q.ok(d); };
  w.onerror = (e) => { const err = new Error((e && e.message) || 'el proceso aparte ha fallado'); err.apart = !started; Object.keys(waiting).forEach((k) => { waiting[k].ko(err); delete waiting[k]; }); if (e && e.preventDefault) e.preventDefault(); };
  // Imagen de una página lista para mandar (copia de los datos: se pasan sin copiar otra vez).
  const get = (i) => pdf.getPage(i).then((pg) => rawImage(pg, OPS).then((r) => {
    let msg, tr;
    if (r.raw) { const data = new Uint8Array(r.raw.data); msg = { type: 'page', place: r.place, raw: { width: r.raw.width, height: r.raw.height, kind: r.raw.kind, data } }; tr = [data.buffer]; }
    else if (r.gray) { msg = { type: 'page', place: r.place, gray: r.gray }; tr = [r.gray.g.buffer]; } else msg = { type: 'page' };
    try { pg.cleanup(); } catch (e) { /* nada */ }
    return { msg, tr };
  }));
  // De una en una, pero la siguiente se va sacando del PDF mientras se analiza la actual.
  let p = Promise.resolve(), next = get(1);
  for (let i = 1; i <= n; i++) {
    p = p.then(() => next).then((pp) => {
      if (onStep) onStep(i, n);
      const done = ask(pp.msg, pp.tr);
      next = i < n ? get(i + 1) : null;
      return done;
    }).then(() => {
      if (onPart && partAt(i, n)) return ask({ type: 'score' }).then((d) => { if (d.s && d.s.voces && d.s.voces.length) onPart(d.s, i, n); });
      return null;
    });
  }
  return p.then(() => ask({ type: 'score' })).then((d) => d.s);
}
function readHere(pdf, OPS, onStep, onPart) {
  const As = [];
  let p = Promise.resolve();
  for (let i = 1; i <= pdf.numPages; i++) {
    p = p.then(() => { if (onStep) onStep(i, pdf.numPages); return pdf.getPage(i); })
      .then((pg) => pageGray(pg, OPS).then((img) => {
        // Se deja respirar al navegador entre página y página (el análisis bloquea un momento).
        return new Promise((ok) => setTimeout(ok, 0)).then(() => {
          As.push(analysePage(img || BLANK)); // sin imagen: página vacía (así los números de página cuadran)
          try { pg.cleanup(); } catch (e) { /* nada */ }
          // Obras largas: se puede empezar a escuchar con lo leído (cada vez más páginas).
          if (onPart && partAt(As.length, pdf.numPages)) { const part = scoreFromAnalyses(As).s; if (part.voces && part.voces.length) onPart(part, As.length, pdf.numPages); }
        });
      }));
  }
  return p.then(() => scoreFromAnalyses(As).s);
}
