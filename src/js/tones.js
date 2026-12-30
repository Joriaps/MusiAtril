// «Dar los tonos»: la primera nota de cada voz en el primer sistema donde canta el coro. Va aparte del lector de la
// partitura entera porque aquí solo cuentan unas pocas notas y tienen que estar bien: la armadura se lee otra vez en todos
// los pentagramas, cada cabeza se comprueba en la imagen y se busca de nuevo donde entran las demás voces. Lo que no
// queda claro se marca (doubt) para que en pantalla se pida comprobarlo.
// Sin async/await: tiene que funcionar en iOS 10.
import { bySystemPattern, musicPages } from './omrscore.js';
import { buildPage } from './omrpage.js';
import { integral } from './omr.js';

const TOPLINE = { G: 38, G8: 31, F: 26, C: 32 }; // nota de la línea de arriba contando notas naturales (Do0 = 0): Fa5, Fa4, La3, Sol4
const KEYPOS = { G: { s: [0, 3, -1, 2, 5, 1, 4], f: [4, 1, 5, 2, 6, 3, 7] }, F: { s: [2, 5, 1, 4, 7, 3, 6], f: [6, 3, 7, 4, 8, 5, 9] }, C: { s: [1, 4, 0, 3, 6, 2, 5], f: [5, 2, 6, 3, 7, 4, 8] } };
const SEMI = [0, 2, 4, 5, 7, 9, 11], SHARPS = [3, 0, 4, 1, 5, 2, 6], FLATS = [6, 2, 5, 1, 4, 0, 3];
const midiOf = (dia, alt) => 12 * (Math.floor(dia / 7) + 1) + SEMI[dia % 7] + alt;
const altOf = (dia, key) => (key > 0 && SHARPS.slice(0, key).indexOf(dia % 7) >= 0 ? 1 : key < 0 && FLATS.slice(0, -key).indexOf(dia % 7) >= 0 ? -1 : 0);
const med = (v) => { const a = v.slice().sort((x, y) => x - y); return a[a.length >> 1]; };

// Alteraciones de la armadura una a una, cada una en su sitio y con separación libre (en unas ediciones van muy juntas y en
// otras sueltas). Devuelve lo que se ve de sostenidos y de bemoles: [{v: tinta, x}].
// (heads: las negras con plica larga; en una obra sin armadura la primera nota, con su plica, parecía un bemol)
function chain(cl, s, clef, from, to, heads) {
  const ink = integral(cl), sp = s.sp, P = KEYPOS[clef === 'G8' ? 'G' : clef] || KEYPOS.G, out = {};
  const b0 = (x, st, fl) => { const y = s.lineY(0, x) + st * sp / 2; return fl ? ink(x - sp * 0.3, y - sp * 1.5, x + sp * 0.35, y + sp * 0.45) : ink(x - sp * 0.35, y - sp, x + sp * 0.35, y + sp); };
  const box = (x, st, fl) => b0(x, st, fl) - 0.8 * Math.max(b0(x, st - 4, fl), b0(x, st + 4, fl));
  ['s', 'f'].forEach((t) => {
    const v = [];
    for (let n = 0; n < 7; n++) {
      const prev = v.length ? v[v.length - 1].x : null, z = Math.min(to, prev === null ? from + sp * 3 : prev + sp * 1.9);
      let bv = 0, bx = 0;
      for (let x = prev === null ? from + sp * 0.2 : prev + sp * 0.5; x <= z; x += sp * 0.08) { if (heads.some((h) => Math.abs(h.x - x) < sp * 0.95)) break; const q = box(x, P[t][n], t === 'f'); if (q > bv) { bv = q; bx = x; } }
      const mean = v.reduce((a, q) => a + q.v, 0) / (v.length || 1);
      if (bv < 0.15 || (v.length && bv < mean * 0.45)) break;
      v.push({ v: bv, x: bx });
    }
    out[t] = v;
  });
  return out;
}
const sum = (v) => v.reduce((a, q) => a + q.v, 0);
// Cuánto cuadra una armadura con lo visto en un pentagrama.
function fits(c, key) {
  if (!key) return -Math.max(sum(c.s), sum(c.f));
  const v = key > 0 ? c.s : c.f, n = Math.abs(key);
  let t = 0; for (let k = 0; k < n; k++) t += v[k] ? v[k].v : -0.3;
  return Math.max(-0.35, t - sum(v.slice(n))); // (un pentagrama donde casi no se ve la armadura no manda sobre los demás)
}

