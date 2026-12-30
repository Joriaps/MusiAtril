// De un PDF a las notas de entrada de cada voz. Si el PDF trae las notas (hecho con un programa de música), se sacan de
// ahí; si es un escaneo, de la imagen (tones.js). Solo se miran las primeras páginas. Sin async/await (iOS 10).
import { readScore } from './music.js';
import { rawImage, fromImage, shrink, BLANK } from './omrscore.js';
import { analysePage } from './omrpage.js';
import { entry } from './tones.js';

export const VERSION = 1;
const PAGES = 6;
// Pentagramas que no cantan, por su nombre abreviado.
const INSTR = /^(f|fl|x|v|vl|vn|vla|vc|cb|ob|cl|fg|tp|tpt|tr|tb|tbn|gt|gtr|org|perc|bat)(\W*([ivx]+|\d+))?\W*$|^(flaut|viol|cello|contrab|obo|clarin|fagot|trompet|tromp|tromb|tuba|sax|guit|xil|glock|metal|marim|percu|timb|bater|teclat|teclad|òrgan|órgan|organ|arpa|harp|flute|horn|drum|string)/i;

// raw: imagen tal cual del PDF; gray: ya dibujada. Se guarda la página limpia para comprobar las notas en ella.
export function tonesPage(raw, gray, place, keep) {
  const img = raw ? fromImage(raw) : gray ? shrink(gray) : null;
  if (img) img.place = place;
  const A = analysePage(img || BLANK, keep);
  if (raw && img) A.f = img.w / raw.width;
  return A;
}
export function tonesEntry(As) {
  const r = entry(As);
  if (!r) return null;
  // Nombre de cada voz: solo cuando no hay duda; si no, un número de arriba abajo.
  const on = r.notes, st = on.map((n) => n.staff).filter((v, i, a) => a.indexOf(v) === i), per = st.map((s) => on.filter((n) => n.staff === s)), low = per.length ? per[per.length - 1][0].clef === 'F' : false;
  const four = on.length === 4 && low && ((st.length === 4 && r.choir === 4) || (st.length === 2 && r.choir === 2 && per[0].length === 2 && per[0][0].clef[0] === 'G'));
  const notes = on.map((n, i) => {
    const A = As[n.pg], p = A.place || { x: 0, y: 0, w: 1, h: 1 };
    return { m: n.midi, v: four ? ['Soprano', 'Contralto', 'Tenor', 'Bajo'][i] : on.length === 1 ? 'Voz' : 'Voz ' + (i + 1), pg: n.pg + 1, x: p.x + n.x / A.w * p.w, y: p.y + n.y / A.h * p.h, fl: n.acc === 'b' || (n.acc !== '#' && r.key < 0) ? 1 : 0, sure: n.sure ? 1 : 0, on: n.late ? 0 : 1 };
  });
  return { notes, why: r.why, ok: r.ok, pg: r.pg + 1 };
}

// ¿Se escribe con bemoles? La armadura en la que caben más notas de la obra.
function flats(s) {
  const pc = []; for (let i = 0; i < 12; i++) pc.push(0);
  s.voces.forEach((v) => v.notas.forEach((n) => { pc[n[2] % 12]++; }));
  let best = 0, bv = -1;
  [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6].forEach((k) => { let t = 0; [0, 2, 4, 5, 7, 9, 11].forEach((d) => { t += pc[(d + k * 7 + 84) % 12]; }); if (t > bv) { bv = t; best = k; } });
  return best < 0 ? 1 : 0;
}
function digital(s) {
  const last = s.voces.map((v) => v.acomp).lastIndexOf(true);
  let vs = s.voces.filter((v, i) => !v.acomp && (last < 0 || i < last) && !INSTR.test(v.nombre));
  if (!vs.length) vs = s.voces.filter((v) => !v.acomp);
  if (!vs.length) return null;
  const t0 = Math.min.apply(null, vs.map((v) => v.notas[0][0])), bar = s.compas[0] * 4 / s.compas[1], notes = [], fl = flats(s);
  vs.forEach((v) => {
    const t = v.notas[0][0], c = v.notas.filter((n) => Math.abs(n[0] - t) < 0.001).sort((a, b) => b[2] - a[2]);
    c.forEach((n, i) => notes.push({ m: n[2], v: v.nombre + (c.length > 1 ? ' ' + 'abcdef'.charAt(i) : ''), pg: n[3], x: n[4], y: n[5], fl, sure: 1, on: t > t0 + bar * 1.5 ? 0 : 1 }));
  });
  const f = notes.filter((n) => n.on)[0];
  return { notes, why: [], ok: true, pg: f.pg, digital: 1 };
}

