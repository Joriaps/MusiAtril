// Convierte lo que ve el lector óptico en la estructura de página del lector digital (music.js),
// con los pentagramas «enderezados»: cada símbolo se mide respecto a las líneas de su pentagrama en su columna.
import { inkOf, removeStaffLines, findVerticals, joinPieces, orphanStems, brokenHalves, brokenBars, findHeads, attachStems, countBeams, components, staffHeader2, keyByPattern, findSmall, groupSystems, groupSystems2, findAccidentals, findArcs, findTies, readTimeBottom, clefTemplate, findClefChanges } from './omr.js';

const KEYPOS = { G: { s: [0, 3, -1, 2, 5, 1, 4], f: [4, 1, 5, 2, 6, 3, 7] }, F: { s: [2, 5, 1, 4, 7, 3, 6], f: [6, 3, 7, 4, 8, 5, 9] }, C: { s: [1, 4, 0, 3, 6, 2, 5], f: [5, 2, 6, 3, 7, 4, 8] } };
const CLEFC = { G: 0x26, F: 0x3F, C: 0x42, G8: 0x56 };

// analysePage: lo caro, una vez por página; devuelve solo datos pequeños (la imagen se puede soltar).
// buildPage: aplica armadura, blancas corregidas y tamaño de sistema, y da la página para music.js.
// (keep: guarda también la imagen limpia y las cabezas de antes de quitar las cabeceras, para «Dar los tonos»)
export function analysePage(img, keep) {
  const ink = inkOf(img), bin = ink.bin, met = ink.met, st0 = ink.st;
  // Pentagramas de tamaño raro (p. ej. el de «tesituras» de algunas ediciones) fuera.
  const med = st0.map((s) => s.sp).sort((a, b) => a - b)[Math.floor(st0.length / 2)] || 0;
  // Y el título en letras grandes tomado por pentagrama: mucho más estrecho que los demás, con menos de la mitad de
  // tramos de línea y un espacio entre líneas que no es el de la página.
  const mid = (f) => st0.map(f).sort((a, b) => a - b)[st0.length >> 1], mw = mid((s) => s.x1 - s.x0), mf = mid((s) => s.frags);
  const title = (s) => st0.length >= 3 && s.x1 - s.x0 < mw * 0.6 && s.frags < mf * 0.6 && Math.abs(s.sp / med - 1) > 0.07;
  const st = st0.filter((s) => s.sp > med * 0.85 && s.sp < med * 1.2 && !title(s));
  if (!st.length) return { st: [], empty: { st: [], V0: [], heads: [], verts: [], page: { staves: [], systems: [], glyphs: [], V: [], beams: [], arcs: [], texts: [], hl: [] }, info: { staves: 0, votes: {}, heads: 0, rests: 0, dots: 0, accs: 0, clefs: '', systems: '' } } };
  const cl = removeStaffLines(bin, met, st), cc = components(cl);
  // Cabeceras: clave y armadura; lo que cae dentro no son notas.
  // Cifras del compás: un bloque de tinta (las dos cifras, a veces tocándose o rotas) que llena justo el pentagrama,
  // de la línea de arriba a la de abajo, de 0,9 a 2,2 espacios de ancho.
  const timeSig = (s, from) => {
    const sp = s.sp, top = (x) => s.lineY(0, x), cs = cc.comps.filter((c) => { const cx = (c.x0 + c.x1) / 2; return c.n > 3 && cx > from && cx < from + sp * 10 && c.y1 > top(cx) - sp * 0.6 && c.y0 < top(cx) + sp * 4.6 && c.y1 - c.y0 < sp * 4.8; }).sort((a, b) => a.x0 - b.x0);
    const groups = [];
    cs.forEach((c) => { const g = groups[groups.length - 1]; if (g && c.x0 <= g.x1 + 1) { g.x1 = Math.max(g.x1, c.x1); g.y0 = Math.min(g.y0, c.y0); g.y1 = Math.max(g.y1, c.y1); g.parts.push(c); } else groups.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, parts: [c] }); });
    // (becuadros o bemoles de un cambio de armadura: trazos estrechos de 2,5 a 3,4 espacios, uno al lado del otro; una cifra
    // o la «C» no tienen ninguna pieza así)
    const accLike = (g) => (g.parts || []).some((c) => (c.y1 - c.y0) / sp > 2.45 && (c.y1 - c.y0) / sp < 3.4 && (c.x1 - c.x0 + 1) / sp < 0.75);
    // (dos cifras una sobre otra: ningún trazo vertical pasa de una a la otra; la plica de un acorde, sí)
    // (y nada sigue en vertical por encima o por debajo de la forma: la plica de un acorde, partido al borrar las líneas)
    const stemmy = (g) => { for (let x = g.x0; x <= g.x1; x++) { let u = 0, d = 0; while (u <= sp && cl.b[(g.y0 - 1 - u) * cl.w + x]) u++; while (d <= sp && cl.b[(g.y1 + 1 + d) * cl.w + x]) d++; if (u > sp || d > sp) return true; } return false; };
    // (más de 3 espacios: el 4 con el 3 tocándose en la línea del medio llega a 2,5; la plica de un acorde, a 3,5 o más.
    // Solo con buena resolución: en una copia de poca, las dos cifras se funden en un trazo tan largo y fino como una plica)
    const tall = (g) => { if (sp < 30) return false; for (let x = g.x0; x <= g.x1; x++) { let run = 0; for (let y = g.y0; y <= g.y1; y++) { if (cl.b[y * cl.w + x]) { if (++run > sp * 3) return true; } else run = 0; } } return false; };
    // (sin contar las motas que quedan de las líneas del pentagrama: junto a un bemol de la armadura lo hacían parecer tan
    // alto como las dos cifras; y las cifras partidas de arriba abajo por una rendija, juntas)
    const solid = groups.map((g) => { const P = g.parts.filter((c) => c.n > sp * sp * 0.12); return P.length ? { x0: Math.min.apply(null, P.map((c) => c.x0)), x1: Math.max.apply(null, P.map((c) => c.x1)), y0: Math.min.apply(null, P.map((c) => c.y0)), y1: Math.max.apply(null, P.map((c) => c.y1)), parts: P } : null; }).filter(Boolean);
    for (let i = solid.length - 1; i > 0; i--) { const f = solid[i - 1], g = solid[i], full = (q) => { const t = top((q.x0 + q.x1) / 2); return Math.abs(q.y0 - t) < sp * 0.45 && Math.abs(q.y1 - (t + sp * 4)) < sp * 0.45 && q.x1 - q.x0 < sp * 1.1; }; if (g.x0 - f.x1 < sp * 0.2 && g.x1 - f.x0 < sp * 2.1 && full(f) && full(g)) solid.splice(i - 1, 2, { x0: f.x0, x1: g.x1, y0: Math.min(f.y0, g.y0), y1: Math.max(f.y1, g.y1), parts: f.parts.concat(g.parts) }); }
    const isDigits = (g) => { const t = top((g.x0 + g.x1) / 2), wd = (g.x1 - g.x0 + 1) / sp; return wd > 0.9 && wd < 2.2 && Math.abs(g.y0 - t) < sp * 0.45 && Math.abs(g.y1 - (t + sp * 4)) < sp * 0.45 && (sp < 30 || (g.y1 - g.y0) / sp >= 3.6) && !tall(g) && !stemmy(g) && !accLike(g); }; // (un silencio de negra justo tras la armadura mide unos 3,4 espacios; las cifras, 4 o más; con poca resolución no se mira)
    const digits = solid.filter(isDigits)[0], plain = groups.filter(isDigits)[0];
    if (digits) { digits.weak = !plain || Math.abs(plain.x0 - digits.x0) > sp * 0.5; return digits; }
    // «C» (4/4) o «¢» (2/2): una forma entre la segunda y la cuarta línea (la ¢ con su raya, más alta), justo después
    // de la armadura; si no, la «C» se leía como una redonda y todo iba un compás desplazado.
    // (al borrar las líneas la «C» puede quedar en dos trozos: se prueban también dos seguidos muy juntos; los
    // bemoles de la armadura juntos no llegan a 1,3 espacios de ancho)
    const both = groups.concat(groups.slice(1).map((g, i) => { const f = groups[i]; return g.x0 - f.x1 < sp * 0.5 ? { x0: f.x0, x1: g.x1, y0: Math.min(f.y0, g.y0), y1: Math.max(f.y1, g.y1), parts: f.parts.concat(g.parts) } : null; }).filter(Boolean));
    // La «C» está abierta por la derecha: en su fila del centro hay tinta a la izquierda y nada en el tercio derecho
    // (un acorde o una nota tienen tinta de lado a lado).
    // (alguna fila cerca del centro con tinta a la izquierda y ninguna en el tercio derecho; la línea del centro se
    // borra, así que vale cualquier fila hasta 0,4 espacios por encima o por debajo)
    const open = (g) => { const w = g.x1 - g.x0 + 1, m = (g.y0 + g.y1) / 2; for (let y = Math.round(m - sp * 0.4); y <= m + sp * 0.4; y++) { let l = 0, r = 0; for (let x = g.x0; x <= g.x1; x++) if (cl.b[y * cl.w + x]) { if (x < g.x0 + w * 0.3) l++; else if (x > g.x0 + w * 0.7) r++; } if (l > 0 && !r) return true; } return false; };
    // La raya de la «¢»: tinta seguida en el centro de la forma casi de arriba abajo (una blanca con plica la tiene a un lado).
    const bar = (g) => { const w = g.x1 - g.x0 + 1; for (let x = Math.round(g.x0 + w * 0.35); x <= g.x0 + w * 0.65; x++) { let n = 0; for (let y = g.y0; y <= g.y1; y++) if (cl.b[y * cl.w + x]) n++; if (n > (g.y1 - g.y0) * 0.7) return true; } return false; };
    const c = both.filter((g) => { const t = top((g.x0 + g.x1) / 2), wd = (g.x1 - g.x0 + 1) / sp; return wd > 1.3 && wd < 2.1 && g.x0 < from + sp * 7 && Math.abs((g.y0 + g.y1) / 2 - (t + sp * 2)) < sp * 0.35 && (g.y1 - g.y0) / sp > 1.6 && (g.y1 - g.y0) / sp < 2.5 && open(g) && !stemmy(g) && !accLike(g); })[0];
    if (c) { c.c = true; return c; }
    const cut = both.filter((g) => { const t = top((g.x0 + g.x1) / 2), wd = (g.x1 - g.x0 + 1) / sp; return wd > 1.3 && wd < 2.1 && g.x0 < from + sp * 7 && Math.abs((g.y0 + g.y1) / 2 - (t + sp * 2)) < sp * 0.5 && (g.y1 - g.y0) / sp >= 2.5 && (g.y1 - g.y0) / sp < 3.8 && bar(g) && !stemmy(g) && !accLike(g); })[0];
    if (cut) { cut.c = 2; return cut; }
    return null;
  };
  // Como un músico: clave, luego armadura y luego compás; la armadura se busca solo antes de las cifras del compás.
  // Un pentagrama que parece empezar mucho más tarde que los de arriba y abajo (línea rota o tapada al principio):
  // su clave se busca donde empiezan ellos.
  const from = (i) => { const s = st[i], nb = [st[i - 1], st[i + 1]].filter(Boolean); return nb.length && nb.every((q) => s.x0 > q.x0 + s.sp * 5) ? Object.assign({}, s, { x0: Math.min.apply(null, nb.map((q) => q.x0)) }) : s; };
  const head = (s, h, ts) => {
    const to = ts ? Math.min(h.dbg.ce + s.sp * 8, ts.x0 - s.sp * 0.2) : h.dbg.ce + s.sp * 8;
    const k = to - h.dbg.ce > s.sp * 0.6 ? keyByPattern(cl, s, h.clef, h.dbg.ce, to) : { key: 0, score: 0.3 };
    const end = ts ? ts.x1 + s.sp * 0.3 : k.key ? k.x0 + Math.abs(k.key) * k.d : h.dbg.ce;
    return { key: k, end, time: !!ts, tsBox: ts, tsBot: ts ? (ts.c ? (ts.c === 2 ? 2 : 4) : readTimeBottom(bin, s, ts, met.line)) : null };
  };
  const hdr = st.map((s, i) => {
    const fi = from(i), h = staffHeader2(cl, fi, null, st[i - 1], st[i + 1], cc);
    return Object.assign({ clef: h.clef, none: h.dbg.ce - h.dbg.cs < s.sp * 0.5 || (fi !== s && h.clef === 'C'), sx: fi.x0, h }, head(s, h, timeSig(s, h.dbg.ce)));
  });
  // Cifras vistas solo al quitar las motas o al juntar dos mitades: valen si el pentagrama de al lado también las tiene ahí.
  const lone = hdr.map((H, i) => H.tsBox && H.tsBox.weak && ![hdr[i - 1], hdr[i + 1]].some((N) => N && N.tsBox && Math.abs(N.tsBox.x0 - H.tsBox.x0) < st[i].sp * 1.5));
  hdr.forEach((H, i) => { if (lone[i]) Object.assign(H, head(st[i], H.h, null)); });
  // El compás va a la misma altura en todos los pentagramas de un sistema: si el de al lado lo tiene más a la derecha
  // (una «C» tras la armadura) y en este se tomó por compás un trozo de la clave, o no se encontró, se busca allí.
  hdr.forEach((H, i) => {
    const s = st[i];
    [hdr[i - 1], hdr[i + 1]].forEach((N) => {
      if (!N || !N.tsBox || (H.tsBox && H.tsBox.x1 >= N.tsBox.x0 - s.sp * 0.5) || N.tsBox.x0 - H.h.dbg.ce > s.sp * 9) return;
      const t2 = timeSig(s, N.tsBox.x0 - s.sp * 1.5);
      if (t2 && Math.abs(t2.x0 - N.tsBox.x0) < s.sp * 1.5) Object.assign(H, head(s, H.h, t2));
      // Si aquí no se reconoce (la «C» tocando otra cosa), lo que cae a su altura tampoco es nota: el compás es el mismo.
      else if (!H.tsBox && N.tsBox.x0 - H.end < s.sp * 2.5 && N.tsBox.x1 > H.end) Object.assign(H, { end: N.tsBox.x1 + s.sp * 0.3, time: true, tsBot: N.tsBot });
    });
  });
  // Cambios de clave dentro del pentagrama, comparando con las claves de sol y de fa del principio de la página.
  const T = [];
  hdr.forEach((H, i) => { const d = H.h.dbg; if (!H.none && (H.clef === 'G' || H.clef === 'F') && d.ce - d.cs > st[i].sp && d.hi - d.lo > st[i].sp * 2 && T.filter((t) => t.clef === H.clef).length < 2) { const t = clefTemplate(cl, cc, st[i], d, H.clef); if (t) T.push(t); } });
  const clefs = findClefChanges(cl, cc, st, hdr.map((h) => h.end), T);
  // Lo que cae dentro de una de esas claves (y de los puntos de la de fa) no es nota, silencio ni alteración.
  const inClef = (o) => clefs.some((c) => { const sp = st[c.staff].sp; return c.staff === o.staff && o.x > c.x - sp * 0.3 && o.x < c.x1 + sp * (c.clef === 'F' ? 1.1 : 0.3) && (o.y === undefined || (o.y > c.y0 - sp * 0.5 && o.y < c.y1 + sp * 0.5)); });
  // Alteraciones delante de las notas: se reconocen y se borran antes de buscar cabezas.
  let accs = findAccidentals(cl, cc, st, hdr.map((h) => h.end)).filter((a) => !inClef(a));
  let verts = findVerticals(cl, met);
  let heads = attachStems(findHeads(cl, met, st, bin), verts, st, cl, bin);
  verts = joinPieces(verts, heads, met); // (barras de fotocopia a trozos: una línea)
  heads = orphanStems(heads, verts, st, bin); // (plica sin nota con la cabeza medio tapada o estrecha)
  // Líneas adicionales: todas las que hay entre el pentagrama y la nota (una sola no basta: la de otra nota de la columna).
  const ledger = (h) => {
    if (h.raya) return true; // (ya vista al corregir el grado)
    const s = st[h.staff], sp = s.sp, n = h.step < 0 ? Math.floor(-h.step / 2) : Math.floor((h.step - 8) / 2);
    for (let k = 1; k <= Math.max(1, n); k++) {
      const y = Math.round(h.step < 0 ? s.lineY(0, h.x) - sp * k : s.lineY(4, h.x) + sp * k);
      let m = 0, tot = 0;
      for (let x = Math.round(h.x - sp * 0.8); x <= Math.round(h.x + sp * 0.8); x++) { tot++; for (let d = -2; d <= 2; d++) if (bin.b[(y + d) * bin.w + x]) { m++; break; } }
      // (en una copia torcida o un original hecho a mano la rayita se desvía algo más: vale si es una raya seguida que asoma
      // a los dos lados de la cabeza)
      const slim = (x, y) => { x = Math.round(x); let n = 0; for (let k = -Math.round(sp * 0.5); k <= sp * 0.5; k++) if (bin.b[(y + k) * bin.w + x]) n++; return n <= sp * 0.36; }; // (fina: no una barra de corchea)
      const stray = () => { const x0 = Math.round(h.x - sp * 1.1), x1 = Math.round(h.x + sp * 1.1), D = Math.round(sp * 0.38); for (let d = -D; d <= D; d++) { let r = 0; for (let x = x0; x <= x1; x++) { r = bin.b[(y + d) * bin.w + x] || bin.b[(y + d + 1) * bin.w + x] ? r + 1 : 0; if (r >= sp * 1.5) { if (slim(x0 + sp * 0.2, y + d) && slim(x1 - sp * 0.2, y + d)) return true; break; } } } return false; };
      if (m / tot <= 0.75) { if ((h.up || h.dn) && stray()) continue; return false; }
      // (y es una raya: en alguna fila, tinta seguida de lado a lado de la cabeza; una línea de letra llena la franja a
      // trozos, pero no seguida)
      let run = 0;
      for (let d = -2; d <= 2 && run < sp * 1.3; d++) { let r = 0; for (let x = Math.round(h.x - sp * 0.8); x <= Math.round(h.x + sp * 0.8); x++) { r = bin.b[(y + d) * bin.w + x] ? r + 1 : 0; run = Math.max(run, r); } }
      if (run < sp * 1.3 && h.kind === 'hueca' && !h.up && !h.dn) return false; // (solo a la «redonda» suelta, que es lo que parece una letra; las de plica, con la línea a trozos de un escaneo, valen)
    }
    return true;
  };
  heads = brokenHalves(heads, verts, st, bin, cl, met, (h) => (h.step > -2 && h.step < 10) || ledger(h));
  // Dos voces en la misma columna: la plica que baja de la de arriba y acaba en la de abajo (que ya tiene la suya) es el borde
  // de esa cabeza, no una plica. Y al revés.
  heads.forEach((h) => {
    if (!h.up || !h.dn) return;
    const sp = st[h.staff].sp, own = (k, d) => heads.some((o) => o !== h && o.staff === h.staff && o[k] && o[k] !== h[k] && Math.abs(o.x - h.x) < sp * 0.6 && (o.y - h.y) * d > sp * 0.6 && ((d > 0 ? h[k].y1 : h[k].y0) - o.y) * d > -sp * 0.5 && ((d > 0 ? o[k].y1 - h[k].y1 : h[k].y0 - o[k].y0)) > sp * 0.5);
    if (own('dn', 1)) h.dn = null; else if (own('up', -1)) h.up = null;
  });
  // «Redonda» encerrada entre dos rayas verticales largas (las dos barras de una doble barra o de un signo de repetición,
  // o una barra de compás y la plica de la nota de al lado): es el hueco blanco entre ellas y las líneas del pentagrama,
  // no una nota. A una redonda de verdad no la atraviesa ninguna raya por los lados.
  const boxed = (h) => {
    if (h.kind !== 'hueca') return false;
    // Pegada a la barra gruesa del final o de una repetición: un hueco entre ella y la fina, con plica o sin ella.
    { const s = st[h.staff], a = Math.round(s.lineY(0, h.x)), z = Math.round(s.lineY(4, h.x)); let run = 0;
      for (let d = -Math.round(s.sp); d <= s.sp; d++) { let n = 0; const x = Math.round(h.x + d); for (let y = a; y <= z; y++) if (bin.b[y * bin.w + x]) n++; run = n > (z - a) * 0.93 ? run + 1 : 0; if (run >= s.sp * (x > s.x1 - s.sp ? 0.25 : 0.42)) return true; } // (al final del pentagrama, ahí ya no cabe una nota, basta con que sea algo gruesa)
    }
    if (h.up || h.dn) return false;
    // (en la imagen sin líneas: alguna columna a cada lado con tinta seguida de 0,55 espacios por encima a 0,55 por debajo;
    // la barra gruesa no está entre las verticales, se descarta por ancha)
    const sp = st[h.staff].sp, y0 = Math.round(h.y - sp * 0.55), y1 = Math.round(h.y + sp * 0.55); // (la barra acaba en la línea de abajo: con una «redonda» en el último espacio no pasa de ahí)
    // (y que siga más allá de la cabeza, hasta 0,8 espacios por arriba o por abajo: el borde de una redonda de verdad no)
    const runTo = (x, y, d) => { while (cl.b[y * cl.w + x]) y += d; return y; };
    const col = (x) => { for (let y = y0; y <= y1; y++) if (!cl.b[y * cl.w + x]) return false; return h.y - runTo(x, y0, -1) >= sp * 0.8 || runTo(x, y1, 1) - h.y >= sp * 0.8; };
    const side = (sg) => { for (let d = Math.round(sp * 0.25); d <= Math.round(sp * 0.95); d++) if (col(Math.round(h.x + sg * d))) return true; return false; };
    if (side(-1) && side(1)) return true;
    // Entre la barra gruesa y la fina de una repetición, con mellas en una copia mala: las dos cruzan el pentagrama entero.
    const s = st[h.staff], a = Math.round(s.lineY(0, h.x)), z = Math.round(s.lineY(4, h.x));
    const whole = (sg) => { for (let d = Math.round(sp * 0.25); d <= Math.round(sp * 0.95); d++) { let n = 0; for (let y = a; y <= z; y++) if (bin.b[y * bin.w + Math.round(h.x + sg * d)]) n++; if (n > (z - a) * 0.93) return true; } return false; };
    return whole(-1) && whole(1);
  };
  heads = heads.filter((h) => !boxed(h));
  // «Blanca» entre la plica de una negra y su corchete: el hueco que encierran. A la derecha de la plica y lejos de la cabeza.
  heads = heads.filter((h) => h.kind !== 'hueca' || !heads.some((o) => { const sp = st[h.staff].sp, v = o.dn && (!h.dn || h.dn === o.dn) && h.y > o.y ? o.dn : o.up && (!h.up || h.up === o.up) && h.y < o.y ? o.up : null; return v && o !== h && o.staff === h.staff && o.kind === 'llena' && h.x - v.x > sp * 0.05 && h.x - v.x < sp && Math.abs(h.y - o.y) > sp * 0.8 && h.y > v.y0 - sp * 0.3 && h.y < v.y1 + sp * 0.3; }));
  // Cabeza dentro de la caja de una alteración ya leída: es el hueco del sostenido o del becuadro visto en la imagen con
  // líneas (las blancas de trazo fino se buscan allí, y ahí la alteración no se ha borrado). La nota va siempre a su derecha.
  heads = heads.filter((h) => !accs.some((a) => a.staff === h.staff && h.x >= a.x - 1 && h.x <= a.x1 + 1 && Math.abs(h.y - a.y) < st[h.staff].sp * 1.3));
  hdr.forEach((hd, i) => {
    const sp = st[i].sp, near = heads.filter((h) => h.staff === i && h.x > hd.end - sp * 0.5 && h.x < hd.end + sp * 4.2);
    const up = near.filter((h) => h.step >= 0 && h.step <= 4), dn = near.filter((h) => h.step >= 4 && h.step <= 8);
    // (las cifras no llevan plica: un acorde con plica al empezar el sistema es música)
    // (y las dos cifras leídas como cabezas caen hacia la 2.ª y la 4.ª línea, sin nada entre ellas: un acorde lleva notas en medio)
    const pair = up.find((a) => !a.up && !a.dn && Math.abs(a.step - 2) <= 1 && dn.some((b) => b !== a && !b.up && !b.dn && Math.abs(b.x - a.x) < sp * 1.2 && b.step - a.step >= 3 && Math.abs(b.step - 6) <= 1 && !near.some((c) => c !== a && c !== b && Math.abs(c.x - a.x) < sp * 1.2 && c.step > a.step && c.step < b.step)));
    if (pair) hd.cand = { end: Math.max(...near.filter((h) => Math.abs(h.x - pair.x) < sp * 0.9).map((h) => h.x)) + sp * 0.8, x: pair.x };
    // Compás «C» (o «C» partida): una forma de unos dos espacios de alto centrada en la línea del medio, justo tras la armadura.
    if (!hd.time && !hd.cand) {
      const s = st[i], c = cc.comps.find((c) => { const cx = (c.x0 + c.x1) / 2, ht = (c.y1 - c.y0 + 1) / sp, wd = (c.x1 - c.x0 + 1) / sp;
        return cx > hd.end - sp * 0.5 && cx < hd.end + sp * 3.5 && ht > 1.5 && ht < 2.6 && wd > 0.9 && wd < 2.1 && Math.abs((c.y0 + c.y1) / 2 - s.lineY(2, cx)) < sp * 0.6; });
      if (c) hd.cand = { end: c.x1 + sp * 0.3, x: (c.x0 + c.x1) / 2 };
    }
  });
  // El compás va en todos los pentagramas del sistema a la misma altura: lo visto así en uno solo (sin cifras claras)
  // tiene que estar también en el de arriba o el de abajo; si no, es un acorde de blancas apiladas al empezar el sistema.
  hdr.forEach((hd, i) => {
    if (!hd.cand) return;
    const sp = st[i].sp, at = (N) => N && (N.tsBox ? (N.tsBox.x0 + N.tsBox.x1) / 2 : N.cand ? N.cand.x : null);
    if ([hdr[i - 1], hdr[i + 1]].some((N) => { const x = at(N); return x !== null && x !== undefined && Math.abs(x - hd.cand.x) < sp * 2.5; })) { hd.end = hd.cand.end; hd.time = true; }
  });
  hdr.forEach((hd) => { delete hd.cand; });
  const heads0 = keep ? heads.slice() : null;
  heads = heads.filter((h) => h.x > hdr[h.staff].end + st[h.staff].sp * 0.3 && !inClef(h));
  // Originales hechos a mano o a máquina: las rayitas de fuera no guardan la distancia del pentagrama y la nota se leía un
  // grado más allá. Manda la rayita que se ve: si la cruza por el centro, la nota va en ella; si la toca por el borde, al lado.
  heads.forEach((h) => {
    if ((h.step > -2 && h.step < 10) || !(h.up || h.dn)) return;
    const s = st[h.staff], sp = s.sp, X = Math.round(h.x), Y = Math.round(h.y), at = (x, y) => bin.b[y * bin.w + x];
    // Alto real de la cabeza en su columna (con la rayita borrada queda igual: solo importan los bordes de arriba y abajo).
    let a = 1e9, z = -1;
    for (let y = Math.round(Y - sp * 0.8); y <= Y + sp * 0.8; y++) { let n = 0; for (let d = -2; d <= 2; d++) if (at(X + d, y)) n++; if (n >= 3) { a = Math.min(a, y); z = Math.max(z, y); } }
    if ((z - a) / sp < 0.65 || (z - a) / sp > 1.25) return;
    const c = (a + z) / 2, L = [];
    for (let y = Math.round(c - sp * 0.75); y <= c + sp * 0.75; y++) {
      const on = (x) => at(x, y) || at(x, y + 1) || at(x, y + 2);
      const out = (sg) => { let n = 0, q = 0; for (let k = Math.round(sp * 0.62); k <= sp * 0.95; k++) { q++; if (on(X + sg * k)) n++; } return n / q; };
      if (out(-1) > 0.8 && out(1) > 0.8) L.push(y + 1);
    }
    if (!L.length || L[L.length - 1] - L[0] > sp * 0.4) return; // (ninguna, o dos)
    const yl = (L[0] + L[L.length - 1]) / 2, off = (c - yl) / sp, line = h.step < 0 ? s.lineY(0, h.x) : s.lineY(4, h.x), k = Math.round((yl - line) / sp);
    if (!k || (k < 0) !== (h.step < 0) || Math.abs((yl - line) / sp - k) > 0.38) return;
    const add = Math.abs(off) < 0.2 ? 0 : Math.abs(off) > 0.33 ? Math.sign(off) : null;
    if (add === null) return;
    const step = (h.step < 0 ? 0 : 8) + 2 * k + add;
    if (Math.abs(step - h.step) !== 1) return;
    if (Math.abs(k) === 1) h.raya = true;
    h.step = step; h.y = s.lineY(0, h.x) + step * sp / 2;
  });
  heads = heads.filter((h) => (h.step > -2 && h.step < 10) || ledger(h));
  // Cabeza con plica arriba y abajo (dos voces en la misma nota): cada plica lleva sus barras.
  // (también las cabezas sin plica en su columna entre la nota y la punta: son del acorde aunque no se hayan unido)
  const tipY = (h, v, up) => { const tip = up ? v.y0 : v.y1, ys = heads.filter((o) => o.up === v || o.dn === v || (o.staff === h.staff && !o.up && !o.dn && Math.abs(o.x - h.x) < st[h.staff].sp * 0.6 && (up ? o.y < h.y && o.y > tip : o.y > h.y && o.y < tip))).map((o) => o.y); return ys.length ? (up ? Math.min(...ys) : Math.max(...ys)) : h.y; };
  heads.forEach((h) => { h.beams = countBeams(cl, h, st[h.staff].sp, bin, st[h.staff], met.line, false, h.up || h.dn ? tipY(h, h.up || h.dn, !!h.up) : h.y); if (h.up && h.dn) h.beamsDn = countBeams(cl, h, st[h.staff].sp, bin, st[h.staff], met.line, true); });
  const sm = findSmall(cl, cc, st, heads, verts), inMusic = (o) => o.x > hdr[o.staff].end + st[o.staff].sp * 0.2 && !inClef(o); // nada antes de clave, armadura y compás
  heads = heads.filter((h) => !h.rest && inMusic(h)); // (bolitas de silencios de corchea, no notas; ni un bemol de la armadura visto como nota)
  // Un «silencio» en la columna de un acorde, entre sus cabezas, o pegado a una blanca o redonda, es una cabeza mal
  // leída (pasa con la del medio de un acorde).
  const inChord = (r) => { const s = st[r.staff], col = heads.filter((h) => h.staff === r.staff && !h.fake && Math.abs(h.x - r.x) < s.sp * 1.2); if (col.some((h) => h.kind === 'hueca' && Math.abs(h.x - r.x) < s.sp * 0.8 && Math.abs(h.y - r.y) < s.sp * 2)) return true; if (col.length < 2) return false; const ys = col.map((h) => h.y); return r.y > Math.min.apply(null, ys) - s.sp * 0.3 && r.y < Math.max.apply(null, ys) + s.sp * 0.3; };
  let dots = sm.dots.filter(inMusic), rests = sm.rests.filter((r) => inMusic(r) && !(r.y !== undefined && inChord(r)));
  let groups0 = groupSystems2(cl, st, verts, heads);
  // Sin clave a la vista, o el pentagrama se ve empezar mucho más tarde que los demás (lo leído al principio no es la
  // clave): la de la misma voz en otro sistema igual de la página o, si no, la que se repite cada tantos pentagramas.
  // Comparado con los otros pentagramas de su sistema; con los de toda la página solo si además salió clave de do
  // (el primer sistema de una obra suele ir sangrado entero, y ahí la clave leída suele estar bien).
  const x0s = hdr.map((q) => q.sx).sort((a, b) => a - b), mx0 = x0s[x0s.length >> 1];
  st.forEach((q, i) => { if (hdr[i].clef === 'C' && hdr[i].sx > mx0 + q.sp * 5) hdr[i].none = true; });
  groups0.forEach((g) => { if (g.length < 2) return; g.forEach((i) => { const others = g.filter((j) => j !== i).map((j) => hdr[j].sx).sort((a, b) => a - b); if (hdr[i].sx > others[others.length >> 1] + st[i].sp * 5) hdr[i].none = true; }); });
  const period = (() => { let best = 0, bp = 0; for (let P = 2; P <= 8; P++) { let n = 0, ok = 0; for (let i = 0; i + P < st.length; i++) if (!hdr[i].none && !hdr[i + P].none) { n++; if (hdr[i].clef === hdr[i + P].clef) ok++; } if (n >= 3 && ok / n >= 0.9 && ok / n > best) { best = ok / n; bp = P; } } return bp; })();
  st.forEach((q, i) => {
    if (!hdr[i].none) return;
    const g = groups0.find((x) => x.indexOf(i) >= 0), k = g ? g.indexOf(i) : -1;
    const o = g && groups0.find((g2) => g2 !== g && g2.length === g.length && !hdr[g2[k]].none);
    if (o) hdr[i].clef = hdr[o[k]].clef;
    else if (period) { const j = [i - period, i + period, i - 2 * period, i + 2 * period].find((x) => x >= 0 && x < st.length && !hdr[x].none); if (j !== undefined) hdr[i].clef = hdr[j].clef; }
  });
  // Como un músico: si las claves de la página se repiten exactas cada «period» pentagramas (solista, coro y piano:
  // sol-sol-sol-sol-fa-sol-fa…), cada tanda es un sistema. Manda sobre las líneas que unen pentagramas si estas lo
  // parten en trozos (un solista con barras aparte) o si juntan varias tandas en uno; solo dos tandas de dos pueden
  // ser de verdad un sistema (dos voces y piano: sol-fa-sol-fa), y entonces no se toca. Vale una clave mal leída.
  let byPeriod = false;
  const posClef = (k) => { const c = {}; for (let i = k; i < st.length; i += period) c[hdr[i].clef] = (c[hdr[i].clef] || 0) + 1; return Object.keys(c).sort((a, b) => c[b] - c[a])[0]; };
  const odd = period >= 2 ? st.filter((q, i) => hdr[i].clef !== posClef(i % period)).length : 99;
  if (period >= 2 && st.length % period === 0 && st.length / period >= 2 && odd <= 1 && new Set(Array.from({ length: period }, (_, k) => posClef(k))).size > 1) {
    const chunk = (i) => Math.floor(i / period), inOne = (g) => chunk(g[0]) === chunk(g[g.length - 1]);
    const whole = (g) => g[0] % period === 0 && g.length % period === 0;
    const out = [];
    let ok = true, changed = false;
    groups0.forEach((g) => {
      // (no si la tanda junta dos sistemas seguros: la línea del principio cierra cada uno; pasa con el piano que lleva la
      // mano izquierda en clave de sol en unos sistemas y no en otros)
      if (inOne(g)) { if (g.length < period) { if (g.sure && g.length >= 2 && groups0.some((o) => o !== g && o.sure && o.length >= 2 && inOne(o) && chunk(o[0]) === chunk(g[0]))) ok = false; changed = true; } return; }
      if (whole(g) && (g.length / period >= 3 || period >= 3)) { changed = true; return; }
      if (whole(g)) { out.push(g); return; }
      ok = false;
    });
    if (ok) {
      for (let c = 0; c < st.length / period; c++) {
        const g = Array.from({ length: period }, (_, k) => c * period + k);
        if (!out.some((o) => o.indexOf(g[0]) >= 0)) out.push(g);
      }
      groups0 = out.sort((a, b) => a[0] - b[0]); byPeriod = changed || groups0.every((g) => g.length === period);
      if (byPeriod) groups0.forEach((g) => { g.sure = true; }); // (seguros: ninguna regla de la obra los vuelve a partir)
    }
  }
  // Voces con sus barras aparte y el piano con las suyas unidas: los pentagramas sueltos que van justo encima de una
  // pareja sol-fa unida (o de un grupo que acaba en ella: el coro unido y el solista aparte) son de su sistema (así salen sistemas de distinto tamaño en una página, si calla un solista).
  if (!byPeriod && groups0.some((g) => g.length === 1)) {
    const out = [];
    let run = [];
    groups0.forEach((g) => {
      if (g.length === 1) { run.push(g[0]); return; }
      const L = g.length;
      if (L >= 2 && L <= 6 && run.length && run[run.length - 1] === g[0] - 1 && hdr[g[L - 2]].clef !== 'F' && hdr[g[L - 1]].clef === 'F') { const m = run.concat(g); m.sure = true; out.push(m); run = []; return; }
      run.forEach((i) => out.push([i])); run = []; out.push(g);
    });
    run.forEach((i) => out.push([i]));
    groups0 = out;
  }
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
      // (las líneas del pentagrama pueden empezar ya sobre la llave: se ven empezar algo antes de la línea del sistema)
      if (c.x1 > p.x0 + sp * 1.5 || c.x0 > p.x0 + sp * 0.3 || c.y0 > p.lineY(0, c.x1) + sp || c.y1 < q.lineY(4, c.x1) - sp) continue;
      const yp = (p.lineY(0, c.x1) + p.lineY(4, c.x1)) / 2, yq = (q.lineY(0, c.x1) + q.lineY(4, c.x1)) / 2, g = (p.lineY(4, c.x1) + q.lineY(0, c.x1)) / 2;
      const lp = left(yp), lq = left(yq), lg = left(g);
      if (lp !== null && lq !== null && lg !== null && lg < Math.min(lp, lq) - sp * 0.3 && piano.indexOf(i) < 0) { piano.push(i, i + 1); continue; }
      // Llave fina (apenas se curva): su punto más a la izquierda cae en el hueco entre los dos pentagramas, y los
      // extremos, que se curvan hacia la derecha, quedan más a la derecha que el centro de cada pentagrama.
      // (un corchete recto tiene la misma x de arriba abajo)
      const tip = []; for (let y = c.y0; y <= c.y1; y++) { const l = left(y); if (l !== null && l <= c.x0 + 1) tip.push(y); }
      if (!tip.length || lp === null || lq === null || piano.indexOf(i) >= 0) continue;
      const ty = (tip[0] + tip[tip.length - 1]) / 2, e0 = left(c.y0 + (c.y1 - c.y0) * 0.08), e1 = left(c.y1 - (c.y1 - c.y0) * 0.08);
      if (Math.abs(ty - g) < sp && tip[tip.length - 1] - tip[0] < sp * 2 && Math.min(lp, lq) >= c.x0 + sp * 0.08 && e0 !== null && e1 !== null && Math.min(e0, e1) >= c.x0 + sp * 0.2) { piano.push(i, i + 1); continue; }
      // Llave con los brazos tan abombados como la punta: la punta es un pico (a medio espacio por arriba y por abajo ya
      // queda más a la derecha), en el hueco entre los dos pentagramas.
      let m = 1e9, my = 0;
      for (let y = Math.round(g - sp); y <= g + sp; y++) { const l = left(y); if (l !== null && l < m) { m = l; my = y; } }
      const ca = left(my - sp * 0.5), cb = left(my + sp * 0.5);
      if (m <= c.x0 + 1 && ca !== null && cb !== null && Math.min(ca, cb) >= m + sp * 0.1 && e0 !== null && e1 !== null && Math.min(e0, e1) >= c.x0 + sp * 0.2 && c.x1 - c.x0 >= sp * 0.4) piano.push(i, i + 1);
    }
  });
  { const q = brokenBars(groups0, verts, heads, st, bin); verts = q.verts; heads = q.heads; dots = dots.filter((d) => !d.head || heads.indexOf(d.head) >= 0); }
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
  // Cambio de compás a mitad de sistema: justo tras una barra, las dos cifras llenando el pentagrama de la línea de
  // arriba a la de abajo, a la misma altura en otro pentagrama del sistema. Lo que cae dentro no son notas (si no, el
  // «2/4» se leía como un acorde en todas las voces).
  const tsMid = [];
  st.forEach((s, i) => {
    const sp = s.sp, seen = [];
    verts.filter((v) => v.x > hdr[i].end + sp && v.y0 <= s.lineY(0, v.x) + sp * 0.4 && v.y1 >= s.lineY(4, v.x) - sp * 0.4).forEach((v) => {
      const t = timeSig(s, v.x + sp * 0.2);
      if (!t || t.c || t.x0 < v.x || t.x0 - v.x > sp * 2.5 || seen.some((q) => Math.abs(q.x0 - t.x0) < sp)) return;
      seen.push(t); tsMid.push({ staff: i, x0: t.x0, x1: t.x1, bar: v.x, bot: readTimeBottom(bin, s, t, met.line) });
    });
  });
  const tsOk = tsMid.filter((t) => { const g = groups0.find((x) => x.indexOf(t.staff) >= 0) || [t.staff]; return tsMid.some((o) => o !== t && o.staff !== t.staff && g.indexOf(o.staff) >= 0 && Math.abs(o.x0 - t.x0) < st[t.staff].sp * 1.5); });
  if (tsOk.length) {
    const inTs = (o) => tsOk.some((t) => { const sp = st[t.staff].sp; return t.staff === o.staff && o.x > Math.min(t.x0 - sp * 0.4, t.bar + sp * 0.3) && o.x < t.x1 + sp * 0.4; });
    heads = heads.filter((h) => !inTs(h)); rests = rests.filter((r) => !inTs(r)); dots = dots.filter((d) => !inTs(d)); accs = accs.filter((a) => !inTs(a));
  }
  let arcs = findArcs(cl, cc, st, heads).filter((a) => inMusic({ x: a.x1, staff: a.staff }));
  arcs = arcs.concat(findTies(bin, st, heads, met, arcs));
  // Coro de cuatro en sol, sol, sol, fa: el tercero es el tenor y suena una octava más grave aunque no lleve el 8.
  const cf = (i) => (i >= 0 && i < st.length ? hdr[i].clef : '');
  // (solo si la página se repite cada 4 o más pentagramas: voz y piano, sol-sol-fa, no es un coro)
  // El tenor escrito en sol va en el papel tan alto o más que la contralto (suena una octava más grave); una contralto de
  // verdad queda por debajo de la soprano (así no se confunde con «solista, soprano, contralto, barítono»).
  const stepOf = (i) => { const hs = heads.filter((h) => h.staff === i); return hs.length ? hs.reduce((n, h) => n + h.step, 0) / hs.length : null; };
  const highAsAlto = (i) => { const a = stepOf(i - 1), t = stepOf(i); return a !== null && t !== null && t <= a + 0.5; };
  if (period >= 4) st.forEach((q, i) => { if (highAsAlto(i) && cf(i) === 'G' && cf(i - 1) === 'G' && cf(i - 2) === 'G' && cf(i + 1) === 'F' && (i < 3 || cf(i - 3) === 'F') && piano.indexOf(i) < 0 && piano.indexOf(i - 1) < 0) hdr[i].clef = 'G8'; });
  // Pentagramas por sistema según las claves, si su patrón no es todo igual (sol, sol, sol con 8, fa…).
  const sysPeriod = period && new Set(hdr.slice(0, period).map((h) => h.clef)).size > 1 ? period : 0;
  const out = { st, hdr, clefs, accs, verts, heads, dots, rests, groups0, piano, arcs, sysPeriod, byPeriod, tsMid: tsOk, w: img.w, h: img.h, place: img.place };
  if (keep) out.im = { bin, cl, met, heads0 };
  return out;
}
// Caja de la página en coordenadas de la imagen (y virtual = −fila), contando el margen alrededor del escaneo.
function pageBox(A) {
  const pl = A.place || { x: 0, y: 0, w: 1, h: 1 }, w = (A.w || 1) / (pl.w || 1), h = (A.h || 1) / (pl.h || 1);
  return { x0: -pl.x * w, top: pl.y * h, w, h };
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
  // Dos voces en la misma columna: la plica que sube de la de arriba y la que baja de la de abajo salen como una sola raya
  // vertical. El lector digital busca una plica que acabe en la cabeza; esa sigue más allá y la corchea quedaba en negra.
  // Se parte en dos, cada trozo desde su cabeza.
  const split = new Map();
  heads.forEach((hu) => {
    const v = hu.up;
    if (!v || split.has(v)) return;
    const hd = heads.find((o) => o !== hu && o.dn === v && o.y > hu.y + st[hu.staff].sp * 0.3);
    if (hd) split.set(v, { up: { x: v.x, y0: v.y0, y1: hu.y, wd: v.wd }, dn: { x: v.x, y0: hd.y, y1: v.y1, wd: v.wd } });
  });
  const upOf = (h) => (h.up && split.has(h.up) ? split.get(h.up).up : h.up), dnOf = (h) => (h.dn && split.has(h.dn) ? split.get(h.dn).dn : h.dn);
  heads.forEach((h) => {
    const i = h.staff, sp = st[i].sp, v = upOf(h) || dnOf(h);
    let gx = h.x - sp * 0.62;
    if (h.up) gx = h.up.x - sp * 1.33; else if (h.dn) gx = h.dn.x;
    h.id = (A.pg || 0) + ':' + i + ':' + Math.round(h.x / 4) + ':' + h.step;
    const hollow = flips && flips.has('n' + h.id) ? false : h.kind !== 'llena' || (flips && flips.has(h.id));
    const mark = (m) => flips && flips.has(m + h.id), nb = mark('f') ? 0 : h.beams || 0; // (correcciones por el compás: fixByMeter en omrscore.js)
    h.gx = gx; h.gy = vy(i, h.x, h.y);
    G(!hollow ? 0xCF : v || mark('w') ? 0xFA : 0x77, gx, h.gy, i, sp * 1.25);
    if (mark('+')) G(0x2E, gx + sp * 2, h.gy, i, sp * 0.4);
    if (v && !stemOf.has(v)) stemOf.set(v, { i, beams: nb, up: !!h.up });
    else if (v) stemOf.get(v).beams = Math.max(stemOf.get(v).beams, nb);
    if (h.up && h.dn && !stemOf.has(dnOf(h))) stemOf.set(dnOf(h), { i, beams: h.beamsDn || 0, up: false });
  });
  [].concat(...verts.map((v) => (split.has(v) ? [split.get(v).up, split.get(v).dn] : [v]))).forEach((v) => {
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
  dots.forEach((d) => flips && d.head && flips.has('d' + d.head.id) ? null : G(0x2E, d.x, vy(d.staff, d.x, d.y), d.staff, st[d.staff].sp * 0.4));
  const RC = { W: 0xB7, 2: 0xEE, 1: 0xCE, 0.5: 0xE4 };
  rests.forEach((r) => { const q = flips && flips.has('q' + (A.pg || 0) + ':' + r.staff + ':' + Math.round(r.x)); G(RC[q ? 1 : r.kind], r.x, q ? V0[r.staff] - st[r.staff].sp * 2 : vy(r.staff, r.x, r.y), r.staff); });
  // Clave y armadura (la votada en su sistema y los de al lado; o una para todos).
  st.forEach((s, i) => {
    const sp = s.sp, cx = s.x0 + sp * 0.5, h = hdr[i], key = Array.isArray(keyVote) ? keyVote[i] || 0 : keyVote || 0;
    G(CLEFC[h.clef] || 0x26, cx, V0[i] - sp * 2, i, sp * 2.5);
    const P = KEYPOS[h.clef === 'G8' ? 'G' : h.clef] || KEYPOS.G;
    for (let k = 0; k < Math.abs(key); k++) G(key > 0 ? 0x23 : 0x62, cx + sp * (2.6 + k), V0[i] - (key > 0 ? P.s : P.f)[k] * sp / 2, i, sp * 0.6);
  });
  // Cambios de clave: desde ahí, las notas de ese pentagrama se leen con la nueva.
  (A.clefs || []).forEach((c) => G(CLEFC[c.clef], c.x, V0[c.staff] - st[c.staff].sp * 2, c.staff, c.x1 - c.x));
  vst.forEach((v, i) => { v.tag = 'clave ' + hdr[i].clef; const ts = (A.tsMid || []).filter((t) => t.staff === i).map((t) => t.x0); if (ts.length) v.ts = ts; });
  let groups = A.groups0;
  if (sysSize > 1 && !A.byPeriod) groups = [].concat(...groups.map((g) => (!g.sure && g.length > sysSize && g.length % sysSize === 0 ? Array.from({ length: g.length / sysSize }, (_, k) => g.slice(k * sysSize, (k + 1) * sysSize)) : [g])));
  // Trozos de sistema seguidos (no se vio la línea que los une) que juntos forman uno completo con las mismas claves
  // que los sistemas enteros de la página: son un sistema. Si no, la soprano y la contralto sueltas serían la misma voz.
  // (solo si en esta página las claves se repiten cada sysSize pentagramas: hay obras con sistemas de distinto tamaño)
  if (sysSize > 1 && A.sysPeriod === sysSize) {
    const pat = (g) => g.map((i) => hdr[i].clef).join(' '), full = groups.filter((g) => g.length === sysSize).map(pat);
    const out = [];
    let buf = [];
    const size = () => buf.reduce((n, g) => n + g.length, 0);
    groups.forEach((g) => {
      if (g.length >= sysSize) { out.push(...buf, g); buf = []; return; }
      if (buf.length && buf[buf.length - 1][buf[buf.length - 1].length - 1] + 1 !== g[0]) { out.push(...buf); buf = []; }
      buf.push(g);
      while (size() > sysSize) out.push(buf.shift());
      if (size() === sysSize) { const m = [].concat(...buf); if (!full.length || full.indexOf(pat(m)) >= 0) { out.push(m); buf = []; } }
    });
    groups = out.concat(buf);
  }
  const systems = groups.map((g) => g.map((i) => vst[i]));
  const votes = {};
  hdr.forEach((h) => { votes[h.key.key] = (votes[h.key.key] || 0) + h.key.score; });
  return { st, V0, heads, verts, dots, tsMid: A.tsMid, page: { box: pageBox(A), staves: vst, systems, glyphs, V, beams, arcs: (A.arcs || []).map((a) => ({ x0: a.x0, x1: a.x1, y: vy(a.staff, (a.x0 + a.x1) / 2, a.y) })), texts: [], hl: [] }, info: { accs: accs.length, staves: st.length, heads: heads.length, rests: rests.length, dots: dots.length, clefs: hdr.map((h) => h.clef).join(' '), votes, systems: systems.map((s) => s.length).join('+') } };
}
