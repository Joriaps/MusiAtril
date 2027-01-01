// Lector de notas de partituras PDF digitales (Finale, Sibelius… con fuentes Sonata: Maestro, Petrucci, Opus).
// Lee los símbolos de la fuente musical y la geometría (pentagramas, plicas, barras, arcos) y saca, por voz,
// las notas con su tiempo y duración. Todo ocurre en el iPad: no se envía nada a ningún sitio.
// Las partituras escaneadas o fotografiadas (imágenes) todavía no se pueden leer.
const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function geometry(ol, O) {
  let ctm = [1, 0, 0, 1, 0, 0], lw = 1;
  const stack = [], lines = [], fills = [];
  let pend = [];
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === O.save) stack.push([ctm, lw]);
    else if (fn === O.restore) { const s = stack.pop(); if (s) { ctm = s[0]; lw = s[1]; } }
    else if (fn === O.transform) ctm = mul(a, ctm);
    else if (fn === O.setLineWidth) lw = a[0];
    else if (fn === O.constructPath) {
      const ops = a[0], c = a[1];
      let k = 0, cur = null, sub = [];
      for (const op of ops) {
        if (op === O.moveTo) { if (sub.length) pend.push(sub); cur = ap(ctm, c[k], c[k + 1]); sub = [cur]; k += 2; }
        else if (op === O.lineTo) { cur = ap(ctm, c[k], c[k + 1]); sub.push(cur); k += 2; }
        else if (op === O.curveTo) { cur = ap(ctm, c[k + 4], c[k + 5]); sub.push(cur, 'c'); k += 6; }
        else if (op === O.curveTo2 || op === O.curveTo3) { cur = ap(ctm, c[k + 2], c[k + 3]); sub.push(cur, 'c'); k += 4; }
        else if (op === O.rectangle) {
          if (sub.length) pend.push(sub);
          const x = c[k], y = c[k + 1], w = c[k + 2], h = c[k + 3];
          pend.push([ap(ctm, x, y), ap(ctm, x + w, y), ap(ctm, x + w, y + h), ap(ctm, x, y + h), ap(ctm, x, y)]); sub = []; k += 4;
        } else if (op === O.closePath) { if (sub.length) sub.push(sub[0]); }
      }
      if (sub.length) pend.push(sub);
    } else if (fn === O.stroke || fn === O.closeStroke) {
      const w = lw * Math.hypot(ctm[0], ctm[1]);
      pend.forEach((s) => { const pts = s.filter((p) => p !== 'c'); const curve = s.includes('c'); for (let j = 1; j < pts.length; j++) lines.push({ a: pts[j - 1], b: pts[j], w, curve }); });
      pend = [];
    } else if (fn === O.fill || fn === O.eoFill || fn === O.fillStroke || fn === O.eoFillStroke || fn === O.closeFillStroke || fn === O.closeEOFillStroke) {
      pend.forEach((s) => { const pts = s.filter((p) => p !== 'c'); if (pts.length < 3) return; const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); fills.push({ pts, curve: s.includes('c'), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }); });
      pend = [];
    } else if (fn === O.endPath) pend = [];
  }
  return { lines, fills };
}

const MUSIC = /maestro|petrucci|opus|sonata|engraver font|jazz|broadway/i, NOTMUSIC = /text|plantin|times|arial|helvet/i;
// Códigos de la distribución Sonata (byte bajo del carácter).
const HEAD = { 0xCF: 1, 0xFA: 2, 0x77: 4, 0xC0: 1 }, CLAP = 0xC0, CLEF = { 0x26: 'G', 0x3F: 'F', 0x42: 'C', 0x56: 'G8' };
const ACC = { 0x23: 1, 0x62: -1, 0x6E: 0, 0xBA: -2, 0xDC: 2 }, REST = { 0xB7: 'W', 0xEE: 2, 0xCE: 1, 0xE4: 0.5, 0xC5: 0.25 };
const FERMATA = { 0x55: 1, 0x75: 1 };
// Matices (fuente Sonata) → volumen relativo (mf = 1).
const DYN = { 0xB8: 0.35, 0xB9: 0.45, 0x70: 0.6, 0x50: 0.78, 0x46: 1, 0x66: 1.2, 0xC4: 1.35, 0xEC: 1.45 };
const FLAG = { 0x6A: 1, 0x4A: 1, 0x72: 2, 0x52: 2 };
// Mac Roman → byte, por si pdf.js entrega Unicode en vez del área privada.
const MACROMAN = "ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ";
// mac: la fuente llega como texto Mac Roman (œ, ‰…); si no, como Latin-1 (Ï, ä…).
const code = (ch, mac) => { const c = ch.codePointAt(0); if (c >= 0xF000 && c <= 0xF0FF) return c - 0xF000; if (c < 0x80) return c; const i = MACROMAN.indexOf(ch); if (mac && i >= 0) return 0x80 + i; if (c < 0x100) return c; return i >= 0 ? 0x80 + i : c & 0xFF; };
// pdf.js descompone algunos símbolos en espacio + acento combinante (˙ → " ̇"): se recomponen.
const SPACING = { '̇': '˙', '̈': '¨', '́': '´', '̧': '¸', '̊': '˚', '̃': '˜', '̄': '¯', '̆': '˘', '̋': '˝', '̨': '˛', '̌': 'ˇ', '̂': 'ˆ' };
const recompose = (str) => str.replace(/ ([̀-ͯ])/g, (m, k) => SPACING[k] || m);
const macFonts = {};
const NAMES = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'], SEMI = [0, 2, 4, 5, 7, 9, 11];
const SHARPS = [3, 0, 4, 1, 5, 2, 6], FLATS = [6, 2, 5, 1, 4, 0, 3]; // letras (Do=0) en orden de armadura

export function readPage(pg, OPS) {
  return pg.getOperatorList().then((ol) => pg.getTextContent().then((tc) => buildPage(pg, tc, geometry(ol, OPS))));
}
function buildPage(pg, tc, g) {
  const fontOf = (id) => { try { return pg.commonObjs.get(id).name || ''; } catch (e) { return ''; } };
  const glyphs = [];
  const music = tc.items.map((it) => ({ it, fn: fontOf(it.fontName).replace(/^[A-Z]{6}\+/, '') })).filter((m) => MUSIC.test(m.fn) && !NOTMUSIC.test(m.fn));
  music.forEach((m) => { if ([...m.it.str].some((ch) => { const c = ch.codePointAt(0); return c > 0xFF && c < 0xF000 && !(c >= 0x300 && c <= 0x36F); })) macFonts[m.fn] = true; });
  music.forEach(({ it, fn }) => {
    const chars = [...recompose(it.str)], size = Math.hypot(it.transform[0], it.transform[1]), n = chars.length || 1;
    // Fuente «Special» de Sibelius (OpusSpecial…): solo su puntillo (AA) es nota; corchetes, llaves y adornos se apartan.
    const special = /special/i.test(fn);
    chars.forEach((ch, i) => glyphs.push({ c: special ? (code(ch, macFonts[fn]) === 0xAA ? 0x2E : 0x100 + code(ch, macFonts[fn])) : code(ch, macFonts[fn]), x: it.transform[4] + (it.width / n) * i, y: it.transform[5], size, w: it.width / n, font: fn }));
  });
  // Un unísono a veces se dibuja dos veces en el mismo sitio: basta con uno.
  const seen = {};
  for (let i = glyphs.length - 1; i >= 0; i--) { const g = glyphs[i], k = g.c + ':' + Math.round(g.x * 4) + ':' + Math.round(g.y * 4); if (seen[k]) glyphs.splice(i, 1); else seen[k] = 1; }
  // Pentagramas: 5 líneas horizontales equidistantes.
  const H = g.lines.filter((l) => Math.abs(l.a[1] - l.b[1]) < 0.3 && Math.abs(l.a[0] - l.b[0]) > 30).map((l) => ({ y: l.a[1], x0: Math.min(l.a[0], l.b[0]), x1: Math.max(l.a[0], l.b[0]) }))
    .concat(g.fills.filter((f) => !f.curve && f.y1 - f.y0 < 1.2 && f.x1 - f.x0 > 30).map((f) => ({ y: (f.y0 + f.y1) / 2, x0: f.x0, x1: f.x1 })));
  const rows = [];
  H.sort((a, b) => b.y - a.y || a.x0 - b.x0).forEach((l) => { const r = rows.find((q) => Math.abs(q.y - l.y) < 0.4 && l.x0 < q.x1 + 5 && l.x1 > q.x0 - 5); if (r) { r.x0 = Math.min(r.x0, l.x0); r.x1 = Math.max(r.x1, l.x1); } else rows.push({ ...l }); });
  rows.sort((a, b) => b.y - a.y || a.x0 - b.x0);
  const staves = [], used = new Set();
  rows.forEach((r, i) => {
    if (used.has(i)) return;
    const grp = [i];
    for (let j = i + 1; j < rows.length && grp.length < 5; j++) {
      const last = rows[grp[grp.length - 1]], d = last.y - rows[j].y;
      if (Math.abs(rows[j].x0 - r.x0) > 8) continue;
      if (grp.length === 1 ? d > 2 && d < 12 : Math.abs(d - (rows[grp[0]].y - rows[grp[1]].y)) < 0.4) grp.push(j); else if (d > 12) break;
    }
    if (grp.length === 5) { grp.forEach((k) => used.add(k)); const top = rows[grp[0]].y, bot = rows[grp[4]].y; staves.push({ top, bot, sp: (top - bot) / 4, x0: r.x0, x1: r.x1 }); }
  });
  staves.sort((a, b) => b.top - a.top || a.x0 - b.x0);
  // Sistemas: pentagramas unidos por la línea vertical del principio.
  const V = g.lines.filter((l) => Math.abs(l.a[0] - l.b[0]) < 0.4 && Math.abs(l.a[1] - l.b[1]) > 2).map((l) => ({ x: l.a[0], y0: Math.min(l.a[1], l.b[1]), y1: Math.max(l.a[1], l.b[1]), w: l.w }))
    .concat(g.fills.filter((f) => !f.curve && f.x1 - f.x0 < 1.2 && f.y1 - f.y0 > 2).map((f) => ({ x: (f.x0 + f.x1) / 2, y0: f.y0, y1: f.y1, w: f.x1 - f.x0 })));
  const systems = [];
  staves.forEach((s) => {
    const prev = systems.length && systems[systems.length - 1], p = prev && prev[prev.length - 1];
    const joined = p && Math.abs(p.x0 - s.x0) < 3 && V.some((v) => Math.abs(v.x - s.x0) < 3 && v.y1 >= p.bot - 1 && v.y0 <= s.top + 1);
    if (joined) prev.push(s); else systems.push([s]);
  });
  const staffOf = (y) => { let best = null, bd = 1e9; staves.forEach((s) => { const d = y > s.top ? y - s.top : y < s.bot ? s.bot - y : 0; if (d < bd && d < s.sp * 6) { bd = d; best = s; } }); return best; };
  glyphs.forEach((gl) => { gl.staff = staffOf(gl.y); });
  // Barras de corchea: cuadriláteros finos (no el fondo de la página ni otros rectángulos grandes).
  const beams = g.fills.filter((f) => !f.curve && f.pts.length >= 4 && f.pts.length <= 6 && f.x1 - f.x0 > 2 && f.x1 - f.x0 < 300 && f.y1 - f.y0 < 25).map((f) => {
    // Grosor de verdad: altura en el borde izquierdo y en el derecho (una barra inclinada tiene la caja más alta que su grosor).
    const side = (x) => { const ys = f.pts.filter((p) => Math.abs(p[0] - x) < 0.6).map((p) => p[1]); return ys.length ? Math.max(...ys) - Math.min(...ys) : 99; };
    return Object.assign({}, f, { thick: (side(f.x0) + side(f.x1)) / 2 });
  });
  // Arcos (ligaduras y ligaduras de expresión): curvas casi horizontales.
  const arcs = g.fills.filter((f) => f.curve && f.x1 - f.x0 > 3 && f.y1 - f.y0 < 12).map((f) => ({ x0: f.x0, x1: f.x1, y: (f.y0 + f.y1) / 2 }))
    .concat(g.lines.filter((l) => l.curve && Math.abs(l.a[0] - l.b[0]) > 3 && Math.abs(l.a[1] - l.b[1]) < 12).map((l) => ({ x0: Math.min(l.a[0], l.b[0]), x1: Math.max(l.a[0], l.b[0]), y: (l.a[1] + l.b[1]) / 2 })));
  // Textos sueltos (para casillas 1. y 2.) y líneas horizontales cortas (corchetes de casilla).
  const texts = tc.items.map((it) => { const fn = fontOf(it.fontName).replace(/^[A-Z]{6}\+/, ''); return { s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, rot: Math.abs(it.transform[1]) > 0.01 || Math.abs(it.transform[2]) > 0.01, mus: MUSIC.test(fn) && !NOTMUSIC.test(fn) }; });
  const hl = g.lines.filter((l) => Math.abs(l.a[1] - l.b[1]) < 0.3 && Math.abs(l.a[0] - l.b[0]) > 5).map((l) => ({ x0: Math.min(l.a[0], l.b[0]), x1: Math.max(l.a[0], l.b[0]), y: l.a[1] }));
  // Nombre de cada pentagrama: el texto a su izquierda (sin símbolos de la fuente musical), unido por líneas y con
  // espacios donde hay hueco. Cada trozo va al pentagrama más cercano.
  const left = texts.filter((t) => t.s.trim() && !t.mus && !t.rot && !/[\uE000-\uF8FF]/.test(t.s));
  const join = (l) => {
    const rows = [];
    l.slice().sort((a, b) => b.y - a.y || a.x - b.x).forEach((t) => { const r = rows.find((q) => Math.abs(q.y - t.y) < 2); if (r) r.items.push(t); else rows.push({ y: t.y, items: [t] }); });
    return rows.map((r) => r.items.sort((a, b) => a.x - b.x).reduce((s, t, i, a) => s + (i && t.x - (a[i - 1].x + a[i - 1].w) > 1 ? ' ' : '') + t.s, '')).join(' ').replace(/\s+/g, ' ').trim();
  };
  const near = (t) => { let best = null, bd = 1e9; staves.forEach((st) => { const d = Math.abs(t.y - (st.top + st.bot) / 2); if (t.x < st.x0 - 2 && d < bd && d < st.sp * 6) { bd = d; best = st; } }); return best; };
  const mine = new Map();
  left.forEach((t) => { const st = near(t); if (st) { if (!mine.has(st)) mine.set(st, []); mine.get(st).push(t); } });
  staves.forEach((st) => { st.label = join(mine.get(st) || []); });
  // Un nombre entre dos pentagramas seguidos (unidos por llave, como el piano) es de los dos.
  systems.forEach((sys) => sys.forEach((st, k) => {
    const nx = sys[k + 1]; if (!nx) return;
    const mid = join(left.filter((t) => t.x < st.x0 - 2 && t.y < st.bot && t.y > nx.top));
    if (mid) { if (st.label.indexOf(mid) < 0) st.label = (st.label + ' ' + mid).trim(); if (nx.label.indexOf(mid) < 0) nx.label = (nx.label + ' ' + mid).trim(); }
  }));
  const v = pg.view || [0, 0, 1, 1];
  return { staves, systems, glyphs, V, beams, arcs, texts, hl, box: { x0: v[0], top: v[3], w: (v[2] - v[0]) || 1, h: (v[3] - v[1]) || 1 } };
}