// say(texto). Devuelve {notes: [{m: midi, v: voz, pg, x, y (0–1), fl: con bemoles, sure, on}], why, ok, pg} o null.
export function readTones(pdf, OPS, say) {
  const n = Math.min(PAGES, pdf.numPages), some = { numPages: Math.min(3, n), getPage: (i) => pdf.getPage(i) };
  return readScore(some, OPS, () => say('Buscando la primera nota de cada voz…')).then((s) => {
    const d = s.voces && s.voces.length ? digital(s) : null;
    return d || scanned(pdf, OPS, n, say);
  });
}
function scanned(pdf, OPS, n, say) {
  let w = null;
  try { if (window.Worker) w = new window.Worker('omr-worker.js'); } catch (e) { w = null; }
  if (!w) return walk(pdf, OPS, n, say, here());
  const wk = apart(w), end = () => w.terminate();
  return walk(pdf, OPS, n, say, wk).then((r) => { end(); return r; }, (e) => { end(); if (e && e.apart) return walk(pdf, OPS, n, say, here()); throw e; });
}
// Página a página hasta dar con la entrada (y una más: la armadura y las claves se contrastan con lo que sigue).
function walk(pdf, OPS, n, say, eng) {
  const step = (i) => {
    say('Partitura escaneada: mirando la página ' + i + '…');
    return pdf.getPage(i).then((pg) => rawImage(pg, OPS).then((r) => { try { pg.cleanup(); } catch (e) { /* nada */ } return eng.page(r); }))
      .then(() => (i === 1 && n > 1 ? null : eng.entry()))
      .then((r) => (i < n && (!r || r.pg === i) ? step(i + 1) : r));
  };
  return step(1);
}
function here() {
  const As = [];
  const rest = () => new Promise((ok) => setTimeout(ok, 0)); // (deja respirar a la pantalla)
  return { page: (r) => rest().then(() => { As.push(tonesPage(r.raw, r.gray, r.place, true)); }), entry: () => rest().then(() => tonesEntry(As)).then((r) => { if (!r) drop(As); return r; }) };
}
// Sin entrada en estas páginas: su imagen ya no hace falta (salvo la última, que se vuelve a mirar con la siguiente).
export function drop(As) { As.slice(0, -1).forEach((A) => { A.im = null; }); }
function apart(w) {
  const waiting = {};
  let seq = 0, started = false;
  w.onmessage = (e) => { const d = e.data, q = waiting[d.id]; if (!q) return; delete waiting[d.id]; started = true; if (d.error) q.ko(new Error(d.error)); else q.ok(d); };
  w.onerror = (e) => { const err = new Error((e && e.message) || 'el proceso aparte ha fallado'); err.apart = !started; Object.keys(waiting).forEach((k) => { waiting[k].ko(err); delete waiting[k]; }); if (e && e.preventDefault) e.preventDefault(); };
  const ask = (msg, tr) => new Promise((ok, ko) => { const id = ++seq; waiting[id] = { ok, ko }; msg.id = id; w.postMessage(msg, tr || []); });
  return {
    page: (r) => {
      if (r.raw) { const data = new Uint8Array(r.raw.data); return ask({ type: 'tpage', place: r.place, raw: { width: r.raw.width, height: r.raw.height, kind: r.raw.kind, data } }, [data.buffer]); }
      return r.gray ? ask({ type: 'tpage', place: r.place, gray: r.gray }, [r.gray.g.buffer]) : ask({ type: 'tpage' });
    },
    entry: () => ask({ type: 'tentry' }).then((d) => d.r),
  };
}