// Barra de compás (o de repetición, gruesa) en esa columna: tinta seguida justo de la línea de arriba a la de abajo.
function barAt(cl, s, x) {
  const sp = s.sp;
  for (let xx = Math.round(x - sp * 0.95); xx <= x + sp * 0.95; xx++) {
    const t = Math.round(s.lineY(0, xx)), b = Math.round(s.lineY(4, xx)); let miss = 0;
    for (let y = t; y <= b; y++) if (!cl.b[y * cl.w + xx]) miss++;
    if (miss > (b - t) * 0.06) continue;
    let u = 0, d = 0; while (cl.b[(t - 1 - u) * cl.w + xx]) u++; while (cl.b[(b + 1 + d) * cl.w + xx]) d++;
    if (u < sp * 0.4 && d < sp * 0.4) return true;
    if (u > sp * 4 || d > sp * 4) return true; // (barra que sigue hasta el pentagrama de al lado)
  }
  return false;
}
// ¿Hay un trazo vertical seguido de 2,4 espacios o más a esa altura?
function stemAt(cl, s, x) {
  const sp = s.sp;
  for (let xx = Math.round(x - sp * 0.7); xx <= x + sp * 0.7; xx++) { let run = 0; for (let y = Math.round(s.lineY(0, xx) - sp * 3); y < s.lineY(4, xx) + sp * 3; y++) { if (cl.b[y * cl.w + xx]) { if (++run > sp * 2.4) return true; } else run = 0; } }
  return false;
}
// Redonda (sin plica): óvalo con tinta por los cuatro lados y blanco en medio. Un silencio de compás es un bloque lleno
// colgado de una línea: le falta media vuelta.
function whole(im, s, h) {
  const sp = s.sp, I = integral(im.bin), y = s.lineY(0, h.x) + h.step * sp / 2, q = (dx, dy) => I(h.x + dx * sp - sp * 0.14, y + dy * sp - sp * 0.12, h.x + dx * sp + sp * 0.14, y + dy * sp + sp * 0.12);
  const side = Math.min(Math.max(q(-0.62, 0), q(-0.75, 0), q(-0.5, 0)), Math.max(q(0.62, 0), q(0.75, 0), q(0.5, 0)));
  const diag = [[-0.45, -0.32], [0.45, -0.32], [-0.45, 0.32], [0.45, 0.32]].map(([a, b]) => Math.max(q(a, b), q(a * 1.25, b), q(a, b * 0.75))).sort((a, b) => a - b);
  const hole = Math.max(I(h.x - sp * 0.12, y - sp * 0.24, h.x + sp * 0.12, y - sp * 0.1), I(h.x - sp * 0.12, y + sp * 0.1, h.x + sp * 0.12, y + sp * 0.24));
  return side > 0.45 && diag[0] > 0.35 && hole < 0.6;
}
function ledger(im, s, h) {
  const sp = s.sp, n = h.step < 0 ? Math.floor(-h.step / 2) : Math.floor((h.step - 8) / 2);
  for (let k = 1; k <= n; k++) { const y = h.step < 0 ? s.lineY(0, h.x) - sp * k : s.lineY(4, h.x) + sp * k, I = integral(im.bin); let m = 0; for (let d = -3; d <= 3; d++) m = Math.max(m, I(h.x - sp * 0.8, y + d, h.x + sp * 0.8, y + d + 1)); if (m < 0.7) return false; }
  return true;
}

// Cabezas de verdad de un pentagrama a partir de la columna «end» (donde acaban clave, armadura y compás).
// (again: cabeza que el lector general desechó; solo vale si la segunda mirada da esa misma altura como la mejor)
function credible(A, i, end) {
  const s = A.st[i], sp = s.sp, im = A.im, old = A.hdr[i].end + sp * 0.3;
  const all = A.heads.filter((h) => h.staff === i && h.x > end + sp * 0.3).concat(im.heads0.filter((h) => h.staff === i && h.x > end + sp * 0.3 && (h.x <= old || ((h.up || h.dn) && !A.heads.some((o) => o.staff === i && Math.abs(o.x - h.x) < sp * 0.8))) && ledger(im, s, h)).map((h) => (h.x > old ? Object.assign({}, h, { again: true }) : h)));
  const own = all.filter((h) => !h.fake && !h.rest && h.step >= -8 && h.step <= 15 && !barAt(im.cl, s, h.x)).sort((a, b) => a.x - b.x);
  const stem = (h) => h.up || h.dn, near = (h) => own.some((o) => o !== h && stem(o) && Math.abs(o.x - h.x) < sp * 1.3);
  return own.filter((h) => stem(h) || (h.kind === 'hueca' ? whole(im, s, h) : near(h)));
}