// Algunas partituras ocultan los pentagramas que callan: el sistema puede tener menos pentagramas.
// Entonces cada pentagrama se reconoce por su nombre (también abreviado: «Soprano» = «S.», «Veu 1» = «v.1»)
// frente al sistema más completo. Si todos los sistemas tienen los mismos pentagramas, cuenta la posición.
const normName = (l) => String(l || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
function sameStaff(a, b) {
  const x = normName(a), y = normName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const nx = (x.match(/\d+$/) || [''])[0], ny = (y.match(/\d+$/) || [''])[0];
  if (nx !== ny) return false;
  const px = x.slice(0, x.length - nx.length), py = y.slice(0, y.length - ny.length);
  return !!px && !!py && px[0] === py[0] && (px.indexOf(py) === 0 || py.indexOf(px) === 0 || px.length <= 2 || py.length <= 2);
}
function staffMap(pages) {
  const all = [].concat(...pages.map((P) => P.systems)), map = new Map();
  if (!all.length) return map;
  // El sistema de referencia: de los más largos, el que más se repite (nombres y claves); uno mal leído no manda.
  const L = Math.max(...all.map((x) => x.length)), sig = (x) => x.map((q) => (q.label || '') + '/' + (q.tag || '')).join('+'), cnt = {};
  all.forEach((x) => { if (x.length === L) cnt[sig(x)] = (cnt[sig(x)] || 0) + 1; });
  const ref = all.filter((x) => x.length === L).sort((a, b) => cnt[sig(b)] - cnt[sig(a)])[0];
  all.forEach((sys) => {
    if (sys.length === ref.length) { sys.forEach((st, k) => map.set(st, k)); return; }
    let from = 0;
    sys.forEach((st, k) => {
      // Por nombre, en orden (sin volver atrás); si no hay nombre que encaje, el hueco que toque.
      let j = -1;
      for (let r = from; r < ref.length; r++) if (sameStaff(st.label || st.tag, ref[r].label || ref[r].tag)) { j = r; break; } // tag: la clave, en partituras escaneadas sin nombres
      if (j < 0) j = Math.min(ref.length - 1, Math.max(from, ref.length - (sys.length - k)));
      map.set(st, j); from = j + 1;
    });
  });
  return map;
}

// Tresillos: un «3» pequeño encima o debajo de un grupo de notas (fuera del pentagrama, no es la cifra del compás).
// El grupo son las columnas seguidas alrededor del número que suman tres veces la figura más corta; duran 2/3.
function tuplets(P, st, sp, notes, rests) {
  const nearest = (y) => P.staves.slice().sort((a, b) => Math.max(0, a.bot - y, y - a.top) - Math.max(0, b.bot - y, y - b.top))[0];
  P.texts.filter((t) => /^\s*3\s*$/.test(t.s) && (t.y > st.top - sp * 0.1 ? t.y - st.top < sp * 5 : t.y < st.bot - sp * 0.6 && st.bot - t.y < sp * 6) && nearest(t.y) === st).forEach((t) => {
    const above = t.y > st.top - sp * 0.1, two = notes.filter((n) => n.sx !== null && notes.some((m) => m.sx !== null && m.up !== n.up && Math.abs(m.x - n.x) < sp * 1.7)).length > notes.length * 0.15;
    const x = t.x + (t.w || sp * 0.6) / 2;
    const cols = [];
    notes.filter((n) => !two || n.sx === null || n.up === above).forEach((n) => { const c = cols.find((q) => Math.abs(q.x - n.x) < sp * 0.35); if (c) { c.q = Math.min(c.q, n.q); c.items.push(n); } else cols.push({ x: n.x, q: n.q, items: [n] }); });
    rests.filter((r) => !r.w && (!two || (above ? r.pos > -0.5 : r.pos < 0.5))).forEach((r) => cols.push({ x: r.x, q: r.q, items: [r] }));
    cols.sort((a, b) => a.x - b.x);
    if (!cols.length) return;
    const i = cols.reduce((b, c, j) => (Math.abs(c.x - x) < Math.abs(cols[b].x - x) ? j : b), 0);
    if (Math.abs(cols[i].x - x) > sp * 2.5) return;
    let best = null;
    for (let a = Math.max(0, i - 5); a <= i; a++) {
      for (let b = i; b < Math.min(cols.length, a + 6); b++) {
        const w = cols.slice(a, b + 1), u = Math.min(...w.map((c) => c.q)), s = w.reduce((v, c) => v + c.q, 0);
        if (w.length < 2 || Math.abs(s - 3 * u) > 0.01 || w.some((c) => c.items.some((n) => n.tup))) continue;
        if (cols[a].x > x + sp || cols[b].x < x - sp) continue;
        const off = Math.abs((cols[a].x + cols[b].x) / 2 - x);
        if (!best || off < best.off - 0.01) best = { off, w };
      }
    }
    if (best) best.w.forEach((c) => c.items.forEach((n) => { n.q = n.q * 2 / 3; n.tup = true; }));
  });
}

// Armadura: alteraciones entre la clave del principio y la primera nota, sin nota a su derecha. null si el pentagrama no empieza con clave.
function keySigOf(G, st, clefs, heads, firstHead) {
  const clef0 = clefs[0], sp = st.sp;
  if (!clef0 || clef0.x >= st.x0 + sp * 8) return null;
  const ks = G.filter((g) => ACC[g.c] !== undefined && ACC[g.c] !== 0 && g.x > clef0.x && g.x < firstHead - sp * 0.5 && !heads.some((h) => h.x > g.x && h.x - g.x < sp * 2.2 && Math.abs(h.y - g.y) < sp * 0.3));
  return { ks, val: ks.length ? ks.length * Math.sign(ACC[ks[0].c]) : 0 };
}

function analyse(pages, opts = {}) {
  const smap = staffMap(pages), refOf = (st, k) => (smap.has(st) ? smap.get(st) : k);
  const voices = {}; // id → [{t, dur, midi, name}]
  let key = 0, beats = opts.beats || 4, beatType = opts.beatType || 4, warn = []; const barSum = {}, repeats = [], voltas = [], barReal = {}, barLen = {}; // (barLen: lo que dura de verdad el compás, si no es lo que suma)
  const timeOf = {}; // tiempo acumulado por voz
  const twoV = {}; // pentagramas del coro con dos voces (escaneadas)
  const barQ = {}; // compases que duran otra cosa (todas las voces coinciden: 5/8 entre 6/8…)
  const sysFull = {}; // lo que dura un compás en cada sistema (escaneadas: el compás puede cambiar de un número a otro)
  let first = null; // «página:sistema» del primer sistema con música
  const ACC_RE = /piano|^p\.?$|pno|organ|òrgan|teclat|acomp|guit/i, accSet = new Set();
  pages.forEach((P) => P.systems.forEach((sys) => sys.forEach((st, k) => { if (ACC_RE.test(st.label || '')) accSet.add(refOf(st, k)); })));
  // Si todo es acompañamiento (obra para piano sola), se lee como voces normales.
  const soloPiano = pages.length > 0 && accSet.size > 0 && accSet.size >= Math.max(...pages.map((P) => Math.max(0, ...P.systems.map((x) => x.length))));
  // Escaneados: el piano se lee siempre como acompañamiento (por columnas, sin repartir en voces por las plicas, que
  // en un escaneo se leen mal); en los sistemas sin coro, con el ritmo de cada compás (más abajo). Piano solo digital:
  // como voces normales.
  const omrScore = pages.some((P) => P.glyphs.some((g) => g.font === 'omr')), pianoCols = omrScore;
  if (soloPiano && !omrScore) accSet.clear();
  pages.forEach((P, pi) => P.systems.forEach((sys, si) => {
    // Inicio del sistema: el tiempo en que coinciden más partes (una parte con un error no arrastra a las demás).
    const ends = Object.values(timeOf).map((t) => Math.round(t * 1000) / 1000), count = {};
    ends.forEach((t) => { count[t] = (count[t] || 0) + 1; });
    const best = Object.keys(count).map(Number).sort((a, b) => count[b] - count[a] || b - a)[0];
    const sysStart = ends.length ? best : 0, accPend = [];
    if (opts.meterOf) { const m = opts.meterOf(pi, si); if (m) { beats = m[0]; beatType = m[1]; } }
    sysFull[pi + ':' + si] = beats * 4 / beatType;
    if (first === null) first = pi + ':' + si;
    const isFirst = first === pi + ':' + si;
    // Cambio de tonalidad: si casi todos los pentagramas del sistema (sin el acompañamiento, si hay más) empiezan con otra armadura, manda desde aquí.
    if (!isFirst) {
      const vals = [], vAcc = [];
      sys.forEach((st, k) => { const acc = accSet.has(refOf(st, k)); const G = P.glyphs.filter((g) => g.staff === st).sort((p, q) => p.x - q.x), sp = st.sp, heads = G.filter((g) => HEAD[g.c]); const r = keySigOf(G, st, G.filter((g) => CLEF[g.c] && g.y > st.bot - sp * 3 && g.y < st.top + sp * 3), heads, heads.length ? heads[0].x : st.x1); if (r) (acc ? vAcc : vals).push(r.val); });
      if (!vals.length) vals.push(...vAcc); // (sistema de piano solo: manda el piano)
      const cnt = {}; vals.forEach((v) => { cnt[v] = (cnt[v] || 0) + 1; });
      const top = Object.keys(cnt).map(Number).sort((p, q) => cnt[q] - cnt[p])[0];
      if (top !== undefined && top !== key && cnt[top] >= Math.ceil(vals.length * 0.75)) key = top;
    }
    // Barras de cada pentagrama del sistema (antes que nada: así cada uno puede contar con las de los demás).
    const barsMemo = new Map();
    const staffBars = (st, k) => {
      if (barsMemo.has(st)) return barsMemo.get(st);
      const G = P.glyphs.filter((g) => g.staff === st), sp = st.sp, heads = G.filter((g) => HEAD[g.c]);
      const isStem = (v) => heads.some((h) => { const dx = (v.x - h.x) / sp; return (dx > 1.1 && dx < 1.6 && Math.abs(v.y0 - h.y) < sp * 0.75 && v.y1 - h.y > sp) || (dx > -0.45 && dx < 0.45 && Math.abs(v.y1 - h.y) < sp * 0.75 && h.y - v.y0 > sp); });
      // Barra de compás: cubre el pentagrama entero (puede seguir hacia otros pentagramas) y empieza y acaba en una línea de pentagrama.
      const onLine = (y) => P.staves.some((q) => Math.abs(y - q.top) < sp * 0.4 || Math.abs(y - q.bot) < sp * 0.4);
      // Una barra que cruza dos pentagramas no es una plica aunque haya una nota pegada; y en el piano la barra puede
      // salir partida entre los dos pentagramas (cada trozo sobresale del suyo hacia el hueco): vale si el otro trozo
      // está alineado cubriendo otro pentagrama.
      const covers = (v, q) => v.y1 >= q.top - q.sp * 0.4 && v.y0 <= q.bot + q.sp * 0.4;
      const span2 = (v) => P.staves.filter((q) => covers(v, q)).length >= 2;
      const inside = (y) => P.staves.some((q) => y < q.top - q.sp * 0.4 && y > q.bot + q.sp * 0.4);
      const tight = (v, q) => v.y1 >= q.top - q.sp * 0.15 && v.y0 <= q.bot + q.sp * 0.15;
      const partner = (v) => tight(v, st) && P.V.some((w) => w !== v && Math.abs(w.x - v.x) < sp * 0.5 && (w.y1 < v.y0 ? v.y0 - w.y1 : w.y0 - v.y1) > 0 && (w.y1 < v.y0 ? v.y0 - w.y1 : w.y0 - v.y1) < sp * 4 && !inside(w.y0) && !inside(w.y1) && P.staves.some((q) => Math.abs(q.top - st.top) > sp && tight(w, q)) && !isStem(w));
      // Barra rota (fotocopia): los trozos en la misma columna cubren casi todo el pentagrama, sin nota pegada, y en otro
      // pentagrama del sistema hay una barra entera a la misma altura.
      const across = (v) => { const ps = P.V.filter((w) => Math.abs(w.x - v.x) < sp * 0.3 && w.y1 > st.bot && w.y0 < st.top).map((w) => [Math.max(w.y0, st.bot), Math.min(w.y1, st.top)]).sort((p, q) => p[0] - q[0]); let n = 0, e = st.bot; ps.forEach(([p, q]) => { if (q > e) { n += q - Math.max(p, e); e = q; } }); return n / (st.top - st.bot); };
      const aligned = (v) => sys.some((q) => q !== st && P.V.some((w) => Math.abs(w.x - v.x) < sp * 0.4 && Math.abs(w.y0 - q.bot) < q.sp * 0.4 && Math.abs(w.y1 - q.top) < q.sp * 0.4));
      const broken = (v) => v.y1 > st.bot && v.y0 < st.top && v.y1 < st.top + sp * 0.5 && v.y0 > st.bot - sp * 0.5 && !isStem(v) && !P.V.some((w) => w !== v && Math.abs(w.x - v.x) < sp * 0.3 && w.y1 > st.bot && w.y0 < st.top && isStem(w)) && across(v) > 0.6 && aligned(v);
      // (lo que hay en los primeros 2,5 espacios es la línea del sistema o el corchete del coro, donde va la clave)
      // (la barra que cruza el coro de arriba abajo, pasando por la letra, puede acabar en el hueco: un escaneo la corta)
      // Si en este sistema las barras cruzan los pentagramas (piano), una raya que solo cubre este pentagrama tiene que
      // tener otra a la misma altura en el de al lado (si no, es la plica de una nota que no se ha leído).
      const joined = P.V.filter((v) => v.x > st.x0 + sp && covers(v, st) && span2(v) && onLine(v.y0) && onLine(v.y1)).length >= 2;
      // Trozo de la barra del coro: cubre este pentagrama, sale de una de sus líneas y se corta en el hueco de la letra;
      // vale si en otros dos pentagramas del sistema, como poco, hay barra en la misma columna.
      // Barra larga de fotocopia, borrada en sus puntas: cubre casi entero este pentagrama y otro del sistema (ninguna
      // plica llega a tanto).
      const most = (v, q) => (Math.min(v.y1, q.top) - Math.max(v.y0, q.bot)) / (q.top - q.bot);
      // Barra de un solo pentagrama algo gruesa en las puntas (fotocopia): cubre el suyo entero y sobresale poco.
      const own = (v) => !isStem(v) && covers(v, st) && Math.abs(v.y1 - st.top) < sp * 0.65 && Math.abs(v.y0 - st.bot) < sp * 0.65 && (!joined || aligned(v) || partner(v) || choir(v));
      const multi = (v) => !isStem(v) && most(v, st) > 0.7 && sys.some((q) => q !== st && most(v, q) > 0.7);
      const choir = (v) => covers(v, st) && !isStem(v) && !inside(v.y0) && !inside(v.y1) && (onLine(v.y0) || onLine(v.y1)) &&
        sys.filter((q) => q !== st && P.V.some((w) => Math.abs(w.x - v.x) < sp * 0.4 && covers(w, q) && !isStem(w))).length >= 2;
      // Corchete de corchea: trozo corto pegado a la derecha de una plica, dentro de su altura (en el coro las corcheas van
      // alineadas en todas las voces y parecía una barra).
      // Plica larga de un acorde del piano (de una mano hasta la barra de corcheas, entre los dos pentagramas): toca una
      // cabeza en su columna; una barra de compás que no acaba en una línea no tiene cabezas pegadas a lo largo.
      const sysHeads = P.glyphs.filter((g) => HEAD[g.c] && sys.indexOf(g.staff) >= 0);
      const chordStem = (v) => sysHeads.some((h) => { const dx = (v.x - h.x) / sp; return dx > -0.35 && dx < 1.6 && h.y >= v.y0 - sp * 0.6 && h.y <= v.y1 + sp * 0.6; });
      const stems = P.V.filter(isStem), flag = (v) => v.y1 - v.y0 < sp * 2.8 && stems.some((w) => w !== v && v.x - w.x > 0 && v.x - w.x < sp * 1.3 && v.y1 <= w.y1 + sp * 0.8 && v.y0 >= w.y0 - sp);
      const bars = P.V.filter((v) => v.x > st.x0 + sp * 2.5 && !flag(v) && ((covers(v, st) && (span2(v) ? (onLine(v.y0) && onLine(v.y1)) || (!inside(v.y0) && !inside(v.y1) && !isStem(v) && !chordStem(v)) : !isStem(v) && ((onLine(v.y0) && onLine(v.y1) && (!joined || aligned(v) || partner(v))) || (!inside(v.y0) && !inside(v.y1) && partner(v) && !chordStem(v))))) || broken(v) || choir(v) || multi(v) || own(v))).map((v) => v.x).sort((a, b) => a - b).filter((x, i, A) => !i || x - A[i - 1] > sp * 0.5);
      barsMemo.set(st, bars);
      return bars;
    };
    sys.forEach((st, k) => {
      const G = P.glyphs.filter((g) => g.staff === st).sort((a, b) => a.x - b.x), sp = st.sp;
      const clefs = G.filter((g) => CLEF[g.c] && g.y > st.bot - sp * 3 && g.y < st.top + sp * 3);
      const heads = G.filter((g) => HEAD[g.c]);
      const firstHead = heads.length ? heads[0].x : st.x1;
      // Clave de sol con 8 debajo (tenor): «8» de Sibelius o el de OpusSpecial de Finale.
      clefs.forEach((c) => { if (c.c === 0x26 && G.some((g) => (g.c === 0x38 || (g.c === 0x1DC && /Special/.test(g.font))) && Math.abs(g.x - c.x - c.w / 2) < sp * 2 && g.y < c.y - sp)) c.oct = -1; });
      // Armadura: alteraciones entre la clave y la primera nota, sin nota a su derecha.
      const ksig0 = keySigOf(G, st, clefs, heads, firstHead);
      if (ksig0) {
        if (k === 0 && isFirst) key = ksig0.val;
        ksig0.ks.forEach((g) => { g.keysig = true; });
      }
      // Compás.
      const digits = G.filter((g) => g.c >= 0x30 && g.c <= 0x39 && g.x < firstHead && g.y > st.bot - sp && g.y < st.top + sp && !g.keysig);
      if (digits.length >= 2 && isFirst && k === 0 && !opts.beats) { const up = digits.filter((d) => d.y > (st.top + st.bot) / 2), dn = digits.filter((d) => d.y <= (st.top + st.bot) / 2); if (up.length && dn.length) { beats = +up.map((d) => d.c - 0x30).join(''); beatType = +dn.map((d) => d.c - 0x30).join(''); } }
      // Plica: pegada a una cabeza (arriba: a su derecha; abajo: a su izquierda). Barra de compás: de línea a línea y sin cabeza pegada.
      if (k === 0) {
        // Casillas: número 1., 2. encima del pentagrama superior, bajo un corchete horizontal.
        P.texts.forEach((t, ti) => {
          const num = /^\s*([1-4])\.?\s*$/.exec(t.s);
          if (!num || t.y < st.top + sp * 0.5 || t.y > st.top + sp * 8) return;
          if (!/\./.test(t.s) && !(P.texts[ti + 1] && /^\s*\.\s*$/.test(P.texts[ti + 1].s))) return;
          const br = P.hl.filter((l) => l.y > t.y && l.y < t.y + sp * 3 && l.x0 < t.x && l.x1 > t.x).sort((a, b) => a.y - b.y)[0];
          if (br) voltas.push({ pg: pi, sys: si, n: +num[1], x0: br.x0, x1: br.x1 });
        });
        const mid = (st.top + st.bot) / 2, dts = G.filter((g) => g.c === 0x2E && Math.abs(Math.abs(g.y - mid) - sp * 0.5) < sp * 0.35);
        // Signo de repetición: dos puntos en la misma columna (encima y debajo de la línea central) y una línea gruesa al lado.
        [...new Set(dts.map((d) => Math.round(d.x)))].filter((x) => { const col = dts.filter((d) => Math.abs(d.x - x) < 1); return col.some((d) => d.y > mid) && col.some((d) => d.y < mid); }).forEach((x) => {
          const v = P.V.filter((q) => q.y1 >= st.top - sp * 0.4 && q.y0 <= st.bot + sp * 0.4 && Math.abs(q.x - x) < sp * 2.5);
          if (v.length && v.some((q) => q.w > 1.2)) repeats.push({ pg: pi, sys: si, x, type: v.reduce((a, q) => a + q.x, 0) / v.length < x ? 'start' : 'end' });
        });
      }
      // Barra que solo ve este pentagrama, cuando los demás del sistema (dos o más, todos con barras) no tienen nada ahí:
      // es una plica sin cabeza leída o el corchete del sistema. Lo mismo lo que queda a la izquierda del inicio del sistema.
      const oth0 = sys.filter((q) => q !== st).map((q) => staffBars(q, sys.indexOf(q)));
      const x0s = sys.map((q) => q.x0).sort((p, q) => p - q), sx0 = Math.max(st.x0, x0s[Math.floor(x0s.length / 2)]);
      // (sistema de dos pentagramas en una escaneada: lo que solo ve uno, justo donde iría la plica de una de sus notas, es esa
      // plica; con dos pentagramas no hay mayoría que lo diga)
      const stemOf = (x) => omrScore && oth0.length === 1 && oth0[0].length >= 2 && !oth0[0].some((y) => Math.abs(y - x) < sp * 0.6) && heads.some((h) => (x - h.x > sp * 0.9 && x - h.x < sp * 1.7) || Math.abs(x - h.x) < sp * 0.45);
      const bars0 = staffBars(st, k).filter((x) => x > sx0 + sp * 2.5 && !(oth0.length >= 2 && oth0.every((b) => b.length) && !oth0.some((b) => b.some((y) => Math.abs(y - x) < sp * 0.6))) && !stemOf(x));
      // Barra que casi todos los demás pentagramas del sistema tienen a la misma altura y este no (fotocopia, trazo
      // tapado): también es suya, si en ese sitio no tiene una nota.
      const oth = oth0, need = Math.max(2, Math.ceil(oth.length * 0.6));
      const extra = [...new Set([].concat(...oth))].filter((x) => x > st.x0 + sp * 2.5 && x < st.x1 - sp && oth.filter((b) => b.some((y) => Math.abs(y - x) < sp * 0.5)).length >= need && !bars0.some((y) => Math.abs(y - x) < sp * 0.6) && !heads.some((h) => Math.abs(h.x - x) < sp * 0.6));
      const bars = bars0.concat(extra).sort((a, b) => a - b).filter((x, i, A) => !i || x - A[i - 1] > sp * 0.5);
      const clefAt = (x) => { let c = null; clefs.forEach((q) => { if (q.x <= x) c = q; }); return c || clefs[0] || { c: 0x26 }; };
      const base = (c) => { const t = CLEF[c.c]; const d = t === 'F' ? 18 : t === 'C' ? 24 : t === 'G8' ? 23 : 30; return d + (c.oct ? 7 * c.oct : 0); };
      // Cambio de tonalidad a mitad de sistema: tras una barra, alteraciones sueltas (sin nota a su derecha) antes de la
      // primera nota, en el orden de una armadura (Fa Do Sol… o Si Mi La…). Tras la última barra es la de cortesía: no cuenta.
      const keyChg = [];
      bars.forEach((bx) => {
        const nh = heads.filter((h) => h.x > bx + 1)[0];
        if (!nh) return;
        const ac = G.filter((g) => ACC[g.c] !== undefined && !g.keysig && g.x > bx && g.x < nh.x - sp * 0.5 && !heads.some((h) => h.x > g.x && h.x - g.x < sp * 2.2 && Math.abs(h.y - g.y) < sp * 0.3));
        if (!ac.length) return;
        const letterOf = (g) => ((base(clefAt(g.x)) + Math.round((g.y - st.bot) / (sp / 2))) % 7 + 7) % 7;
        const nn = ac.filter((g) => ACC[g.c] !== 0), nat = ac.filter((g) => ACC[g.c] === 0);
        const sgn = nn.length ? Math.sign(ACC[nn[0].c]) : 0, order = sgn > 0 ? SHARPS : FLATS;
        const okNew = nn.every((g, j) => Math.sign(ACC[g.c]) === sgn && letterOf(g) === order[j]);
        const okNat = nat.every((g) => SHARPS.slice(0, nat.length).includes(letterOf(g)) || FLATS.slice(0, nat.length).includes(letterOf(g)));
        if (!okNew || !okNat) return;
        ac.forEach((g) => { g.keysig = true; });
        keyChg.push({ x: bx, val: nn.length * sgn });
      });
      const keyAt = (x) => { let v = key; keyChg.forEach((c) => { if (c.x < x) v = c.val; }); return v; };
      // Notas: posición, plica y duración.
      // Cada puntillo es de la cabeza más cercana a su izquierda.
      // (en una escaneada, dos puntillos en columna y dos notas en columna: uno para cada una, aunque los dos queden más cerca de la misma)
      const dotNear = (g) => heads.filter((h) => g.x > h.x + h.w * 0.8 && g.x < h.x + h.w + sp * 2.2).sort((p, q) => Math.abs(p.y - g.y) - Math.abs(q.y - g.y) || q.x - p.x), dotMemo = new Map();
      if (G.some((g) => g.c === 0x2E && g.font === 'omr')) {
        const ds = G.filter((g) => g.c === 0x2E), own = ds.map((g) => dotNear(g)[0]);
        ds.forEach((g, i) => ds.forEach((d, j) => {
          if (i === j || !own[i] || own[i] !== own[j] || Math.abs(g.x - d.x) > sp * 0.4 || Math.abs(g.y - own[i].y) < Math.abs(d.y - own[i].y)) return;
          const o = dotNear(g).find((h) => h !== own[i] && Math.abs(h.x - own[i].x) < sp * 0.5 && Math.abs(h.y - g.y) < sp * 0.75 && own.indexOf(h) < 0);
          if (o) { own[i] = o; dotMemo.set(g, o); }
        }));
      }
      const dotOwner = (g) => dotMemo.get(g) || dotNear(g)[0];
      const notes = [].concat.apply([], heads.map((h) => {
        const step = Math.round((h.y - st.bot) / (sp / 2)), d = base(clefAt(h.x)) + step;
        // Plica hacia arriba: sale del lado derecho de la cabeza; hacia abajo, del izquierdo. Siempre desde la propia nota.
        const len = (v) => v.y1 - v.y0 > sp * 2 && v.y1 - v.y0 < sp * 9 && bars.indexOf(v.x) < 0, dx = (v) => (v.x - h.x) / sp;
        const up = P.V.filter((v) => len(v) && dx(v) > 1.1 && dx(v) < 1.6 && Math.abs(v.y0 - h.y) < sp * 0.75 && v.y1 - h.y > sp).sort((p, q) => Math.abs(p.y0 - h.y) - Math.abs(q.y0 - h.y));
        const dn = P.V.filter((v) => len(v) && dx(v) > -0.45 && dx(v) < 0.45 && Math.abs(v.y1 - h.y) < sp * 0.75 && h.y - v.y0 > sp).sort((p, q) => Math.abs(p.y1 - h.y) - Math.abs(q.y1 - h.y));
        const dur = (stem, isUp) => {
          if (HEAD[h.c] !== 1) return HEAD[h.c];
          if (!stem) return 1;
          const tip = isUp ? stem.y1 : stem.y0;
          let n = P.beams.filter((b) => b.thick > sp * 0.2 && b.thick < sp * 0.9 && b.x0 - 0.6 <= stem.x && b.x1 + 0.6 >= stem.x && (isUp ? b.y0 < tip + sp * 0.3 && b.y1 > tip - sp * 2.6 : b.y1 > tip - sp * 0.3 && b.y0 < tip + sp * 2.6)).length;
          if (!n) n = Math.max(0, ...G.filter((g) => FLAG[g.c] && Math.abs(g.x - stem.x) < sp * 0.8 && Math.abs(g.y - tip) < sp * 3).map((g) => FLAG[g.c]));
          return 1 / Math.pow(2, Math.min(n, 4));
        };
        const dots = G.filter((g) => g.c === 0x2E && g.x > h.x + h.w * 0.8 && g.x < h.x + h.w + sp * 2.2 && Math.abs(g.y - h.y) < sp * (g.font === 'omr' ? 0.75 : 0.6) && dotOwner(g) === h).reduce((cols, g) => (cols.some((x) => Math.abs(x - g.x) < sp * 0.4) ? cols : cols.concat([g.x])), []).length; // doble puntillo = dos columnas
        const acc = G.filter((g) => ACC[g.c] !== undefined && !g.keysig && g.x < h.x && h.x - g.x < sp * 3.5 && Math.abs(g.y - h.y) < sp * 0.35).pop();
        const bar = bars.filter((b) => b < h.x).length;
        const mk = (stem, isUp) => { let q = dur(stem, isUp); if (dots) q *= dots === 1 ? 1.5 : 1.75; return { x: h.x, cx: h.x + (h.w || 0) / 2, clap: h.c === CLAP, d, step, q, up: isUp, sx: stem ? stem.x : null, sy0: stem ? stem.y0 : 0, sy1: stem ? stem.y1 : 0, acc: acc ? ACC[acc.c] : null, bar, y: h.y }; };
        if (up.length && dn.length) return [mk(up[0], true), mk(dn[0], false)];
        if (up.length) return [mk(up[0], true)];
        if (dn.length) return [mk(dn[0], false)];
        return [mk(null, step < 4)];
      }));
      const rests = G.filter((g) => REST[g.c] !== undefined).map((g) => ({ x: g.x, rest: true, w: REST[g.c] === 'W', q: REST[g.c] === 'W' ? (opts.pickup && isFirst && !bars.some((b) => b < g.x) ? opts.pickup : beats * 4 / beatType) : REST[g.c] * (G.some((d) => d.c === 0x2E && d.x > g.x && d.x < g.x + sp * 2.5 && Math.abs(d.y - g.y) < sp) ? 1.5 : 1), pos: (g.y - (st.top + st.bot) / 2) / sp }));
      // Acordes: una nota sin plica propia comparte la de la nota de su columna cuya plica la alcanza.
      notes.forEach((n) => {
        if (n.sx !== null) return;
        const m = notes.filter((o) => o.sx !== null && Math.abs(o.x - n.x) < sp * 0.35 && n.y >= o.sy0 - sp * 0.9 && n.y <= o.sy1 + sp * 0.9)[0];
        if (m) { n.sx = m.sx; n.up = m.up; n.sy0 = m.sy0; n.sy1 = m.sy1; n.q = m.q; }
      });
      tuplets(P, st, sp, notes, rests);
      // Alteraciones: duran hasta la barra de compás, por posición en el pentagrama.
      const memo = {};
      notes.sort((a, b) => a.x - b.x).forEach((n) => {
        const kk = n.bar + ':' + n.step;
        if (n.acc !== null) memo[kk] = n.acc;
        const letter = ((n.d % 7) + 7) % 7, oct = Math.floor(n.d / 7);
        const kx = keyAt(n.x), ksig = kx > 0 && SHARPS.slice(0, kx).includes(letter) ? 1 : kx < 0 && FLATS.slice(0, -kx).includes(letter) ? -1 : 0;
        const alt = kk in memo ? memo[kk] : ksig;
        if (n.clap) { n.midi = -1; n.name = 'Palmada'; return; }
        n.midi = 12 * (oct + 1) + SEMI[letter] + alt;
        n.name = NAMES[letter] + (alt > 0 ? '#'.repeat(alt) : alt < 0 ? 'b'.repeat(-alt) : '') + oct;
      });
      const kk = refOf(st, k); // la voz se identifica por su pentagrama de referencia
      // Escaneadas: también las voces se leen compás a compás con el ritmo de todo el sistema (aguanta mejor una figura
      // mal leída); conservan su nombre de voz.
      const asCols = accSet.has(kk) || (omrScore && !opts.voicesSeq);
      if (asCols) {
        const seen = {}, aid = kk + (accSet.has(kk) ? 'p' : 'a');
        // Primer compás del acompañamiento: su duración sirve para detectar la anacrusa.
        if (isFirst) {
          const cols = [];
          notes.filter((n) => !bars.some((b) => b < n.x)).sort((a, b) => a.x - b.x).forEach((n) => { const c = cols.find((q) => Math.abs(q.x - n.x) < sp * 1.2); if (c) c.q = Math.min(c.q, n.q); else cols.push({ x: n.x, q: n.q }); });
          rests.filter((r) => !bars.some((b) => b < r.x) && !r.w).forEach((r) => cols.push({ x: r.x, q: r.q }));
          if (cols.length) { barSum[aid + '|' + first + ':0'] = cols.reduce((a, c) => a + c.q, 0); barReal[aid + '|' + first + ':0'] = accSet.has(kk) ? 'acomp' : true; }
        }
        accPend.push({ k: kk, id: aid, st, sp, bars, rests: rests.filter((r) => !r.w), notes: notes.filter((n) => { const key = Math.round(n.x) + ':' + n.d; if (seen[key]) return false; seen[key] = 1; return true; }) });
        return;
      }
      // Voces. Con plicas hacia los dos lados a la vez hay dos voces: arriba la primera, abajo la segunda.
      const near = (x1, x2) => Math.abs(x1 - x2) < sp * 1.7;
      // También hay dos voces si una nota larga sin plica (redonda) suena a la vez que un silencio o que otra nota con
      // plica que no es de su acorde: en una sola voz irían una detrás de otra.
      const barOf = (x) => bars.filter((b) => b < x).length, full = beats * 4 / beatType;
      // Unísono de dos voces escrito con dos cabezas: la misma nota, la de plica arriba a la izquierda y la de plica abajo
      // pegada a su derecha.
      const uni = (m, n) => m.d === n.d && m.up !== n.up && (m.up ? n.x - m.x : m.x - n.x) > sp * 0.9 && Math.abs(m.x - n.x) < sp * 1.95;
      const twoIn = (ns, rs) => {
        // (la misma nota con plicas opuestas, una cabeza pegada a la otra: unísono de dos voces aunque se separen algo más;
        // en una sola voz la misma nota no cambia de plica)
        const opp = ns.filter((n) => n.sx !== null && ns.some((m) => m.sx !== null && m.up !== n.up && (near(m.x, n.x) || uni(m, n)))).length;
        const loose = ns.filter((n) => n.sx === null && n.q >= 2);
        const clash = loose.filter((n) => rs.some((r) => Math.abs(r.x - n.x) < sp * 1.1) || ns.some((m) => m.sx !== null && Math.abs(m.x - n.x) < sp * 0.5)).length;
        return opp > ns.length * 0.15 || clash >= 2 || (clash > 0 && clash >= loose.length * 0.5);
      };
      // En el piano solo se mira compás a compás: una mano puede llevar dos voces en un compás y una sola en el siguiente.
      const two = twoIn(notes, rests), barTwo = {};
      if (two && soloPiano) notes.concat(rests).forEach((o) => { const b = barOf(o.x); if (!(b in barTwo)) barTwo[b] = twoIn(notes.filter((n) => barOf(n.x) === b), rests.filter((r) => barOf(r.x) === b)); });
      const twoAt = (x) => two && (!soloPiano || !!barTwo[barOf(x)]);
      const ids = two ? [kk + 'a', kk + 'b'] : [kk + 'a'];
      ids.forEach((id) => { voices[id] = voices[id] || []; timeOf[id] = sysStart; });
      // Grupos: notas de la misma plica (acorde) o, sin plica, en la misma columna.
      const groups = [];
      notes.forEach((n) => { const g = groups.find((q) => (n.sx !== null ? q.sx === n.sx && q.up === n.up : q.sx === null && near(q.x, n.x))); if (g) g.ns.push(n); else groups.push({ sx: n.sx, up: n.up, x: n.x, ns: [n] }); });
      const lanes = ids.map(() => []);
      const add = (i, x, q, ns, w) => lanes[i].push({ x, q, ns, w }), amb = [];
      groups.forEach((g) => {
        const s2 = g.ns.slice().sort((p, q) => q.d - p.d), q = Math.min(...g.ns.map((n) => n.q));
        if (!twoAt(g.x)) { add(0, g.x, q, s2); return; }
        const other = groups.some((o) => o !== g && o.sx !== null && g.sx !== null && o.up !== g.up && (near(o.x, g.x) || o.ns.some((m) => g.ns.some((n) => uni(m, n)))));
        if (g.sx !== null && other) { add(g.up ? 0 : 1, g.x, q, [g.up ? s2[0] : s2[s2.length - 1]]); return; }
        // Redonda (o acorde de redondas) junto a un silencio o a una nota con plica: va entera a la otra voz.
        if (g.sx === null) {
          const r = rests.find((r) => Math.abs(r.x - g.x) < sp * 1.1), m = groups.find((o) => o.sx !== null && Math.abs(o.x - g.x) < sp * 0.5);
          if (m) { add(m.up ? 1 : 0, g.x, q, s2); return; }
          if (r && s2.length >= 2) { add(r.pos > 0 ? 1 : 0, g.x, q, s2); return; }
        }
        if (s2.length >= 2) { add(0, g.x, q, soloPiano ? s2.slice(0, -1) : [s2[0]]); add(1, g.x, q, [s2[s2.length - 1]]); return; } // (en el piano suenan también las de en medio)
        if (g.sx === null) { const r = rests.find((r) => near(r.x, g.x)); if (r) add(r.pos > 0 ? 1 : 0, g.x, q, s2); else amb.push({ x: g.x, q, ns: s2, pref: -1 }); return; }
        // Una sola nota con plica y nadie al lado: en un unísono escrito con una sola plica cantan las dos voces.
        const restOther = rests.find((r) => near(r.x, g.x) && (g.up ? r.pos < 0.5 : r.pos > -0.5));
        if (restOther) add(g.up ? 0 : 1, g.x, q, s2); else amb.push({ x: g.x, q, ns: s2, pref: g.up ? 0 : 1 });
      });
      rests.forEach((r) => { if (!twoAt(r.x)) add(0, r.x, r.q, null, r.w); else { if (r.pos > -0.5) add(0, r.x, r.q, null, r.w); if (r.pos < 0.5) add(1, r.x, r.q, null, r.w); } });
      // Notas dudosas: van a la voz a la que aún le cabe en el compás; si cabe en las dos, unísono.
      const used = lanes.map((l) => { const m = {}; l.forEach((e) => { const b = barOf(e.x); m[b] = (m[b] || 0) + e.q; }); return m; });
      // 1.º la voz de su plica, si le cabe; si no, la otra. 2.º, con todo repartido, unísono donde quede hueco.
      const place = (i, e) => { add(i, e.x, e.q, e.ns); const b = barOf(e.x); used[i][b] = (used[i][b] || 0) + e.q; e.to = e.to || []; e.to.push(i); };
      const fits = (i, e) => (used[i][barOf(e.x)] || 0) + e.q <= full + 0.01;
      amb.sort((p, q) => p.x - q.x).forEach((e) => {
        const first = e.pref >= 0 ? e.pref : 0, second = 1 - first;
        if (fits(first, e)) place(first, e); else if (fits(second, e)) place(second, e); else place(first, e);
      });
      // (y solo si las dos voces llegan a esa nota en el mismo tiempo del compás: si no, es de la otra voz sola)
      const tAt = (i, x) => { const b = barOf(x); return lanes[i].reduce((a, q) => a + (barOf(q.x) === b && q.x < x - 0.5 ? q.q : 0), 0); };
      amb.forEach((e) => { const j = 1 - e.to[0]; if (fits(j, e) && !lanes[j].some((q) => near(q.x, e.x)) && Math.abs(tAt(j, e.x) - tAt(e.to[0], e.x)) < 0.01) place(j, e); });
      // Tresillos en una escaneada (no se lee el «3»): si al compás le sobra y la sobra es justo la de convertir en
      // tresillos una tirada de figuras iguales (de corchea o menos) de 3, 6… notas, se convierten.
      // (no tras un cambio de compás escrito a mitad de sistema: seis corcheas de un 3/4 no son tresillos de un 2/4)
      const tsB = Math.min(...(st.ts || []).map((x) => barOf(x)));
      if (G.some((g) => g.font === 'omr')) lanes.forEach((lane) => {
        const byBar = {};
        lane.forEach((e) => { const b = barOf(e.x); (byBar[b] = byBar[b] || []).push(e); });
        Object.keys(byBar).forEach((b) => {
          const es = byBar[b].sort((p, q) => p.x - q.x), sum = es.reduce((a, e) => a + e.q, 0);
          if (sum <= full + 0.01 || +b >= tsB) return;
          const runs = [];
          es.forEach((e, j) => { const r = runs[runs.length - 1]; if (r && Math.abs(es[j - 1].q - e.q) < 1e-6 && e.q <= 0.5) r.push(e); else runs.push([e]); });
          const ok = runs.filter((r) => r[0].q <= 0.5 && r.length >= 3 && r.length % 3 === 0 && Math.abs(r.length / 3 * r[0].q - (sum - full)) < 0.01);
          if (ok.length === 1) { ok[0].forEach((e) => { e.q = e.q * 2 / 3; }); return; }
          // Corcheas leídas como negras (no se vio la barra que las une, o la plica): si sobra justo media parte por cada
          // una de una tirada de negras seguidas, más juntas que las otras negras del compás, son corcheas.
          const n = Math.round((sum - full) / 0.5);
          if (Math.abs(n * 0.5 - (sum - full)) > 0.01 || n < 2 || n > 8) return;
          const isQ = (e) => e.ns && Math.abs(e.q - 1) < 1e-6 && e.ns.every((m) => m.d !== undefined && m.sx !== null);
          let best = null;
          for (let j = 0; j + n <= es.length; j++) {
            const win = es.slice(j, j + n);
            if (!win.every(isQ)) continue;
            const gap = (win[n - 1].x - win[0].x) / (n - 1);
            if (!best || gap < best.gap) best = { j, gap, win };
          }
          if (!best) return;
          const others = es.filter((e, j) => isQ(e) && (j < best.j || j >= best.j + n));
          const og = others.length >= 2 ? (() => { const gs = []; for (let j = 1; j < es.length; j++) if (isQ(es[j - 1]) && isQ(es[j]) && !best.win.includes(es[j])) gs.push(es[j].x - es[j - 1].x); return gs.length ? gs.sort((p, q) => p - q)[gs.length >> 1] : null; })() : null;
          if (og !== null && best.gap > og * 0.75) return;
          best.win.forEach((e) => { e.q = 0.5; });
        });
      });
      // Compás en el que una de las dos voces no tiene nada escrito: calla lo que dura el compás en la otra
      // (sin esto, sus notas siguientes se adelantaban a ese compás).
      const sumIn = (l, b) => l.reduce((a, e) => a + (barOf(e.x) === b ? e.q : 0), 0);
      lanes.forEach((lane, i) => {
        const id = ids[i];
        let lb = Math.min(...[].concat(...lanes).map((e) => barOf(e.x))) - 1; // (antes de la primera barra puede no haber nada: la clave)
        lane.sort((p, q) => p.x - q.x).forEach((e, j) => {
          if (j && near(lane[j - 1].x, e.x) && sp && Math.abs(lane[j - 1].x - e.x) < sp * 0.3) return;
          const eb = barOf(e.x);
          if (two) for (let b = lb + 1; b < eb; b++) { const o = Math.max(0, ...lanes.map((l) => sumIn(l, b))); timeOf[id] += o > 0 ? o : full; }
          lb = Math.max(lb, eb);
          const bk = id + '|' + pi + ':' + si + ':' + bars.filter((b) => b < e.x).length; barSum[bk] = (barSum[bk] || 0) + e.q; if (e.ns || !e.w) barReal[bk] = true;
          const t = timeOf[id];
          if (e.ns) e.ns.forEach((n) => voices[id].push({ t, dur: e.q, midi: n.midi, name: n.name, d: n.d, acc: n.acc !== null, pg: pi, x: n.x, cx: n.cx, y: n.y, sp, sys: si, end: st.x1 }));
          else voices[id].push({ t, dur: e.q, rest: true, w: e.w, pg: pi, sys: si, x: e.x, y: i ? st.bot - sp * 1.5 : st.top + sp * 1.5 });
          timeOf[id] = t + e.q;
        });
      });
    });
    // Acompañamiento: se recorren las columnas de notas de izquierda a derecha. Cada columna empieza cuando acaba
    // lo más corto que sigue sonando en cualquier pentagrama; donde hay voces del coro, su tiempo manda.
    if (accPend.length) {
      const ref = [].concat(...Object.keys(voices).filter((id) => !/p$/.test(id)).map((id) => voices[id])).filter((n) => n.pg === pi && n.sys === si && !n.w);
      const sp0 = accPend[0].sp, evs = ref.map((n) => ({ x: n.x, t: n.t, q: n.dur }));
      accPend.forEach((a) => { a.notes.forEach((n) => { if (n.midi !== undefined) evs.push({ x: n.x, q: n.q, note: n, a }); }); a.rests.forEach((r) => evs.push({ x: r.x, q: r.q })); });
      evs.sort((p, q) => p.x - q.x);
      const cols = [];
      evs.forEach((e) => { const c = cols[cols.length - 1]; if (c && e.x - c.x0 < sp0 * 0.8) c.evs.push(e); else cols.push({ x0: e.x, evs: [e] }); });
      // Sin voces que marquen el tiempo (piano solo): cada compás empieza en su barra y dura un compás (o dos, si no se
      // vio la barra); dentro, tresillos si sobra justo lo de convertir una tirada de figuras iguales.
      const solo = pianoCols, BX = solo ? accPend.map((a) => a.bars).sort((p, q) => q.length - p.length)[0] : [];
      const barIx = (x) => BX.filter((b) => b < x - sp0 * 0.3).length;
      if (solo) {
        // Ritmo de cada compás (todos sus pentagramas a la vez). En cada pentagrama se busca una cadena de notas de
        // izquierda a derecha que llene justo el compás (una detrás de otra): esas fijan su tiempo. Las demás (otra voz,
        // la otra mano) van al tiempo de la nota fijada que tengan encima o debajo, o entre las dos fijadas de los lados
        // según su sitio en el compás.
        const F0 = beats * 4 / beatType, byBar = {};
        // Dos voces en un pentagrama del coro (soprano y contralto juntas): plicas opuestas a la vez, o muchos acordes de
        // una sola plica. Plica arriba, la de arriba; abajo, la de abajo; en un acorde de una plica, la nota más alta
        // arriba y el resto abajo; sin plica (redonda), las dos. Una vez visto, el pentagrama sigue con dos voces.
        accPend.forEach((a) => {
          if (/p$/.test(a.id)) return;
          const ns = a.notes.filter((n) => n.midi !== undefined), sp = a.sp;
          const opp = ns.filter((n) => n.sx !== null && ns.some((m) => m.sx !== null && m.up !== n.up && Math.abs(m.x - n.x) < sp * 1.2)).length;
          const cols = {}; ns.forEach((n) => { if (n.sx !== null) { const c = n.sx + ':' + n.up; cols[c] = (cols[c] || 0) + 1; } });
          const ch = Object.values(cols), share = ch.length ? ch.filter((c) => c >= 2).length / ch.length : 0;
          if (opp >= 2 || share >= 0.3) twoV[a.k] = true;
        });
        const voiceIds = (a, e, n) => {
          if (/p$/.test(a.id) || !twoV[a.k]) return [a.id];
          const lo = a.k + 'b';
          if (e.sx === null || e.up === undefined) return [a.id, lo];
          if (e.ns.length >= 2) return n.midi === Math.max(...e.ns.map((m) => m.midi)) ? [a.id] : [lo];
          return e.up ? [a.id] : [lo];
        };
        accPend.forEach((a, ai) => {
          const evs = [];
          a.notes.filter((n) => n.midi !== undefined).forEach((n) => {
            const e = evs.find((q) => !q.rest && (n.sx !== null ? q.sx === n.sx && q.up === n.up : q.sx === null && Math.abs(q.x - n.x) < a.sp * 0.5));
            if (e) { e.ns.push(n); e.q = Math.min(e.q, n.q); } else evs.push({ x: n.x, q: n.q, sx: n.sx, up: n.up, ns: [n], a, ai });
          });
          a.rests.forEach((r) => evs.push({ x: r.x, q: r.q, rest: true, a, ai }));
          evs.forEach((e) => { const b = barIx(e.x); byBar[b] = byBar[b] || {}; (byBar[b][ai] = byBar[b][ai] || []).push(e); });
        });
        const chainOf = (E, F, sp, x0) => { // x0: donde empieza el compás (la primera nota de todos sus pentagramas)
          const m = E.length, st = E.map(() => new Map());
          if (!m || E[0].x > (x0 === undefined ? E[0].x : x0) + sp * 1.5) return null;
          E.forEach((e, i) => { if (e.x < E[0].x + sp * 0.8) st[i].set(0, { n: 1, prev: null }); });
          let best = null;
          for (let i = 0; i < m; i++) st[i].forEach((v, t) => {
            const t2 = Math.round((t + E[i].q) * 1e4) / 1e4;
            if (Math.abs(t2 - F) < 0.01) { if (!best || v.n > best.n) best = { n: v.n, i, t }; return; }
            if (t2 > F) return;
            for (let j = i + 1; j < m && j <= i + 12; j++) {
              if (E[j].x < E[i].x + sp * 1.1) continue; // (a la vez que ella, aunque la cabeza vaya algo desplazada por la otra voz: no la sigue)
              const o = st[j].get(t2);
              if (!o || o.n < v.n + 1) st[j].set(t2, { n: v.n + 1, prev: [i, t] });
            }
          });
          if (!best) return null;
          const out = []; let cur = [best.i, best.t];
          while (cur) { out.push({ e: E[cur[0]], t: cur[1] }); cur = st[cur[0]].get(cur[1]).prev; }
          return out.reverse();
        };
        // Tresillos (en un escaneo no se lee el «3»): tiradas de figuras iguales (de corchea o menos) seguidas, por
        // columnas, en grupos de tres. Se convierten si así la cadena del compás encaja más notas.
        const runsOf = (E) => {
          const C = [];
          E.forEach((e) => { const c = C.find((q) => Math.abs(q.x - e.x) < e.a.sp * 0.5); if (c) { c.q = Math.min(c.q, e.q); c.es.push(e); } else C.push({ x: e.x, q: e.q, es: [e] }); });
          const runs = [];
          C.forEach((c, j) => { const r = runs[runs.length - 1]; if (r && Math.abs(C[j - 1].q - c.q) < 1e-6 && c.q <= 0.5 && !c.es.some((e) => e.rest)) r.push(c); else runs.push([c]); });
          return runs.filter((r) => r[0].q <= 0.5 && r.length >= 3 && r.length % 3 === 0);
        };
        const triplets = (E, F) => {
          const runs = runsOf(E), score = () => { const c = chainOf(E, F, E[0].a.sp); return c ? c.length : 0; };
          const set = (r, k) => r.forEach((c) => c.es.forEach((e) => { e.q = e.q0 * k; (e.ns || []).forEach((n) => { n.q = e.q; }); }));
          E.forEach((e) => { e.q0 = e.q; });
          let best = score(), pick = null;
          [runs].concat(runs.length > 1 ? runs.map((r) => [r]) : []).forEach((rs) => { if (!rs.length) return; rs.forEach((r) => set(r, 2 / 3)); const v = score(); if (v > best) { best = v; pick = rs; } rs.forEach((r) => set(r, 1)); });
          if (pick) { pick.forEach((r) => set(r, 2 / 3)); return; }
          if (best) return;
          // Nada cuadra: una tirada de figuras iguales puede ser dos cosas seguidas mal leídas (seisillos y luego fusas con
          // una barra que no se vio): se prueba a partirla en dos, cada trozo tal cual, a 2/3 o a la mitad.
          const R = (() => { const C = []; E.forEach((e) => { const c = C.find((q) => Math.abs(q.x - e.x) < e.a.sp * 0.5); if (c) c.es.push(e); else C.push({ x: e.x, q: e.q, es: [e] }); }); const rs = []; C.forEach((c, j) => { const r = rs[rs.length - 1]; if (r && Math.abs(C[j - 1].q - c.q) < 1e-6 && c.q <= 0.5 && !c.es.some((e) => e.rest)) r.push(c); else rs.push([c]); }); return rs.filter((r) => r.length >= 4 && r[0].q <= 0.5); })();
          const ok = (part, f) => (f === 1 ? true : part.length >= 2 && part.length % (f < 0.6 ? 2 : 3) === 0);
          let bs = 0, bp = null;
          R.forEach((r) => { for (let k = 0; k <= r.length; k++) [1, 2 / 3, 1 / 2].forEach((fa) => [1, 2 / 3, 1 / 2].forEach((fb) => {
            const P1 = r.slice(0, k), P2 = r.slice(k);
            if ((fa === 1 && fb === 1) || !ok(P1, fa) || !ok(P2, fb) || (fa !== 1 && !P1.length) || (fb !== 1 && !P2.length)) return;
            set(P1, fa); set(P2, fb); const v = score(); if (v > bs) { bs = v; bp = [P1, fa, P2, fb]; } set(r, 1);
          })); });
          if (bp) { set(bp[0], bp[1]); set(bp[2], bp[3]); }
        };
        // Para deducir el compás de un número de piano solo (opts.pianoFit): con cada duración posible, en cuántos compases
        // hay una cadena de notas de algún pentagrama que llena justo esa duración y llega hasta su última nota, y es la que
        // más notas encadena.
        if (opts.pianoFit) {
          const fit = {}, cand = [1.5, 2, 3, 4, 6];
          let n = 0;
          Object.keys(byBar).forEach((b) => {
            if (opts.pickup && isFirst && +b === Object.keys(byBar).map(Number).sort((p, q) => p - q)[0]) return;
            const per = byBar[b], x0 = Math.min(...[].concat(...Object.values(per)).map((e) => e.x));
            n++;
            // (la que encadena más notas de su pentagrama: una más corta encaja también saltándose notas)
            const cov = {};
            cand.forEach((F) => {
              cov[F] = Math.max(0, ...Object.keys(per).map((ai) => {
                const E = per[ai].slice().sort((p, q) => p.x - q.x), sp = accPend[ai].sp, c = chainOf(E, F, sp, x0);
                if (!c || E.some((e) => e.x > c[c.length - 1].e.x + sp * 1.1)) return 0;
                const cols = E.filter((e, j) => !j || e.x - E[j - 1].x > sp * 0.5).length;
                return c.length / Math.max(1, cols);
              }));
            });
            const best = Math.max(...cand.map((F) => cov[F]));
            if (best > 0) cand.forEach((F) => { if (cov[F] > best - 0.01) fit[F] = (fit[F] || 0) + 1; });
          });
          opts.pianoFit[pi + ':' + si] = { n, fit };
        }
        let bar0 = sysStart;
        const bis = Object.keys(byBar).map(Number).sort((a, b) => a - b), firstBi = bis[0];
        // Un compás solo puede valer por dos (falta una barra) si es mucho más ancho que los otros del sistema.
        const bw = (bi) => (bi > 0 && BX[bi] !== undefined ? BX[bi] - BX[bi - 1] : null), wsx = bis.map(bw).filter((w) => w).sort((a, b) => a - b), medW = wsx[wsx.length >> 1];
        const wide = (bi, f = 1.6) => { const w = bw(bi); return !w || !medW || wsx.length < 2 || w > medW * f; };
        // Compases sin nada leído entre barras (silencios de compás que no se vieron): cuentan un compás igual.
        const xr = Math.max(...accPend.map((a) => a.st.x1)), lastBi = Math.max(bis[bis.length - 1], BX.filter((b) => b < xr - sp0 * 2).length);
        // (también los del principio del sistema: el piano que calla dos compases y entra en el tercero no se adelanta)
        for (let b = opts.pickup && isFirst ? firstBi + 1 : 0; b <= lastBi; b++) if (!byBar[b]) bis.push(b);
        bis.sort((a, b) => a - b);
        bis.forEach((bi) => {
          if (!byBar[bi]) {
            accPend.forEach((a) => { const bk = a.id + '|' + pi + ':' + si + ':' + bi; barSum[bk] = F0; barLen[bk] = F0; barReal[bk] = 'acomp'; });
            bar0 += F0;
            return;
          }
          // Silencio suelto al principio, muy a la izquierda de lo primero del otro pentagrama (un bemol de la armadura,
          // una letra): no cuenta (retrasaba un tiempo todo el compás).
          const per = byBar[bi];
          Object.keys(per).forEach((ai) => { const E = per[ai].sort((p, q) => p.x - q.x), sp = accPend[ai].sp, oth = [].concat(...Object.keys(per).filter((k) => k !== ai).map((k) => per[k])); if (oth.length && E.length > 1 && E[0].rest && !E[1].rest && E[1].x - E[0].x > sp * 2 && oth.every((o) => o.x - E[0].x > sp * 2.5)) E.shift(); if (!E.length) delete per[ai]; });
          const all = [].concat(...Object.values(per)).sort((p, q) => p.x - q.x);
          let F = opts.pickup && isFirst && bi === firstBi ? opts.pickup : F0;
          const oq = opts.barQ && opts.barQ(pi, si, bi); if (oq) { F = oq; barQ[pi + ':' + si + ':' + bi] = oq; }
          Object.values(per).forEach((E) => { E.sort((p, q) => p.x - q.x); triplets(E, F); });
          // Cadenas: primero la del pentagrama con más notas fijadas; las de los demás, si no contradicen lo fijado.
          const tryF = (FF) => {
            const ch = Object.keys(per).map((ai) => ({ ai: +ai, c: chainOf(per[ai], FF, accPend[ai].sp, all[0].x) })).filter((x) => x.c).sort((p, q) => q.c.length - p.c.length);
            const A = [], solved = {};
            ch.forEach(({ ai, c }) => {
              const sp = accPend[ai].sp;
              const bad = c.some(({ e, t }) => A.some((p) => (Math.abs(p.x - e.x) < sp * 0.45 && Math.abs(p.t - t) > 0.01) || (p.x < e.x - sp * 0.8 && p.t > t + 0.01) || (p.x > e.x + sp * 0.8 && p.t < t - 0.01)));
              if (bad) return;
              c.forEach(({ e, t }) => { e.t = t; A.push({ x: e.x, t }); });
              solved[ai] = true;
            });
            return { A: A.sort((p, q) => p.x - q.x), solved };
          };
          all.forEach((e) => { delete e.t; });
          let { A, solved } = tryF(F);
          // (las notas llenan justo dos compases: basta con que sea algo más ancho)
          if (!A.length && !(opts.pickup && isFirst && bi === firstBi) && wide(bi, 1.3)) { all.forEach((e) => { delete e.t; }); const r2 = tryF(F * 2); if (r2.A.length) { A = r2.A; solved = r2.solved; F = F * 2; } else all.forEach((e) => { delete e.t; }); }
          const xEnd = BX.filter((b) => b > all[all.length - 1].x)[0] || all[all.length - 1].x + sp0 * 2;
          if (A.length) {
            const grid = (a, b) => { const g = [a, b]; for (let k = Math.ceil(a * 4 - 1e-6); k / 4 <= b + 1e-6; k++) g.push(k / 4); for (let k = Math.ceil(a * 3 - 1e-6); k / 3 <= b + 1e-6; k++) g.push(k / 3); return g; };
            all.forEach((e) => {
              if (e.t !== undefined) return;
              const sp = e.a.sp, near = A.filter((p) => Math.abs(p.x - e.x) < sp * 0.5).sort((p, q) => Math.abs(p.x - e.x) - Math.abs(q.x - e.x))[0];
              if (near) { e.t = near.t; return; }
              const L = A.filter((p) => p.x < e.x).pop() || { x: all[0].x, t: 0 }, R = A.filter((p) => p.x > e.x)[0] || { x: xEnd, t: F };
              const dL = e.x - L.x, dR = R.x - e.x;
              // Pegada a una de las dos y lejos de la otra: suena con ella (dos voces se desplazan para no chocar).
              if (dR < sp * 1.8 && dL > dR * 2.5 && R.t < F) { e.t = R.t; return; }
              if (dL < sp * 1.8 && dR > dL * 2.5) { e.t = L.t; return; }
              const t = L.t + dL / Math.max(1, R.x - L.x) * (R.t - L.t);
              e.t = grid(L.t, R.t).sort((p, q) => Math.abs(p - t) - Math.abs(q - t))[0];
            });
            // Nada empieza al final del compás o después (sonaría ya en el siguiente y la línea se quedaba atrás).
            all.forEach((e) => { if (e.t > F - 1e-6) e.t = Math.max(0, F - 0.25); });
          } else {
            // Nada cuadra: de izquierda a derecha, cada columna cuando acaba lo más corto que suena.
            let cur = 0, ends = [], x0 = null;
            all.forEach((e) => {
              if (x0 !== null && e.x - x0 < sp0 * 0.8) { e.t = cur; ends.push(cur + e.q); return; }
              const later = ends.filter((t) => t > cur + 1e-6);
              cur = x0 === null ? 0 : later.length ? Math.min(...later) : cur;
              x0 = e.x; e.t = cur; ends.push(cur + e.q); ends = ends.filter((t) => t > cur + 1e-6);
            });
            const nat = Math.max(...all.map((e) => e.t + e.q));
            if (nat > F * 1.5 && wide(bi)) F = Math.round(nat / F) * F;
            // Se sale del compás (faltan o sobran notas leídas): cada una según su sitio entre la primera y la barra del final,
            // a semicorcheas. El compás dura lo que dura y la línea avanza pareja.
            else if (nat > F + 0.01) { const x0 = all[0].x, w = Math.max(sp0, xEnd - x0); all.forEach((e) => { e.t = Math.min(F - 0.25, Math.max(0, Math.round((e.x - x0) / w * F * 4) / 4)); }); }
          }
          // Tirada de tres iguales que ha quedado a tercios de su figura (por la otra mano): tresillo.
          Object.values(per).forEach((E) => runsOf(E).forEach((r) => { for (let k = 0; k + 2 < r.length; k += 3) { const g = r.slice(k, k + 3), q = g[0].q, ts = g.map((c) => c.es[0].t); if (ts.every((t) => t !== undefined) && Math.abs(ts[1] - ts[0] - q * 2 / 3) < 0.01 && Math.abs(ts[2] - ts[1] - q * 2 / 3) < 0.01) g.forEach((c) => c.es.forEach((e) => { e.q = q * 2 / 3; (e.ns || []).forEach((n) => { n.q = e.q; }); })); } }));
          accPend.forEach((a, ai) => {
            const E = per[ai] || [], bk = a.id + '|' + pi + ':' + si + ':' + bi;
            // Compás que vale por dos o tres (no se vio la barra): se cuenta como los compases que son.
            const mult = !oq && F0 && F > F0 * 1.5 && Math.abs(F / F0 - Math.round(F / F0)) < 0.01 ? Math.round(F / F0) : 1;
            if (mult > 1) {
              for (let j = 0; j < mult; j++) {
                const kj = bk + (j ? '.' + j : ''), ev = E.filter((e) => e.t >= j * F0 - 1e-6 && e.t < (j + 1) * F0 - 1e-6);
                barSum[kj] = !E.length || solved[ai] || !ev.length ? F0 : Math.max(...ev.map((e) => e.t + e.q)) - j * F0; barLen[kj] = F0; barReal[kj] = 'acomp';
              }
            } else { barSum[bk] = !E.length || solved[ai] ? F : Math.max(...E.map((e) => e.t + e.q)); barLen[bk] = F; barReal[bk] = 'acomp'; }
            E.forEach((e) => { if (e.ns) e.ns.forEach((n) => { voiceIds(a, e, n).forEach((id) => { voices[id] = voices[id] || []; voices[id].push({ t: bar0 + e.t, dur: e.q, midi: n.midi, name: n.name, pg: pi, x: n.x, cx: n.cx, y: n.y, sp: a.sp, sys: si, end: a.st.x1 }); }); }); });
          });
          bar0 += F;
        });
        Object.keys(timeOf).forEach((id) => { timeOf[id] = bar0; }); accPend.forEach((a) => { timeOf[a.id] = bar0; });
      } else {
      let cur = sysStart, ends = [];
      cols.forEach((c, ci) => {
        const known = c.evs.filter((e) => e.t !== undefined).map((e) => e.t), later = ends.filter((t) => t > cur + 1e-6);
        const t = known.length ? Math.min(...known) : ci === 0 ? sysStart : later.length ? Math.min(...later) : cur;
        c.evs.forEach((e) => { ends.push(t + e.q); if (e.note) { const id = e.a.id; voices[id] = voices[id] || []; voices[id].push({ t, dur: e.q, midi: e.note.midi, name: e.note.name, pg: pi, x: e.note.x, cx: e.note.cx, y: e.note.y, sp: e.a.sp, sys: si, end: e.a.st.x1 }); } });
        ends = ends.filter((x) => x > t + 1e-6); cur = t;
      });
      // El piano que venía de sistemas sin voz (con su propio reloj) acaba con el sistema, como las voces.
      const vEnd = Math.max(sysStart, ...Object.keys(timeOf).filter((id) => !/p$/.test(id)).map((id) => timeOf[id]));
      accPend.forEach((a) => { if (timeOf[a.id] !== undefined) timeOf[a.id] = vEnd; });
      }
    }
  }));
  Object.keys(voices).filter((id) => /p$/.test(id)).forEach((id) => voices[id].sort((a, b) => a.t - b.t || a.midi - b.midi));
  // Ligaduras de prolongación: arco entre dos notas seguidas de la misma altura en la misma voz (también de un sistema al siguiente).
  let ties = 0;
  Object.keys(voices).forEach((id) => {
    const v = voices[id], out = [];
    v.forEach((n) => {
      let prev = null;
      for (let j = out.length - 1; j >= 0 && j >= out.length - 12; j--) if (!out[j].rest && (out[j].midi === n.midi || (n.d !== undefined && out[j].d === n.d && !n.acc && Math.abs(out[j].midi - n.midi) <= 2))) { prev = out[j]; break; }
      // (de un sistema al siguiente, en una escaneada, puede haber hueco: el sistema empieza cuando acaba la voz más larga)
      const cross = prev && (prev.pg !== n.pg || prev.sys !== n.sys) && omrScore && n.t > prev.t + prev.dur - 0.01 && out[out.length - 1] === prev && !out.some((o) => o.pg === n.pg && o.sys === n.sys);
      if (prev && !prev.rest && !n.rest && (Math.abs(prev.t + prev.dur - n.t) < 0.01 || cross)) {
        const arcs = pages[prev.pg].arcs, sp = prev.sp;
        const same = prev.pg === n.pg && prev.sys === n.sys && arcs.some((a) => a.x0 > prev.x - sp * 0.5 && a.x0 < prev.x + sp * 3 && a.x1 > n.x - sp * 2.5 && a.x1 < n.x + sp * 1.5 && Math.abs(a.y - prev.y) < sp * 2.2);
        const over = (prev.pg !== n.pg || prev.sys !== n.sys) && arcs.some((a) => a.x0 > prev.x - sp * 0.5 && a.x0 < prev.x + sp * 3 && a.x1 > prev.end - sp * 3 && Math.abs(a.y - prev.y) < sp * 2.2);
        if (same || over) { prev.dur += n.dur; prev.tied = (prev.tied || 0) + 1; prev.cont = (prev.cont || []).concat([n], n.cont || []); ties++; return; }
      }
      out.push(n);
    });
    voices[id] = out;
  });
  // Tiempo de cada repetición: donde empieza el primer evento a su derecha o acaba el último a su izquierda.
  const all = [].concat(...Object.values(voices));
  repeats.forEach((r) => {
    const here = all.filter((n) => n.pg === r.pg && n.sys === r.sys);
    const right = here.filter((n) => n.x > r.x), left = here.filter((n) => n.x < r.x);
    r.t = r.type === 'start' ? (right.length ? Math.min(...right.map((n) => n.t)) : null) : (left.length ? Math.max(...left.map((n) => n.t + n.dur)) : null);
  });
  const tAt = (pg, sys, x) => { const here = all.filter((n) => n.pg === pg && n.sys === sys), r = here.filter((n) => n.x > x); return r.length ? Math.min(...r.map((n) => n.t)) : here.length ? Math.max(...here.map((n) => n.t + n.dur)) : null; };
  voltas.forEach((v) => { v.t0 = tAt(v.pg, v.sys, v.x0); v.t1 = tAt(v.pg, v.sys, v.x1); });
  // Expresión: calderones (se alarga la nota), «rit.» hasta «a tempo» o el final, y cambios de metrónomo a mitad de obra.
  const fullBar = beats * 4 / beatType, endT = all.length ? Math.max(...all.map((n) => n.t + n.dur)) : 0, fermatas = [], rits = [], tempos = [], marks = [];
  const sysOfY = (P, y) => { let best = -1, bd = 1e9; P.systems.forEach((sy, i) => { const top = Math.max(...sy.map((q) => q.top)), bot = Math.min(...sy.map((q) => q.bot)), d = Math.max(0, bot - y, y - top); if (d < bd) { bd = d; best = i; } }); return bd < 60 ? best : -1; };
  pages.forEach((P, pi) => {
    P.glyphs.filter((g) => (g.c === 0x25 || g.c === 0xDE) && g.staff).forEach((g) => {
      const si = P.systems.findIndex((sy) => sy.indexOf(g.staff) >= 0), t = si < 0 ? null : tAt(pi, si, g.x);
      if (t !== null) marks.push({ k: g.c === 0x25 ? 'segno' : 'codaSigno', t });
    });
    P.glyphs.filter((g) => FERMATA[g.c] && g.staff).forEach((g) => {
      const si = P.systems.findIndex((sy) => sy.indexOf(g.staff) >= 0), sp = g.staff.sp, cx = g.x + (g.w || sp * 2) / 2;
      const n = all.filter((e) => e.pg === pi && e.sys === si && Math.abs(e.x + sp * 0.6 - cx) < sp * 1.3).sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx))[0];
      if (n && !fermatas.some((f) => Math.abs(f[0] - n.t) < 0.01)) fermatas.push([+n.t.toFixed(4), +n.dur.toFixed(4)]);
    });
    const rows = {};
    P.texts.filter((t) => t.s.trim()).forEach((t) => { const k = Math.round(t.y); (rows[k] = rows[k] || []).push(t); });
    Object.keys(rows).forEach((y) => {
      const r = rows[y].sort((a, b) => a.x - b.x), l = r.map((t) => t.s).join('').trim(), si = sysOfY(P, +y);
      if (si < 0 || l.length > 40) return;
      const t = tAt(pi, si, r[0].x);
      if (t === null) return;
      // Saltos: D.C., D.S., Fine, «To Coda» y Coda. Lo que va al final de un compás cuenta desde su borde derecho.
      const xr = r[r.length - 1].x + (r[r.length - 1].w || 0), tr = tAt(pi, si, xr);
      if (/^(d\.\s?c\b|da\s+capo)/i.test(l)) marks.push({ k: 'dc', t: tr, alCoda: /coda/i.test(l), alFine: /fine/i.test(l) });
      else if (/^(d\.\s?s\b|dal\s+segno)/i.test(l)) marks.push({ k: 'ds', t: tr, alCoda: /coda/i.test(l), alFine: /fine/i.test(l) });
      else if (/^fine\.?$/i.test(l)) marks.push({ k: 'fine', t: tr });
      else if (/^(to|al|a\s+la|a)\s+coda/i.test(l)) marks.push({ k: 'toCoda', t: tr });
      else if (/^coda\.?$/i.test(l)) marks.push({ k: 'codaTxt', t });
      else if (/^(al final:?\s*)?(rit|rall|ritard|rallent|allarg)/i.test(l)) rits.push({ t, molto: /molto|mucho|molt\b/i.test(l), last: /^al final/i.test(l) });
      else if (/^(a\s*tempo|tempo\s*(i|1|primo)\b)/i.test(l)) rits.push({ t, atempo: true });
      else { const b = metro(l, beatType === 8 && beats % 3 === 0 && beats >= 6); if (b && pi + ':' + si !== first) tempos.push([+t.toFixed(4), b]); }
    });
  });
  const ritOut = [];
  rits.sort((a, b) => a.t - b.t).forEach((r, i) => {
    if (r.atempo || (ritOut.length && Math.abs(ritOut[ritOut.length - 1][0] - r.t) < 0.01)) return;
    const nxt = rits.slice(i + 1).filter((q) => q.atempo)[0];
    const t1 = nxt ? nxt.t : endT - r.t <= fullBar * 8 ? endT : r.t + fullBar * 4;
    if (t1 > r.t) ritOut.push([+r.t.toFixed(4), +t1.toFixed(4), r.molto ? 0.5 : 0.65, r.last ? 1 : 0]);
  });
  // Matices: en coro van encima del pentagrama (debajo va la letra). Uno bastante por debajo de un pentagrama es del
  // siguiente; sin pentagrama cerca, del de debajo. Los del piano valen para las dos manos.
  const dyn = {};
  pages.forEach((P, pi) => P.glyphs.filter((g) => DYN[g.c]).forEach((g) => {
    let s = g.staff;
    const sysOf = (q) => P.systems.findIndex((sy) => sy.indexOf(q) >= 0);
    if (!s) s = P.staves.filter((o) => o.top < g.y && g.y - o.top < o.sp * 10).sort((a, b) => b.top - a.top)[0];
    else if (g.y < s.bot - s.sp * 2.5) { const nb = P.staves.filter((o) => o.top < s.bot && sysOf(o) === sysOf(s)).sort((a, b) => b.top - a.top)[0]; if (nb && g.y - nb.top < s.bot - g.y + s.sp * 2) s = nb; }
    if (!s) return;
    const si = sysOf(s);
    if (si < 0) return;
    const kk = refOf(s, P.systems[si].indexOf(s));
    const ids = Object.keys(voices).filter((id) => (accSet.has(kk) ? /p$/.test(id) : parseInt(id, 10) === kk && !/p$/.test(id)));
    const evs = [].concat(...ids.map((id) => voices[id])).filter((n) => n.pg === pi && n.sys === si && n.x >= g.x - s.sp * 1.5);
    if (!evs.length) return;
    const t = +Math.min(...evs.map((n) => n.t)).toFixed(4);
    ids.forEach((id) => { const l = (dyn[id] = dyn[id] || []); if (!l.some((d) => Math.abs(d[0] - t) < 0.01)) l.push([t, DYN[g.c]]); });
  }));
  Object.keys(dyn).forEach((id) => dyn[id].sort((a, b) => a[0] - b[0]));
  // Un solo salto (el primero D.C. o D.S.); el segno, el Fine y la Coda que le corresponden.
  const jump = marks.filter((m) => (m.k === 'dc' || m.k === 'ds') && m.t !== null).sort((a, b) => a.t - b.t)[0];
  let saltos = null;
  if (jump) {
    const of = (k) => marks.filter((m) => m.k === k && m.t !== null).sort((a, b) => a.t - b.t);
    const segno = of('segno').filter((m) => m.t < jump.t)[0], fine = of('fine')[0];
    const codas = of('codaSigno').concat(of('codaTxt')).sort((a, b) => a.t - b.t), to = of('toCoda')[0];
    const toCoda = to ? to.t : codas.length >= 2 ? codas[0].t : null, coda = codas.filter((m) => m.t >= jump.t - 0.01).pop();
    if (jump.k === 'dc' || segno) {
      saltos = { tipo: jump.k, t: +jump.t.toFixed(4), desde: jump.k === 'ds' ? +segno.t.toFixed(4) : 0 };
      if ((jump.alCoda || (!jump.alFine && !fine)) && toCoda !== null && coda && coda.t > toCoda) { saltos.hasta = +toCoda.toFixed(4); saltos.coda = +coda.t.toFixed(4); }
      else if (fine && fine.t <= jump.t + 0.01) saltos.hasta = +fine.t.toFixed(4);
    }
  }
  const tempoOut = tempos.sort((a, b) => a[0] - b[0]).filter((q, i, A) => !i || Math.abs(A[i - 1][0] - q[0]) > 0.01);
  // Compases: duración de cada uno según la primera voz; el primero corto es anacrusa (compás 0).
  if (opts.meterOf) { beats = opts.beats; beatType = opts.beatType; } // (el de la obra; cada sistema, el suyo en sysFull)
  const v0 = Object.keys(voices).sort()[0], full = sysFull[first] || beats * 4 / beatType;
  const sums = Object.keys(barSum).filter((k) => k.startsWith(v0 + '|')).map((k) => barSum[k]);
  const pickup = sums.length && sums[0] < full - 0.01 ? sums[0] : 0;
  return { barReal, sysFull, barQ, first: first || '0:0', voices, key, beats, beatType, warn, barSum, barLen, ties, pickup, repeats: repeats.filter((r) => r.t !== null).map((r) => ({ t: +r.t.toFixed(4), type: r.type })), voltas: voltas.filter((v) => v.t0 !== null).map((v) => ({ n: v.n, t0: +v.t0.toFixed(4), t1: +v.t1.toFixed(4) })), fermatas: fermatas.sort((a, b) => a[0] - b[0]), rits: ritOut, tempos: tempoOut, saltos, dyn };
}

