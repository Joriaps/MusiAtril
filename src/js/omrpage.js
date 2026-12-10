// Convierte lo que ve el lector óptico en la estructura de página del lector digital (music.js),
// con los pentagramas «enderezados»: cada símbolo se mide respecto a las líneas de su pentagrama en su columna.
import { binarize, staffMetrics, findStaves, removeStaffLines, findVerticals, findHeads, attachStems, countBeams, components, staffHeader2, keyByPattern, findSmall, groupSystems, groupSystems2, findAccidentals, findArcs, findTies, readTimeBottom } from './omr.js';

const KEYPOS = { G: { s: [0, 3, -1, 2, 5, 1, 4], f: [4, 1, 5, 2, 6, 3, 7] }, F: { s: [2, 5, 1, 4, 7, 3, 6], f: [6, 3, 7, 4, 8, 5, 9] }, C: { s: [1, 4, 0, 3, 6, 2, 5], f: [5, 2, 6, 3, 7, 4, 8] } };
const CLEFC = { G: 0x26, F: 0x3F, C: 0x42, G8: 0x56 };

// analysePage: lo caro, una vez por página; devuelve solo datos pequeños (la imagen se puede soltar).
// buildPage: aplica armadura, blancas corregidas y tamaño de sistema, y da la página para music.js.
export function analysePage(img) {
  const bin = binarize(img), met = staffMetrics(bin), st0 = findStaves(bin, met);
  // Pentagramas de tamaño raro (p. ej. el de «tesituras» de algunas ediciones) fuera.
  const med = st0.map((s) => s.sp).sort((a, b) => a - b)[Math.floor(st0.length / 2)] || 0;
  const st = st0.filter((s) => s.sp > med * 0.85 && s.sp < med * 1.2);
  if (!st.length) return { st: [], empty: { st: [], V0: [], heads: [], verts: [], page: { staves: [], systems: [], glyphs: [], V: [], beams: [], arcs: [], texts: [], hl: [] }, info: { staves: 0, votes: {}, heads: 0, rests: 0, dots: 0, accs: 0, clefs: '', systems: '' } } };
  const cl = removeStaffLines(bin, met, st), cc = components(cl);
  // Cabeceras: clave y armadura; lo que cae dentro no son notas.
  // Cifras del compás: un bloque de tinta (las dos cifras, a veces tocándose o rotas) que llena justo el pentagrama,
  // de la línea de arriba a la de abajo, de 0,9 a 2,2 espacios de ancho.
  const timeSig = (s, from) => {
    const sp = s.sp, top = (x) => s.lineY(0, x), cs = cc.comps.filter((c) => { const cx = (c.x0 + c.x1) / 2; return c.n > 3 && cx > from && cx < from + sp * 10 && c.y1 > top(cx) - sp * 0.6 && c.y0 < top(cx) + sp * 4.6 && c.y1 - c.y0 < sp * 4.8; }).sort((a, b) => a.x0 - b.x0);
    const groups = [];
    cs.forEach((c) => { const g = groups[groups.length - 1]; if (g && c.x0 <= g.x1 + 1) { g.x1 = Math.max(g.x1, c.x1); g.y0 = Math.min(g.y0, c.y0); g.y1 = Math.max(g.y1, c.y1); } else groups.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 }); });
    return groups.filter((g) => { const t = top((g.x0 + g.x1) / 2), wd = (g.x1 - g.x0 + 1) / sp; return wd > 0.9 && wd < 2.2 && Math.abs(g.y0 - t) < sp * 0.45 && Math.abs(g.y1 - (t + sp * 4)) < sp * 0.45; })[0] || null;
  };
  // Como un músico: clave, luego armadura y luego compás; la armadura se busca solo antes de las cifras del compás.
  const hdr = st.map((s, i) => {
    const h = staffHeader2(cl, s, null, st[i - 1], st[i + 1], cc), ts = timeSig(s, h.dbg.ce);
    const to = ts ? Math.min(h.dbg.ce + s.sp * 8, ts.x0 - s.sp * 0.2) : h.dbg.ce + s.sp * 8;
    const k = to - h.dbg.ce > s.sp * 0.6 ? keyByPattern(cl, s, h.clef, h.dbg.ce, to) : { key: 0, score: 0.3 };
    const end = ts ? ts.x1 + s.sp * 0.3 : k.key ? k.x0 + Math.abs(k.key) * k.d : h.dbg.ce;
    return { clef: h.clef, key: k, end, time: !!ts, tsBox: ts, tsBot: ts ? readTimeBottom(bin, s, ts, met.line) : null };
  });
  // Alteraciones delante de las notas: se reconocen y se borran antes de buscar cabezas.
  const accs = findAccidentals(cl, cc, st, hdr.map((h) => h.end));
  const verts = findVerticals(cl, met);
  let heads = attachStems(findHeads(cl, met, st, bin), verts, st, cl);
  hdr.forEach((hd, i) => {
    const sp = st[i].sp, near = heads.filter((h) => h.staff === i && h.x > hd.end - sp * 0.5 && h.x < hd.end + sp * 4.2);
    const up = near.filter((h) => h.step >= 0 && h.step <= 4), dn = near.filter((h) => h.step >= 4 && h.step <= 8);
    const pair = up.find((a) => dn.some((b) => b !== a && Math.abs(b.x - a.x) < sp * 1.2 && b.step - a.step >= 3));
    if (pair) { hd.end = Math.max(...near.filter((h) => Math.abs(h.x - pair.x) < sp * 0.9).map((h) => h.x)) + sp * 0.8; hd.time = true; }
    // Compás «C» (o «C» partida): una forma de unos dos espacios de alto centrada en la línea del medio, justo tras la armadura.
    if (!hd.time && true) {
      const s = st[i], c = cc.comps.find((c) => { const cx = (c.x0 + c.x1) / 2, ht = (c.y1 - c.y0 + 1) / sp, wd = (c.x1 - c.x0 + 1) / sp;
        return cx > hd.end - sp * 0.5 && cx < hd.end + sp * 3.5 && ht > 1.5 && ht < 2.6 && wd > 0.9 && wd < 2.1 && Math.abs((c.y0 + c.y1) / 2 - s.lineY(2, cx)) < sp * 0.6; });
      if (c) { hd.end = c.x1 + sp * 0.3; hd.time = true; }
    }
  });
  heads = heads.filter((h) => h.x > hdr[h.staff].end + st[h.staff].sp * 0.3);
  const ledger = (h) => {
    const s = st[h.staff], sp = s.sp, y = Math.round(h.step < 0 ? s.lineY(0, h.x) - sp : s.lineY(4, h.x) + sp);
    let n = 0, tot = 0;
    for (let x = Math.round(h.x - sp * 0.8); x <= Math.round(h.x + sp * 0.8); x++) { tot++; for (let d = -2; d <= 2; d++) if (bin.b[(y + d) * bin.w + x]) { n++; break; } }
    return n / tot > 0.75;
  };
  heads = heads.filter((h) => (h.step > -2 && h.step < 10) || ledger(h));
  // Cabeza con plica arriba y abajo (dos voces en la misma nota): cada plica lleva sus barras.
  heads.forEach((h) => { h.beams = countBeams(cl, h, st[h.staff].sp, bin, st[h.staff], met.line); if (h.up && h.dn) h.beamsDn = countBeams(cl, h, st[h.staff].sp, bin, st[h.staff], met.line, true); });
  const sm = findSmall(cl, cc, st, heads, verts), inMusic = (o) => o.x > hdr[o.staff].end + st[o.staff].sp * 0.2; // nada antes de clave, armadura y compás
  const dots = sm.dots.filter(inMusic), rests = sm.rests.filter(inMusic);
  const groups0 = groupSystems2(cl, st, verts, heads);
  // Llave de piano: forma alta a la izquierda que abarca justo dos pentagramas y se curva (en medio queda más a la izquierda).
  // El corchete del coro es recto. Esos dos pentagramas se tocan como acompañamiento.
  const piano = [];
  cc.comps.forEach((c) => {
    const sp = st[0].sp;
    if (c.y1 - c.y0 < sp * 6 || c.x1 - c.x0 > sp * 2.5) return;
    const left = (y) => { y = Math.round(y); for (let x = c.x0; x <= c.x1; x++) if (cc.lab[y * cl.w + x] === c.id) return x; return null; };
    // Para cada par de pentagramas que abarca: la punta de la llave, en el hueco entre ellos, sale hacia la izquierda.
    for (let i = 0; i + 1 < st.length; i++) {
      const p = st[i], q = st[i + 1];
      if (c.x1 > p.x0 + sp * 0.6 || c.y0 > p.lineY(0, c.x1) + sp || c.y1 < q.lineY(4, c.x1) - sp) continue;
      const yp = (p.lineY(0, c.x1) + p.lineY(4, c.x1)) / 2, yq = (q.lineY(0, c.x1) + q.lineY(4, c.x1)) / 2, g = (p.lineY(4, c.x1) + q.lineY(0, c.x1)) / 2;
      const lp = left(yp), lq = left(yq), lg = left(g);
      if (lp !== null && lq !== null && lg !== null && lg < Math.min(lp, lq) - sp * 0.3 && piano.indexOf(i) < 0) piano.push(i, i + 1);
    }
  });
  // Piano sin llave reconocida (o con corchete recto): los dos pentagramas de abajo de un sistema de 3 o más, si sus
  // barras de compás cruzan el hueco entre los dos y las del resto del sistema no (en el coro, entre pentagramas va la letra).
  const isStem = (v) => heads.some((h) => h.up === v || h.dn === v);
  const spans = (i) => { const s = st[i], q = st[i + 1]; return verts.filter((v) => !isStem(v) && v.y0 <= s.lineY(4, v.x) + s.sp * 0.3 && v.y1 >= q.lineY(0, v.x) - s.sp * 0.3 && v.x > s.x0 + s.sp * 3).length; };
  const barsOf = (i) => { const s = st[i]; return verts.filter((v) => !isStem(v) && v.y0 <= s.lineY(0, v.x) + s.sp * 0.3 && v.y1 >= s.lineY(4, v.x) - s.sp * 0.3 && v.x > s.x0 + s.sp * 3).length; };
  groups0.forEach((g) => {
    if (g.length < 3) return;
    const i = g[g.length - 2], n = spans(i);
    if (g[g.length - 1] !== i + 1 || piano.indexOf(i) >= 0 || n < Math.max(2, barsOf(i) * 0.5)) return;
    if (g.slice(0, -2).every((k) => k + 1 >= st.length || spans(k) <= 1)) piano.push(i, i + 1);
  });
  let arcs = findArcs(cl, cc, st, heads).filter((a) => inMusic({ x: a.x1, staff: a.staff }));
  arcs = arcs.concat(findTies(bin, st, heads, met, arcs));
  return { st, hdr, accs, verts, heads, dots, rests, groups0, piano, arcs };
}
export function buildPage(A, keyVote, flips, sysSize) {
  if (!A.st.length) return A.empty;
  const { st, hdr, accs, verts, heads, dots, rests } = A;
  // Coordenadas virtuales: y hacia arriba, cada pentagrama recto.
  const V0 = st.map((s) => -s.lineY(0, (s.x0 + s.x1) / 2));
  const vy = (i, x, y) => V0[i] - (y - st[i].lineY(0, x));
  const nearStaff = (x, y) => { let bi = 0, bd = 1e9; st.forEach((s, i) => { const d = Math.abs(y - (s.lineY(0, x) + s.lineY(4, x)) / 2); if (d < bd) { bd = d; bi = i; } }); return bi; };
  const vst = st.map((s, i) => ({ top: V0[i], bot: V0[i] - s.sp * 4, sp: s.sp, x0: s.x0, x1: s.x1, label: A.piano && A.piano.indexOf(i) >= 0 ? 'Piano' : '', tag: 'clave ' + (hdr ? '' : '') }));
  const glyphs = [], V = [], beams = [];
  const G = (c, x, y, i, w) => glyphs.push({ c, x, y, w: w || st[i].sp, size: st[i].sp * 4, font: 'omr', staff: vst[i] });
  // Plicas: con las cabezas, ajustadas a donde las espera el lector digital.
  const stemOf = new Map();
  heads.forEach((h) => {
    const i = h.staff, sp = st[i].sp, v = h.up || h.dn;
    let gx = h.x - sp * 0.62;
    if (h.up) gx = h.up.x - sp * 1.33; else if (h.dn) gx = h.dn.x;
    h.id = i + ':' + Math.round(h.x / 4) + ':' + h.step;
    const hollow = h.kind !== 'llena' || (flips && flips.has(h.id));
    G(!hollow ? 0xCF : v ? 0xFA : 0x77, gx, vy(i, h.x, h.y), i, sp * 1.25);
    if (v && !stemOf.has(v)) stemOf.set(v, { i, beams: h.beams || 0, up: !!h.up });
    else if (v) stemOf.get(v).beams = Math.max(stemOf.get(v).beams, h.beams || 0);
    if (h.up && h.dn && !stemOf.has(h.dn)) stemOf.set(h.dn, { i, beams: h.beamsDn || 0, up: false });
  });
  verts.forEach((v) => {
    const s = stemOf.get(v), iTop = s ? s.i : nearStaff(v.x, v.y0), iBot = s ? s.i : nearStaff(v.x, v.y1);
    const a = vy(iTop, v.x, v.y0), z = vy(iBot, v.x, v.y1);
    V.push({ x: v.x, y0: Math.min(a, z), y1: Math.max(a, z), w: v.wd });
    if (s && s.beams && (st[s.i].sp)) {
      const sp = st[s.i].sp, tip = s.up ? Math.max(a, z) : Math.min(a, z);
      for (let k = 0; k < s.beams; k++) {
        const y1 = s.up ? tip - k * sp * 0.75 : tip + k * sp * 0.75 + sp * 0.5, y0 = y1 - sp * 0.5, x0 = v.x - 1, x1 = v.x + 1;
        beams.push({ pts: [[x0, y1], [x1, y1], [x1, y0], [x0, y0], [x0, y1]], x0, x1, y0, y1, curve: false, thick: sp * 0.5 });
      }
    }
  });
  const AC = { '#': 0x23, b: 0x62, n: 0x6E };
  accs.forEach((a) => G(AC[a.kind], a.x, vy(a.staff, a.x, a.y), a.staff, (a.x1 - a.x) || st[a.staff].sp * 0.6));
  dots.forEach((d) => G(0x2E, d.x, vy(d.staff, d.x, d.y), d.staff, st[d.staff].sp * 0.4));
  const RC = { W: 0xB7, 2: 0xEE, 1: 0xCE, 0.5: 0xE4 };
  rests.forEach((r) => G(RC[r.kind], r.x, vy(r.staff, r.x, r.y), r.staff));
  // Clave y armadura (la armadura votada en la página, igual en todos).
  const key = keyVote !== undefined ? keyVote : 0;
  st.forEach((s, i) => {
    const sp = s.sp, cx = s.x0 + sp * 0.5, h = hdr[i];
    G(CLEFC[h.clef] || 0x26, cx, V0[i] - sp * 2, i, sp * 2.5);
    const P = KEYPOS[h.clef === 'G8' ? 'G' : h.clef] || KEYPOS.G;
    for (let k = 0; k < Math.abs(key); k++) G(key > 0 ? 0x23 : 0x62, cx + sp * (2.6 + k), V0[i] - (key > 0 ? P.s : P.f)[k] * sp / 2, i, sp * 0.6);
  });
  vst.forEach((v, i) => { v.tag = 'clave ' + hdr[i].clef; });
  let groups = A.groups0;
  if (sysSize > 1) groups = [].concat(...groups.map((g) => (g.length > sysSize && g.length % sysSize === 0 ? Array.from({ length: g.length / sysSize }, (_, k) => g.slice(k * sysSize, (k + 1) * sysSize)) : [g])));
  const systems = groups.map((g) => g.map((i) => vst[i]));
  const votes = {};
  hdr.forEach((h) => { votes[h.key.key] = (votes[h.key.key] || 0) + h.key.score; });
  return { st, V0, heads, verts, page: { staves: vst, systems, glyphs, V, beams, arcs: (A.arcs || []).map((a) => ({ x0: a.x0, x1: a.x1, y: vy(a.staff, (a.x0 + a.x1) / 2, a.y) })), texts: [], hl: [] }, info: { accs: accs.length, staves: st.length, heads: heads.length, rests: rests.length, dots: dots.length, clefs: hdr.map((h) => h.clef).join(' '), votes, systems: systems.map((s) => s.length).join('+') } };
}