// Segunda mirada en una columna concreta (donde entra otra voz) por si se escapó la nota: óvalo lleno, o contorno entero con
// hueco, y pegado a él un trazo vertical largo. Devuelve la mejor cabeza de cada altura, con su plica (arriba, abajo o las dos).
function look(im, s, X) {
  const sp = s.sp, B = integral(im.bin), C = integral(im.cl), { w, b } = im.bin, out = [];
  const EL = []; for (let k = 0; k < 20; k++) { const t = k / 20 * Math.PI * 2, r = -0.35; EL.push([Math.cos(t) * Math.cos(r), Math.cos(t) * Math.sin(r), -Math.sin(t) * Math.sin(r), Math.sin(t) * Math.cos(r)]); }
  const at = (x, y, rx, ry) => { let n = 0; EL.forEach((e) => { const px = x + (e[0] * rx + e[2] * ry) * sp, py = y + (e[1] * rx + e[3] * ry) * sp; if (B(px - 1, py - 1, px + 2, py + 2) > 0.3) n++; }); return n / 20; };
  const run = (x, y, d) => { let n = 0, miss = 0; x = Math.round(x); y = Math.round(y); while (miss <= sp * 0.12 && n < sp * 6) { if (b[y * w + x] || b[y * w + x + 1] || b[y * w + x - 1]) miss = 0; else miss++; y += d; n++; } return (n - miss) / sp; };
  for (let step = -4; step <= 13; step++) {
    let best = null;
    for (let x = X - sp; x <= X + sp; x += Math.max(1, sp * 0.06)) {
      const y = s.lineY(0, x) + step * sp / 2, o1 = Math.max(at(x, y, 0.52, 0.36), at(x, y, 0.58, 0.4)), core = C(x - sp * 0.2, y - sp * 0.16, x + sp * 0.2, y + sp * 0.16), full = B(x - sp * 0.42, y - sp * 0.26, x + sp * 0.42, y + sp * 0.26);
      const out1 = Math.max(C(x - sp * 1.15, y - sp * 0.15, x - sp * 0.85, y + sp * 0.15), C(x + sp * 0.85, y - sp * 0.15, x + sp * 1.15, y + sp * 0.15));
      if (o1 < 0.85 || out1 > 0.7) continue;
      const kind = full > 0.85 ? 'llena' : core < 0.45 ? 'hueca' : null; if (!kind) continue;
      let up = 0, dn = 0; for (let d = 0.4; d <= 0.8; d += 0.06) { up = Math.max(up, run(x + d * sp, y - sp * 0.2, -1)); dn = Math.max(dn, run(x - d * sp, y + sp * 0.2, 1)); }
      if (up < 2.2 && dn < 2.2) continue;
      const v = o1 + (kind === 'llena' ? full : 1 - core) * 0.6 - out1 * 0.3;
      if (!best || v > best.v) best = { staff: s.i, step, x, y, kind, v, up: up >= 2.2, dn: dn >= 2.2, look: true };
    }
    if (best) out.push(best);
  }
  // (una cabeza se ve también medio paso más arriba o más abajo: la mejor)
  const L = out.sort((a, c) => c.v - a.v).filter((h, k, all) => !all.slice(0, k).some((o) => Math.abs(o.step - h.step) <= 1 && Math.abs(o.x - h.x) < sp * 0.7)).filter((h, k, all) => h.v > all[0].v - 0.45);
  L.raw = out; return L;
}