// Tempo indicado en la primera página: número de metrónomo («q = 90») o palabra (Andante…). Si no hay, 80.
const WORDS = [[/\bgrave\b/i, 40], [/larghetto/i, 60], [/\blargo\b/i, 50], [/\blent[oe]?\b|\bslowly\b/i, 56], [/adagio/i, 66], [/andantino/i, 84], [/andante/i, 76], [/\bmoderat[oe]?\b|moderately|\bmedium\b/i, 100], [/allegretto/i, 108], [/allegro|\balegre\b|brightly/i, 126], [/vivace|\bviu\b|\bvivo\b/i, 144], [/\bpresto\b/i, 168]];
function metro(l, compound) {
  const m = /(^|[^a-z])([qhe♩♪])\s*(\.?)\s*=\s*(?:ca?\.?\s*)?(\d{2,3})/i.exec(l);
  if (!m) return 0;
  const u = { q: 1, '♩': 1, h: 2, e: 0.5, '♪': 0.5 }[m[2].toLowerCase()] * (m[3] ? 1.5 : 1);
  // En 6/8, 9/8, 12/8 una «corchea = 46» tan lenta es en realidad la negra con puntillo.
  const unit = compound && u === 0.5 && +m[4] < 72 ? 1.5 : u;
  return Math.round(+m[4] * unit);
}
export function tempoOf(page, beats, beatType) {
  const compound = beatType === 8 && beats % 3 === 0 && beats >= 6;
  const rows = {};
  page.texts.forEach((t) => { const k = Math.round(t.y); (rows[k] = rows[k] || []).push(t); });
  const lines = Object.keys(rows).map(Number).sort((a, b) => b - a).map((y) => rows[y].sort((a, b) => a.x - b.x).map((t) => t.s).join(''));
  for (const l of lines) { const b = metro(l, compound); if (b) return { bpm: b, origen: 'metrónomo', texto: l.trim() }; }
  // Palabra: la que aparece antes en la línea («Andante non troppo largo» es Andante).
  for (const l of lines) {
    if (l.length > 60) continue;
    const hit = WORDS.map(([re, bpm]) => { const m = re.exec(l); return m ? { i: m.index, bpm } : null; }).filter(Boolean).sort((a, b) => a.i - b.i)[0];
    if (hit) return { bpm: hit.bpm, origen: 'palabra', texto: l.trim() };
  }
  return { bpm: 80, origen: 'ninguno', texto: '' };
}
// Dos pasadas: si algún pentagrama empieza con anacrusa, los silencios de compás de ese primer compás duran lo mismo.
export function analyseAll(pages, opts = {}) {
  const r = analyse(pages, opts), full = r.sysFull[r.first] || r.beats * 4 / r.beatType;
  // Anacrusa solo si todas las partes que tocan algo en el primer compás coinciden en que es corto
  // (un silencio de compás no cuenta; el acompañamiento, estimado por columnas, solo si no hay nadie más).
  const key = (id) => id + '|' + r.first + ':0', real = Object.keys(r.voices).filter((id) => r.barReal[key(id)] && r.barSum[key(id)] !== undefined);
  const voices = real.filter((id) => r.barReal[key(id)] !== 'acomp'), use = voices.length ? voices : real;
  const sums = use.map((id) => r.barSum[key(id)]);
  if (!sums.length || sums.some((v) => v >= full - 0.01)) return r;
  return analyse(pages, Object.assign({}, opts, { pickup: Math.min(...sums) }));
}

// Versión del lector: si cambia, se vuelven a leer las partituras guardadas.
export const VERSION = 42;

// Nombres de las voces a partir del nombre de cada pentagrama (S., A., Veu 1, Piano…).
const ABBR = [[/^(s|sop|soprano|soprani|tiples?)\.?$/i, 'Soprano'], [/^(a|c|alt|alto|contralt|contralto)\.?$/i, 'Contralto'], [/^(t|ten|tenor|tenore)\.?$/i, 'Tenor'], [/^(b|bs|bajo|baix|bass|basso|bar)\.?$/i, 'Bajo'], [/^(p|pno|piano)\.?$/i, 'Piano']];
function nice(label) {
  const w = String(label || '').replace(/^[^\wÀ-ÿ(]+|[^\wÀ-ÿ).]+$/g, '').split(/\s+/).filter(Boolean), uniq = w.filter((x, i) => w.indexOf(x) === i).join(' ');
  for (const [re, n] of ABBR) if (re.test(uniq)) return n;
  return uniq.slice(0, 30);
}
function names(pages, ids, voices) {
  const ref = [].concat(...pages.map((P) => P.systems)).sort((x, y) => y.length - x.length)[0] || [];
  // Sin nombre escrito: por la altura media de la voz.
  const median = (id) => { const m = voices[id].filter((n) => !n.rest && n.midi > 0).map((n) => n.midi).sort((a, b) => a - b); return m[Math.floor(m.length / 2)] || 60; };
  const labelOf0 = (k) => (ref[k] && ref[k].label) || '';
  // Orden: por la altura de su pentagrama y, dentro del mismo pentagrama, primero la voz de arriba (plicas arriba).
  const staffMed = (k) => { const m = [].concat(...ids.filter((x) => parseInt(x, 10) === k && !/p$/.test(x)).map((x) => voices[x])).filter((n) => !n.rest && n.midi > 0).map((n) => n.midi).sort((a, b) => a - b); return m[Math.floor(m.length / 2)] || 60; };
  const bare = ids.filter((id) => !/p$/.test(id) && !nice(labelOf0(parseInt(id, 10)))).sort((a, b) => { const ka = parseInt(a, 10), kb = parseInt(b, 10); return ka === kb ? (a < b ? -1 : 1) : staffMed(kb) - staffMed(ka); });
  const ORDER = bare.length === 4 ? ['Soprano', 'Contralto', 'Tenor', 'Bajo'] : bare.length === 3 ? ['Soprano', 'Contralto', 'Bajo'] : null;
  // Tres o cuatro pentagramas de coro con alguna voz de más (dos voces en un pentagrama): el nombre es el del pentagrama.
  const stv = bare.map((id) => parseInt(id, 10)).filter((k, i, all) => all.indexOf(k) === i);
  const BYSTAFF = !ORDER && bare.length > stv.length ? (stv.length === 4 ? ['Soprano', 'Contralto', 'Tenor', 'Bajo'] : stv.length === 3 ? ['Soprano', 'Contralto', 'Bajo'] : null) : null;
  const byPitch = (id) => { if (ORDER) return ORDER[bare.indexOf(id)]; if (BYSTAFF) return BYSTAFF[stv.indexOf(parseInt(id, 10))]; const md = median(id); return md >= 67 ? 'Soprano' : md >= 60 ? 'Contralto' : md >= 53 ? 'Tenor' : 'Bajo'; };
  const labelOf = (k) => (ref[k] && ref[k].label) || '';
  const out = ids.map((id) => {
    const k = parseInt(id, 10), base = nice(labelOf(k)), two = ids.indexOf(k + 'a') >= 0 && ids.indexOf(k + 'b') >= 0;
    if (/p$/.test(id)) { const hands = ids.filter((x) => /p$/.test(x)); return (base || 'Acompañamiento') + (hands.length === 2 ? (hands[0] === id ? ' (mano derecha)' : ' (mano izquierda)') : ''); }
    if (!base) return byPitch(id);
    return base + (two ? (/a$/.test(id) ? ' 1' : ' 2') : '');
  });
  // Nombres repetidos o vacíos: se numeran.
  return out.map((n, i) => (out.indexOf(n) !== i ? n + ' ' + (out.slice(0, i + 1).filter((x) => x === n).length) : n));
}