// El 8 del tenor debajo de una clave de sol: su cola llega a 1,8 espacios por debajo del pentagrama; con el 8 (suelto o
// pegado), la tinta sigue hasta 2,3 o más, estrecha y centrada.
function eight(im, s, h) {
  const sp = s.sp, { w, b } = im.bin, a = Math.round(h.cs), z = Math.round(h.ce);
  let gap = 0, last = 0, wide = 0;
  for (let y = Math.round(s.lineY(4, a) + sp * 0.35); gap < sp * 0.55 && y < im.bin.h; y++) {
    let x0 = 0, x1 = -1; for (let x = a; x <= z; x++) if (b[y * w + x]) { if (x1 < 0) x0 = x; x1 = x; }
    const d = (y - s.lineY(4, a)) / sp; if (d > 3.8) return false;
    if (x1 - x0 >= sp * 0.25) { gap = 0; last = d; if (d > 1.75) wide = Math.max(wide, (x1 - x0) / sp); } else gap++;
  }
  return last > 2.1 && wide > 0.35 && wide < 1.35;
}
// ¿Hay otro pentagrama por encima del primero que no se vio (líneas casi borradas)? Cinco filas a la misma distancia con
// bastante tinta a todo lo ancho.
function above(A, s) {
  const sp = s.sp, I = integral(A.im.bin), W = A.im.bin.w, x0 = W * 0.2, x1 = W * 0.9, row = (y) => { let m = 0; for (let d = -2; d <= 2; d++) { let t = 0; for (let k = 0; k < 14; k++) { const a = x0 + (x1 - x0) * k / 14; if (I(a, y + d, a + (x1 - x0) / 14, y + d + 1) > 0.18) t++; } m = Math.max(m, t / 14); } return m; };
  for (let y = sp * 2; y + sp * 9 < s.lineY(0, W / 2); y += 3) { let lo = 1; for (let l = 0; l < 5 && lo >= 0.6; l++) lo = Math.min(lo, row(y + l * sp)); if (lo < 0.6) continue; let mid = 0; for (let l = 0; l < 4; l++) mid = Math.max(mid, row(y + (l + 0.5) * sp)); if (mid < lo * 0.5) return true; }
  return false;
}

// ¿Hay letra debajo de la nota? Los pentagramas que cantan la llevan; los instrumentos y el piano, no.
function lyric(A, i, h) {
  const s = A.st[i], sp = s.sp, n = A.st[i + 1], I = integral(A.im.cl), y0 = Math.max(s.lineY(4, h.x) + sp * 1.3, h.y + sp * (h.dn ? 3.9 : 1)), y1 = Math.min(s.lineY(4, h.x) + sp * 7, n ? n.lineY(0, h.x) - sp * 1.2 : 1e9);
  // Renglón de letra: una franja de más o menos un espacio con tinta a trozos a lo ancho (ni raya seguida ni casi vacía).
  let best = 0;
  for (let y = y0; y + sp * 0.9 <= y1; y += sp * 0.2) {
    let on = 0, off = 0; for (let x = h.x - sp * 1.5; x < h.x + sp * 2.5; x += sp * 0.25) { const v = I(x, y, x + sp * 0.25, y + sp * 0.9); if (v > 0.12 && v < 0.85) on++; else off++; }
    best = Math.max(best, on / (on + off));
  }
  return best;
}

// ¿Es de verdad un compás escrito? Tiene tinta a lo ancho arriba y abajo; una nota con la plica hacia arriba, solo abajo.
function digits(cl, s, t) {
  const sp = s.sp, wide = (a, b) => { let n = 0; for (let x = Math.round(t.x0 - sp * 0.2); x <= t.x1 + sp * 0.2; x++) { let on = 0; for (let y = Math.round(s.lineY(0, x) + a * sp); y < s.lineY(0, x) + b * sp; y++) on += cl.b[y * cl.w + x]; if (on > 1) n++; } return n / sp; };
  return wide(0.25, 1.75) > 0.55 && wide(2.25, 3.75) > 0.55;
}
// (only: {pg, q}, para probar con cualquier sistema como si fuera el primero)
export function entry(As0, dbg, only) {
  const As = musicPages(As0); bySystemPattern(As);
  const sizes = {}; As.forEach((A) => (A.groups0 || []).forEach((g) => { sizes[g.length] = (sizes[g.length] || 0) + 1; }));
  const size = +(Object.keys(sizes).sort((a, b) => sizes[b] - sizes[a] || b - a)[0] || 0);
  // ¿Coro con piano? (algún sistema de tres o más pentagramas acaba en los dos del piano)
  const withPiano = As.some((A) => (A.groups0 || []).some((g) => g.length >= 3 && A.piano.indexOf(g[g.length - 1]) >= 0));
  for (let p = 0; p < As.length; p++) {
    const A = As[p]; if (!A.st || !A.st.length || !A.im) continue;
    const P = buildPage(A, 0, null, size).page, W = med(A.st.map((s) => s.x1 - s.x0));
    // (fuera el título o las tesituras tomados por pentagrama: mucho más estrechos)
    const groups = P.systems.map((g) => g.map((v) => P.staves.indexOf(v)).filter((i) => A.st[i].x1 - A.st[i].x0 > W * 0.6 || g.length === 1)).filter((g) => g.length);
    const heads = groups.map((g) => {
      // (el compás, solo si está en la mitad o más de los pentagramas y a la misma altura)
      const all = g.map((i) => A.hdr[i].tsBox && digits(A.im.cl, A.st[i], A.hdr[i].tsBox) && A.hdr[i].tsBox).filter(Boolean), mx = all.length ? med(all.map((t) => t.x0)) : 0, same = all.filter((t) => Math.abs(t.x0 - mx) < A.st[g[0]].sp * 1.5), ts = same.length * 2 >= g.length ? same : [], tx = ts.length ? med(ts.map((t) => t.x0)) : null;
      // (dónde acaba la clave: a la misma altura en todos; si en uno sale muy a la izquierda, la de los demás)
      const lx = Math.min.apply(null, g.map((i) => A.st[i].x0)), good = g.filter((i) => A.st[i].x0 < lx + A.st[i].sp * 1.5), ces = g.map((i) => A.hdr[i].h.dbg.ce), mc = med(good.map((i) => A.hdr[i].h.dbg.ce)), ce1 = ces.map((c, j) => { const s = A.st[g[j]], v = c < mc - s.sp * 1.2 || good.indexOf(g[j]) < 0 ? mc : c; return v - s.x0 < s.sp * 3.2 ? s.x0 + s.sp * 3.5 : v; }); // (una clave no acaba antes de 3,2 espacios)
      const c = g.map((i, j) => { const s = A.st[i], ce = ce1[j], own = ts.indexOf(A.hdr[i].tsBox) >= 0 ? A.hdr[i].tsBox : null; return chain(A.im.cl, s, A.hdr[i].clef, ce, own ? own.x0 - s.sp * 0.1 : tx !== null ? tx - s.sp * 0.1 : ce + s.sp * 9, A.im.heads0.filter((h) => { const v = h.up || h.dn; return h.staff === i && h.kind === 'llena' && v && v.y1 - v.y0 > s.sp * 2.6; })); });
      return { c, ce: ce1, tx, t1: ts.length ? med(ts.map((t) => t.x1)) : null };
    });
    const cand = []; for (let k = -7; k <= 7; k++) cand.push(k);
    const fit = (q, k) => (heads[q] ? heads[q].c.reduce((a, c) => a + fits(c, k), 0) / heads[q].c.length : 0);
    // Armadura de cada sistema por mayoría de sus pentagramas; si no se ponen de acuerdo, la del de al lado que sí.
    const vote = groups.map((g, q) => { const sc = cand.map((k) => ({ k, v: fit(q, k) })).sort((a, b) => b.v - a.v), k = sc[0].k; return { k, n: heads[q].c.filter((c) => cand.every((o) => fits(c, o) <= fits(c, k) + 1e-6)).length / g.length }; });
    for (let q = 0; q < groups.length; q++) {
      if (only && (only.pg !== p || only.q !== q)) continue;
      const g = groups[q], sp = A.st[g[0]].sp;
      let choir = g.filter((i) => A.piano.indexOf(i) < 0); if (!choir.length || (g.length === 2 && withPiano)) continue; // (dos pentagramas en una obra de coro y piano: la introducción del piano)
      const near = vote[q].n > 0.6 ? vote[q] : [vote[q - 1], vote[q + 1], vote[q - 2], vote[q + 2]].filter((o) => o && o.n > 0.6)[0], key = (near || vote[q]).k, yes = (i) => { const c = heads[q].c[g.indexOf(i)]; return cand.every((o) => fits(c, o) <= fits(c, key) + 1e-6); }, agree = g.filter(yes).length;
      // Dónde acaba la cabecera de cada pentagrama: el compás (a la misma altura en todos) o la última alteración.
      const end = (i) => { const j = g.indexOf(i), own = heads[q].tx !== null ? A.hdr[i].tsBox : null, c = heads[q].c[j], v = key > 0 ? c.s : c.f, n = Math.abs(key); if (own && Math.abs(own.x0 - heads[q].tx) < sp * 3) return own.x1 + sp * 0.1; if (heads[q].t1 !== null) return heads[q].t1 + sp * 0.1; return n && v[n - 1] ? v[n - 1].x + sp * 0.4 : heads[q].ce[j] + n * sp; };
      // Primera columna de cada pentagrama donde los dos detectores ven nota.
      const first = {}, words = {}, sees = (i, X) => { const s = A.st[i]; s.i = i; const L = look(A.im, s, X), F = L.filter((h) => h.x > end(i) + sp * 0.3 && !barAt(A.im.cl, s, h.x)); F.raw = L.raw; return F; };
      const put = (i, col, L) => { first[i] = { x: Math.min.apply(null, col.map((h) => h.x)), col, L }; };
      choir.forEach((i) => {
        const hs = credible(A, i, end(i));
        for (let n = 0, x = -1e9; n < hs.length; n++) {
          if (hs[n].x - x < sp * 1.35) continue;
          x = hs[n].x;
          const col = hs.filter((h) => h.x >= x && h.x - x < sp * 1.35), L = sees(i, x), seen = (h) => (h.again ? L : L.raw).some((o) => o.v > 1.15 && o.step === h.step && Math.abs(o.x - h.x) < sp * 0.8), twin = (h) => h.kind === 'hueca' && (h.up || h.dn) && col.some((o) => o !== h && o.step === h.step && Math.abs(o.x - h.x) > sp * 0.8), round = (h) => (!h.up && !h.dn && h.kind === 'hueca') || twin(h); // (twin: dos voces en la misma nota, redonda y blanca pegadas)
          const lone = (h) => { const v = h.up || h.dn, l = v ? (v.y1 - v.y0) / sp : 0; return l > 2.3 && l < 5 && h.step >= 0 && h.step <= 8; };
          if (!col.some((h) => seen(h) || round(h) || lone(h))) continue; // (lone: con su plica entera pero borrosa; se da por dudosa)
          // (en la punta de una plica de otra nota no hay cabeza: es el corchete o la barra)
          const tip = (h) => col.some((o) => o !== h && ((o.up && seen(o) && h.y < o.y - sp * 2 && Math.abs(h.y - o.up.y0) < sp * 0.9) || (o.dn && seen(o) && h.y > o.y + sp * 2 && Math.abs(h.y - o.dn.y1) < sp * 0.9)));
          const ok = col.filter((h) => seen(h) || round(h) || (!tip(h) && !col.some((o) => (seen(o) || twin(o)) && Math.abs(o.x - h.x) > sp * 0.45 && (h.up || h.dn) !== (o.up || o.dn)))); ok.forEach((h) => { h.sure = seen(h) || round(h); });
          put(i, ok.concat(L.filter((o) => o.kind === 'llena' && o.v >= 1.55 && !ok.some((h) => Math.abs(o.step - h.step) <= 1 && Math.abs(o.x - h.x) < sp * 0.8)).map((o) => Object.assign(o, { sure: false, extra: true }))), L); break;
        }
      });
      // Donde entra la primera voz, otra mirada en las que parecen entrar después.
      let x0 = Math.min.apply(null, [1e9].concat(choir.filter((i) => first[i]).map((i) => first[i].x)));
      choir.forEach((i) => { if (x0 > 1e8 || (first[i] && first[i].x < x0 + sp * 2)) return; const L = sees(i, x0); if (L.length && L[0].v >= 1.4) { L.forEach((h) => { h.sure = false; }); put(i, L.filter((h) => h.v >= L[0].v - 0.12), L); } });
      choir.forEach((i) => { if (first[i]) words[i] = lyric(A, i, first[i].col[0]); });
      // Instrumentos debajo del coro: sin letra. Desde el primero así, fuera (un bajo sin letra propia, con la de arriba, no).
      if (g.length >= 3) { const cut = choir.findIndex((i, k) => k && words[i] !== undefined && words[i] < 0.25 && choir.slice(0, k).some((j) => words[j] > 0.35) && (A.hdr[i].clef !== 'F' || choir.length >= 5)); if (cut > 0) { choir = choir.slice(0, cut); x0 = Math.min.apply(null, [1e9].concat(choir.filter((i) => first[i]).map((i) => first[i].x))); } }
      const out = [], miss = [];
      // Un pentagrama con tinta donde entran los demás, sin silencio reconocido y sin nota: algo se escapa.
      choir.forEach((i) => {
        if (x0 > 1e8 || (first[i] && first[i].x < x0 + sp * 2)) return;
        const s = A.st[i], I = integral(A.im.cl); let ink = 0; for (let y = s.lineY(0, x0) - sp; y < s.lineY(4, x0) + sp; y += sp * 0.25) ink += I(x0 - sp * 0.7, y, x0 + sp * 0.7, y + sp * 0.25) * 1.4 * 0.25;
        if (ink > 0.35 && !A.rests.some((r) => r.staff === i && Math.abs(r.x - x0) < sp * 2.5)) miss.push(i);
      });
      // Y tinta sin explicar entre la cabecera y la primera nota (ni silencio, ni alteración, ni barra): otra nota que no se vio.
      const blot = (i) => {
        const s = A.st[i], I = integral(A.im.cl), z = first[i].x - sp * 1.6;
        for (let x = end(i) + sp * 1.2; x < z; x += sp * 0.3) {
          let ink = 0; for (let y = s.lineY(0, x) - sp * 0.5; y < s.lineY(4, x) + sp * 0.5; y += sp * 0.25) ink += I(x - sp * 0.6, y, x + sp * 0.6, y + sp * 0.25) * 1.2 * 0.25;
          // (con un trazo vertical largo, como una plica: así un silencio que no se reconoció no cuenta)
          if (ink > 0.55 && stemAt(A.im.cl, s, x) && !A.rests.some((r) => r.staff === i && Math.abs(r.x - x) < sp * 2.2) && !A.accs.some((a) => a.staff === i && x > a.x - sp && x < a.x1 + sp) && !barAt(A.im.cl, s, x)) return true;
        }
        return false;
      };
      choir.forEach((i) => { if (first[i] && miss.indexOf(i) < 0 && blot(i)) miss.push(i); });
      const clefOf = (i) => (A.hdr[i].clef === 'G' && eight(A.im, A.st[i], A.hdr[i].h.dbg) ? 'G8' : A.hdr[i].clef);
      // Soprano, contralto, tenor y bajo con el tenor en clave de sol sin el 8: si en el papel va por encima de la contralto, suena una octava más grave.
      const raw = (i) => TOPLINE[clefOf(i)] - Math.min.apply(null, first[i].col.map((h) => h.step));
      const tenor = choir.length === 4 && choir.map(clefOf).join('') === 'GGGF' && first[choir[1]] && first[choir[2]] && raw(choir[2]) > raw(choir[1]) ? choir[2] : -1;
      // Compases enteros entre la primera entrada y una nota (lo que dicen más pentagramas): quien entra después no recibe el tono al empezar.
      const barsTo = (x) => med(g.map((i) => { const s = A.st[i]; let n = 0, last = -1e9; for (let t = x0 + sp; t < x - sp; t += sp * 0.8) if (t - last > sp * 3.2 && barAt(A.im.cl, s, t)) { n++; last = t; } return n; }));
      choir.forEach((i, k) => {
        if (!first[i]) return;
        let clef = clefOf(i);
        if (clef === 'G8' && k === 0 && choir.length > 2 && clefOf(choir[1]) === 'G') clef = 'G'; // (el tenor va debajo de la contralto: lo de debajo de la clave no era un 8)
        if (i === tenor) clef = 'G8';
        first[i].col.slice().sort((a, b) => b.step - a.step).forEach((h) => {
          const dia = TOPLINE[clef] - h.step;
          const ac = A.accs.filter((a) => a.staff === i && a.x1 < h.x && h.x - a.x1 < sp * 2.2 && Math.abs(a.y - h.y) < sp * 0.45).sort((a, b) => b.x - a.x)[0];
          const alt = ac ? (ac.kind === '#' ? 1 : ac.kind === 'b' ? -1 : 0) : altOf(dia, key);
          out.push({ midi: midiOf(dia, alt), staff: i, k: g.indexOf(i), pg: p, x: h.x, y: h.y, sure: !!h.sure && miss.indexOf(i) < 0, acc: ac ? ac.kind : '', clef, late: barsTo(first[i].x) > 1 });
        });
      });
      if (dbg) { dbg.push({ p, q, g, choir, keys: [key + ' (' + agree + '/' + g.length + ')'], clefs: g.map((i) => A.hdr[i].clef).join(' '), n: out.length, ends: g.map((i) => ((end(i) - A.st[i].x0) / A.st[i].sp).toFixed(1)).join(' '), words: choir.map((i) => (words[i] === undefined ? '-' : words[i].toFixed(2))).join(' '), xs: choir.map((i) => (first[i] ? first[i].col.map((h) => (h.x / A.st[i].sp).toFixed(1) + '|' + h.step + (h.sure ? '' : '?')).join('+') : '-')).join('  ') }); dbg.look = choir.map((i) => i + ': ' + (first[i] ? first[i].L.map((h) => h.step + (h.kind === 'hueca' ? 'o' : '') + (h.up ? '^' : '') + (h.dn ? 'v' : '') + h.v.toFixed(2)).join(' ') : '')); }
      if (!out.length) continue;
      // Lo que hace dudar.
      const why = [];
      if (out.some((n) => !n.sure && !n.late)) why.push('cabeza');
      // (acorde de blancas con alguna cabeza que solo ve uno de los dos detectores)
      if (choir.some((i) => first[i] && first[i].col.some((h) => h.kind === 'hueca') && first[i].L.raw.some((o) => o.kind === 'hueca' && o.v > 1.38 && o.up !== o.dn && first[i].col.every((h) => Math.abs(h.step - o.step) > 1) && first[i].col.some((h) => h.kind === 'hueca' && Math.abs(h.x - o.x) < sp * 0.5 && !!h.up === o.up)))) why.push('acorde');
      if (miss.length) why.push('falta ' + miss.map((i) => g.indexOf(i)).join(','));
      const sing = choir.filter((i) => first[i]); if (Math.max(agree / g.length, sing.filter(yes).length / sing.length) < 0.6) why.push('armadura');
      // (el pentagrama se ve empezar pasada la clave: hay una forma tan alta como él a su izquierda)
      const cutOff = (i) => { const s = A.st[i], I = integral(A.im.cl), a = s.x0 - sp * 4, z = s.x0 - sp * 0.8; let n = 0; for (let y = s.lineY(0, s.x0) - sp; y < s.lineY(4, s.x0) + sp; y += sp * 0.25) if (I(a, y, z, y + sp * 0.25) > 0.03) n++; return n >= 21; };
      if (choir.some((i) => first[i] && ((A.hdr[i].none && A.hdr[i].h.dbg.ce - A.hdr[i].h.dbg.cs < sp * 0.5) || cutOff(i)))) why.push('clave');
      if (q === 0 && above(A, A.st[g[0]])) why.push('sistema');
      if ((A.f || 1) > 2.2) why.push('resolución');
      // (dos voces en las columnas siguientes y una sola nota con una sola plica en la primera)
      choir.forEach((i) => { if (!first[i] || first[i].col.length > 1) return; const h0 = first[i].col[0], hs = credible(A, i, h0.x + sp), cols = []; hs.forEach((h) => { const c = cols[cols.length - 1]; if (c && h.x - c.x < sp * 1.35) c.n++; else cols.push({ x: h.x, n: 1 }); }); const uni = first[i].L.some((o) => o.step === h0.step && o.up && o.dn) || (h0.up && h0.dn); if (!uni && cols.slice(0, 3).filter((c) => c.n > 1).length >= 2) why.push('voz ' + g.indexOf(i)); });
      const on = out.filter((n) => !n.late), top = (i) => Math.max.apply(null, on.filter((n) => n.staff === i).map((n) => n.midi));
      // (una nota en clave de sol justo encima del bajo que queda más aguda que la voz de arriba: puede ser un tenor sin el 8)
      if (on.some((n) => n.midi < 38 || n.midi > 84) || choir.some((i, k) => k && clefOf(i) === 'G' && i !== tenor && clefOf(choir[k + 1] === undefined ? i : choir[k + 1]) !== 'G' && top(i) > 0 && top(choir[k - 1]) > 0 && top(i) > top(choir[k - 1]) + 5)) why.push('altura');
      return { pg: p, sys: g, choir: choir.length, key, notes: out, why, ok: !why.length };
    }
  }
  return null;
}