// Lee un PDF entero (página a página, para no gastar memoria) y devuelve lo que necesita el reproductor.
// onPart(s): lo leído hasta ahora, para empezar a sonar sin esperar al final (obras largas). Si en las primeras páginas
// no hay ni pentagramas ni notas de programa de música, es una escaneada: se para enseguida (sin voces).
export function partAt(i, n) { return i < n && (i === 2 || i === 6 || (i >= 12 && (i & (i - 1)) === 0) || (i > 16 && i % 32 === 0)); }
export function readScore(pdf, OPS, onStep, onPart) {
  Object.keys(macFonts).forEach((k) => { delete macFonts[k]; }); // la codificación se decide en cada PDF
  const pages = [], n = pdf.numPages, PROBE = 4;
  let p = Promise.resolve(true);
  for (let i = 1; i <= n; i++) {
    p = p.then((go) => {
      if (!go) return false;
      if (onStep) onStep(i, n);
      return pdf.getPage(i).then((pg) => readPage(pg, OPS).then((P) => {
        pages.push(P); try { pg.cleanup(); } catch (e) { /* nada */ }
        if (i === Math.min(PROBE, n) && n > PROBE && !pages.some((q) => q.staves.length && q.glyphs.length)) return false;
        if (onPart && partAt(i, n)) { const part = summarize(pages); if (part.voces.length) onPart(part, i, n); }
        return true;
      }));
    });
  }
  return p.then((go) => (go ? summarize(pages) : { version: VERSION, voces: [] }));
}

export function summarize(pages, opts) {
  const empty = { version: VERSION, voces: [] };
  if (!pages.some((P) => P.staves.length && P.glyphs.length)) return empty;
  const r = analyseAll(pages, opts), ids = Object.keys(r.voices).sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || (a < b ? -1 : 1));
  const full = r.beats * 4 / r.beatType, ks = Object.keys(r.barSum), fullOf = (k) => r.barQ[k.slice(k.indexOf('|') + 1)] || r.sysFull[k.slice(k.indexOf('|') + 1).split(':').slice(0, 2).join(':')] || full;
  const ok = ks.filter((k) => Math.abs(r.barSum[k] - fullOf(k)) < 0.01 || (r.pickup && k.endsWith('|' + r.first + ':0') && Math.abs(r.barSum[k] - r.pickup) < 0.01)).length;
  const nm = names(pages, ids, r.voices), tempo = tempoOf(pages.filter((P) => P.systems.length)[0] || pages[0], r.beats, r.beatType);
  // Dónde está cada nota en su página (de 0 a 1, desde arriba a la izquierda) y en qué sistema: para marcar por dónde
  // va sonando y para elegir el compás tocando la partitura.
  const sistemas = [], sysIdx = {}, r3 = (x) => Math.round(x * 1000) / 1000;
  const sysOf = (pg, si) => {
    const k = pg + '|' + si;
    if (sysIdx[k] === undefined) {
      const P = pages[pg], b = P && P.box, sy = P && P.systems[si];
      if (!b || !sy || !sy.length) return -1;
      const top = Math.max(...sy.map((q) => q.top)), bot = Math.min(...sy.map((q) => q.bot)), sp = sy[0].sp || 0;
      sysIdx[k] = sistemas.length;
      sistemas.push([pg + 1, r3((b.top - top - sp * 2) / b.h), r3((b.top - bot + sp * 2) / b.h), r3((Math.min(...sy.map((q) => q.x0)) - b.x0) / b.w), r3((Math.max(...sy.map((q) => q.x1)) - b.x0) / b.w)]);
    }
    return sysIdx[k];
  };
  // (x: el centro de la cabeza, donde va el punto del reproductor)
  const where = (n) => { const P = pages[n.pg], b = P && P.box, x = n.cx !== undefined ? n.cx : n.x; return b && n.x !== undefined ? [r3((x - b.x0) / b.w), r3((b.top - n.y) / b.h), sysOf(n.pg, n.sys)] : []; };
  // Nota ligada: también dónde está cada nota ligada que sigue (su punto sale al llegar a ella).
  const conts = (n) => { const c = (n.cont || []).map((q) => { const w = where(q); return w.length ? [Math.round(q.t * 10000) / 10000, q.pg + 1].concat(w) : null; }).filter(Boolean); return c.length ? [c] : []; };
  const voces = ids.map((id, i) => ({ nombre: nm[i], acomp: /p$/.test(id), notas: r.voices[id].filter((n) => !n.rest).map((n) => { const w = where(n); return [Math.round(n.t * 10000) / 10000, Math.round(n.dur * 10000) / 10000, n.midi, n.pg + 1].concat(w, w.length ? conts(n) : []); }), matices: (r.dyn || {})[id] })).filter((v) => v.notas.length);
  if (!voces.length) return empty;
  // Dónde empieza cada compás (sirve aunque cambie el compás o haya anacrusa): según la voz con más compases.
  // (mejor una del coro; pero si el coro entra tarde, p. ej. tras una introducción de piano, la que tenga casi todos)
  const kOf = (id) => ks.filter((k) => k.indexOf(id + '|') === 0), all = ids.map(kOf).sort((a, b) => b.length - a.length), own = ids.filter((id) => !/p$/.test(id)).map(kOf).sort((a, b) => b.length - a.length);
  let longest = (own[0] && all[0] && own[0].length >= all[0].length * 0.9 ? own[0] : all[0]) || [];
  // Si esa voz no está en todos los sistemas (piano solo y luego voz y piano), sistema a sistema la que tenga más compases.
  const sysK = (k) => k.slice(k.indexOf('|') + 1).split(':').slice(0, 2).join(':'), sysL = [...new Set(ks.map(sysK))], inL = new Set(longest.map(sysK));
  if (sysL.some((q) => !inL.has(q))) {
    const ownIds = new Set(ids.filter((id) => !/p$/.test(id)));
    longest = [].concat(...sysL.map((q) => { const per = {}; ks.forEach((k) => { if (sysK(k) === q) { const id = k.slice(0, k.indexOf('|')); (per[id] = per[id] || []).push(k); } }); return Object.keys(per).sort((x, y) => per[y].length - per[x].length || ownIds.has(y) - ownIds.has(x))[0] ? per[Object.keys(per).sort((x, y) => per[y].length - per[x].length || ownIds.has(y) - ownIds.has(x))[0]] : []; }));
  }
  const barras = [];
  longest.reduce((t, k) => { barras.push(Math.round(t * 10000) / 10000); return t + (r.barLen && r.barLen[k] !== undefined ? r.barLen[k] : r.barSum[k]); }, 0);
  return { version: VERSION, barras, primerCompas: r.pickup ? 0 : 1, compas: [r.beats, r.beatType], anacrusa: r.pickup, repes: r.repeats, casillas: r.voltas, calderones: r.fermatas, rit: r.rits, metronomos: r.tempos, saltos: r.saltos, tempo, bpm: tempo.bpm, sistemas, fiable: ks.length ? Math.round(ok / ks.length * 100) : 0, voces };
}
