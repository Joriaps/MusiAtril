// Reproductor: lee las notas del PDF (en el iPad, con music.js) y las hace sonar por voces.
// Elegir voces, velocidad, empezar en un compás (escrito o tocando la partitura), paso a paso, pasar página solo
// y ver en la partitura por dónde va. Las obras largas empiezan a sonar mientras se lee el resto.
import { h, clear } from './util.js';
import * as db from './db.js';
import { lib, pref } from './lib.js';
import { readScore, VERSION } from './music.js';
import { readScanned } from './omrscore.js';
import { toast, oops, pedir } from './ui.js';

const SONIDOS = [['piano', 'Piano'], ['suave', 'Suave'], ['organo', 'Órgano']];

// o: {pdf(), doc(), goPage(n), marks(m), pick(fn), resized(alto), close()}
export function playerPanel(view, o) {
  const box = h('div', { class: 'panel player scroll' });
  view.appendChild(box);
  let dead = false, score = null, est = [], vel = 1, desde = 1, paso = false, bucle = false, expr = true;
  let ac = null, master = null, timer = 0, nodes = [], queue = [], qi = 0, t0 = 0, tramos = [], playing = false, writtenNow = 0, follow = lib.prefs.follow !== 0;
  // Lectura por partes: leyendo = {i, n} mientras falta; nuevo = lo último leído aún sin usar; esperando = se acabó lo leído.
  let leyendo = null, nuevo = null, esperando = false, abierto = true, eligiendo = false, lastW = 0;
  const key = 'musica/' + o.doc().id;

  // --- leer (o recuperar lo ya leído)
  function load() {
    const d = o.doc();
    clear(box).appendChild(h('p', { class: 'pmsg', text: 'Leyendo las notas de la partitura…' }));
    resized();
    db.get('meta', key).then((c) => {
      if (c && c.version === VERSION && c.hash === d.hash && c.score) return c.score;
      const msg = box.firstChild;
      const pdf = o.pdf().pdf, OPS = window.pdfjsLib.OPS;
      const say = (t) => { if (!dead && !score && msg) msg.textContent = t; };
      return readScore(pdf, OPS, (i, n) => say('Leyendo las notas… página ' + i + ' de ' + n), part)
        // Si no hay notas «de programa de música», se lee como partitura escaneada (imagen).
        .then((s) => (s.voces && s.voces.length) || dead ? s : readScanned(pdf, OPS, (i, n) => { say('Partitura escaneada: mirando la página ' + i + ' de ' + n + '…'); if (leyendo) { leyendo = { i, n }; status(); } }, part))
        .then((s) => db.put('meta', key, { version: VERSION, hash: d.hash, score: s }).catch(() => null).then(() => s));
    }).then((s) => { if (!dead) { leyendo = null; use(s, true); } }, (e) => { if (!dead) { if (score) { leyendo = null; status(); toast('No se ha podido leer el resto: ' + (e && e.message || e)); } else fail(e); } });
  }
  // Lo leído hasta ahora: si aún no suena nada, ya se puede escuchar; si suena, se usa al llegar al final de lo leído.
  function part(s, i, n) { if (dead) return; leyendo = { i, n }; use(s, false); }
  function use(s, final) {
    if (!score) { score = s; ready(); return; }
    nuevo = s;
    if (!playing) apply(); else status();
    if (final && esperando) apply();
  }
  function apply() {
    if (!nuevo) return;
    const viejas = score.voces.map((v, i) => [v.nombre, est[i]]), sonaba = esperando;
    // Sonando: dónde y cuándo suena lo siguiente a lo ya programado, para seguir desde ahí sin parar.
    let cont = null;
    if (playing && !esperando) {
      const a = lastW + 0.0005, r = tramos.filter((x) => a >= x[0] - 0.001 && a < x[1])[0];
      if (r) cont = { a, t: t0 + seg(r.off + r.w.pos(a) - r.w0) };
    }
    score = nuevo; nuevo = null;
    if (!score.voces || !score.voces.length) return;
    prepare(score);
    est = score.voces.map((v) => { const e = viejas.find((x) => x[0] === v.nombre); return e ? e[1] : { oir: true, vol: v.acomp ? 0.45 : 0.85 }; });
    if (cont) play(cont);
    else if (sonaba) { esperando = false; play(); } else if (!playing) { draw(); showStart(); }
  }
  function fail(e) {
    clear(box).appendChild(h('div', null, h('p', { class: 'pmsg', text: 'No se han podido leer las notas: ' + (e && e.message || e) }),
      h('div', { class: 'prow' }, h('button', { class: 'main', click: o.close }, 'Cerrar'))));
    resized();
  }

  function prepare(sc) {
    sc.porCompas = sc.compas[0] * 4 / sc.compas[1];
    sc.ana = sc.anacrusa || 0;
    sc.fin = Math.max.apply(null, sc.voces.map((v) => { const n = v.notas[v.notas.length - 1]; return n[0] + n[1]; }));
    // Compases: con la lista del lector (cambios de compás incluidos); si no la hay, por el compás inicial.
    sc.uno = sc.primerCompas === 0 || sc.ana ? 0 : 1;
    if (!sc.barras || sc.barras.length < 2) { sc.barras = []; for (let t = 0, n = 0; t < sc.fin - 0.001 && n < 5000; n++) { sc.barras.push(t); t = n === 0 && sc.ana ? sc.ana : t + sc.porCompas; } }
    sc.compases = sc.uno + sc.barras.length - 1;
    sc.plan = plan(sc);
    sc.warp = warp(sc, false); sc.warpF = warp(sc, true); sc.llano = warp({ fin: sc.fin, bpm: sc.bpm }, false);
    sc.hayExpr = !!((sc.calderones || []).length || (sc.rit || []).length || (sc.metronomos || []).length || sc.voces.some((v) => v.matices && v.matices.length));
    // Notas con su sitio en la página, en orden: para la marca de por dónde va y para elegir compás tocando.
    sc.pts = [];
    // (una nota ligada lleva también dónde está cada nota a la que se liga: su punto sale al llegar allí)
    sc.voces.forEach((v, vi) => v.notas.forEach((n) => { if (n.length > 6 && n[6] >= 0) { sc.pts.push([n[0], n[0] + n[1], n[4], n[5], n[3], n[6], vi]); (n[7] || []).forEach((c) => { if (c[4] >= 0) sc.pts.push([c[0], n[0] + n[1], c[2], c[3], c[1], c[4], vi]); }); } }));
    sc.pts.sort((a, b) => a[0] - b[0]);
    sc.pv = sc.voces.map((v, vi) => sc.pts.filter((n) => n[6] === vi));
    // Por dónde va la línea dentro de cada sistema: en cada ataque, la x del medio de las notas que empiezan ahí (de
    // todas las voces), y siempre hacia delante (un ataque mal puesto se promedia con sus vecinos en vez de hacer que
    // la línea se pare y luego salte). Así avanza seguida aunque una voz esté mal leída.
    sc.mapa = {};
    const at = {};
    sc.pts.forEach((n) => { const s = n[5], k = Math.round(n[0] * 1000); at[s] = at[s] || {}; (at[s][k] = at[s][k] || []).push(n[2]); });
    Object.keys(at).forEach((s) => {
      const B = [];
      Object.keys(at[s]).map(Number).sort((a, b) => a - b).forEach((k) => {
        const xs = at[s][k].sort((a, b) => a - b);
        B.push({ x: xs[xs.length >> 1], w: xs.length, ts: [k / 1000] });
        while (B.length > 1 && B[B.length - 2].x > B[B.length - 1].x) { const q = B.pop(), r = B[B.length - 1]; r.x = (r.x * r.w + q.x * q.w) / (r.w + q.w); r.w += q.w; r.ts = r.ts.concat(q.ts); }
      });
      sc.mapa[s] = [].concat.apply([], B.map((b) => b.ts.map((t) => [t, b.x])));
    });
    sc.maxDur = sc.voces.reduce((m, v) => v.notas.reduce((x, n) => Math.max(x, n[1]), m), 1);
    desde = Math.max(sc.uno, Math.min(sc.compases, desde));
  }
  function ready() {
    if (!score.voces || !score.voces.length) {
      clear(box).appendChild(h('div', null,
        h('p', { class: 'pmsg', text: 'Esta partitura no se puede escuchar todavía.' }),
        h('p', { text: 'Funciona mejor con partituras hechas con un programa de música (MuseScore, Finale, Sibelius…). En esta no se han encontrado pentagramas con notas que se puedan leer.' }),
        h('div', { class: 'prow' }, h('button', { class: 'main', click: o.close }, 'Cerrar'))));
      resized();
      return;
    }
    prepare(score);
    est = score.voces.map((v) => ({ oir: true, vol: v.acomp ? 0.45 : 0.85 }));
    desde = score.uno;
    draw();
    showStart();
  }

  // Compases como en la partitura: con anacrusa, esta es el compás 0.
  const inicioCompas = (n) => { const i = n - score.uno; return i <= 0 ? 0 : i < score.barras.length ? score.barras[i] : score.fin; };
  const compasDe = (t) => { let i = 0; while (i + 1 < score.barras.length && score.barras[i + 1] <= t + 0.001) i++; return score.uno + i; };
  const bpm = () => Math.round(score.bpm * vel);
  // Orden con repeticiones y casillas: tramos [desde, hasta] del tiempo escrito.
  // Con D.C. o D.S.: la primera vez hasta el salto; luego desde el principio o el segno hasta el Fine o el «To Coda»
  // (sin repetir y sin las primeras casillas) y, si hay, la Coda hasta el final.
  function plan(p) {
    const S = p.saltos, fin1 = S ? Math.min(S.t, p.fin) : p.fin;
    const marks = (p.repes || []).filter((m) => m.t <= fin1 + 0.001).sort((a, b) => a.t - b.t), out = [], hechos = [];
    let pos = 0;
    for (let n = 0; n < 50; n++) {
      const fin = marks.filter((m) => m.type === 'end' && m.t > pos + 0.001 && hechos.indexOf(m) < 0)[0];
      if (!fin) { out.push([pos, fin1]); break; }
      const ini = marks.filter((m) => m.type === 'start' && m.t < fin.t).pop(), from = ini ? ini.t : 0;
      const c1 = (p.casillas || []).filter((c) => c.n === 1 && c.t0 < fin.t && c.t1 >= fin.t - 0.01)[0];
      out.push([pos, fin.t]); hechos.push(fin);
      if (c1) { out.push([from, c1.t0]); pos = c1.t1; } else pos = from;
    }
    if (S) {
      const hasta = S.hasta !== undefined ? S.hasta : fin1;
      let at = S.desde;
      (p.casillas || []).filter((c) => c.n === 1 && c.t0 >= at - 0.01 && c.t1 <= hasta + 0.01).sort((a, b) => a.t0 - b.t0).forEach((c) => { if (c.t0 > at + 0.001) out.push([at, c.t0]); at = c.t1; });
      if (hasta > at + 0.001) out.push([at, hasta]);
      if (S.coda !== undefined && S.coda < p.fin) out.push([S.coda, p.fin]);
    }
    return out;
  }

  // Matiz (p, mf, f…) que manda en el momento t de una voz: volumen relativo, mf = 1.
  function matiz(v, t) { let m = 1; (v.matices || []).forEach((d) => { if (d[0] <= t + 0.001) m = d[1]; }); return Math.min(1.3, m); }
  // Expresión: el tiempo escrito se estira en los calderones (hasta el doble), en los «rit.» (frena poco a poco hasta
  // el final del tramo) y con los cambios de metrónomo. pos(t): tiempo de interpretación; inv(w): al revés.
  function warp(p, conFinal) {
    const H = 1 / 16, n = Math.ceil((p.fin || 0) / H) + 2, W = new Float64Array(n + 1), bpm0 = p.bpm || 80;
    // Calderones que se solapan (uno en cada voz sobre el mismo acorde) cuentan como uno solo.
    const cal = [];
    (p.calderones || []).slice().sort((x, y) => x[0] - y[0]).forEach((c) => { const l = cal[cal.length - 1]; if (l && c[0] < l[1] - 1e-6) l[1] = Math.max(l[1], c[0] + c[1]); else cal.push([c[0], c[0] + c[1]]); });
    const rate = (t) => {
      let r = 1;
      (p.metronomos || []).forEach((m) => { if (t >= m[0] - 1e-6) r = m[1] / bpm0; });
      (p.rit || []).forEach((q) => { if ((!q[3] || conFinal) && t >= q[0] && t < q[1]) r *= 1 - (1 - q[2]) * (t - q[0]) / (q[1] - q[0]); });
      // Calderón: la nota dura el doble, pero como mucho dos negras más.
      cal.forEach((c) => { const d = c[1] - c[0]; if (t >= c[0] - 1e-6 && t < c[1] - 1e-6) r *= d / (d + Math.min(d, 2)); });
      return r;
    };
    for (let i = 0; i < n; i++) W[i + 1] = W[i] + H / rate((i + 0.5) * H);
    const pos = (t) => { const x = Math.max(0, t / H), i = Math.min(n - 1, Math.floor(x)); return W[i] + (W[i + 1] - W[i]) * (x - i); };
    const inv = (w) => { let lo = 0, hi = n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (W[m] <= w) lo = m; else hi = m; } return (lo + (w - W[lo]) / ((W[lo + 1] - W[lo]) || 1)) * H; };
    return { pos, inv };
  }

  // --- marcas en la partitura
  // Primera nota en o después del tiempo t (búsqueda binaria en las notas ordenadas).
  function firstAt(t) { const P = score.pts; let lo = 0, hi = P.length; while (lo < hi) { const m = (lo + hi) >> 1; if (P[m][0] < t - 0.001) lo = m + 1; else hi = m; } return lo; }
  // Por dónde va: línea que avanza entre una nota y la siguiente del mismo sistema, y las notas que suenan.
  // Cada voz dice dónde va (su última nota y hacia la siguiente); manda lo que dice la mayoría: en una escaneada alguna
  // voz mal leída se adelanta o se retrasa, y la línea no debe saltar con ella.
  let lastLine = null;
  function showNow(t) {
    const P = score.pts;
    if (!P.length) return;
    let votes = [];
    score.pv.forEach((L) => {
      let lo = 0, hi = L.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (L[m][0] <= t + 0.002) lo = m + 1; else hi = m; }
      const a = L[lo - 1];
      if (!a || t - a[1] > score.porCompas) return; // esta voz calla ahora
      let b = null;
      for (let j = lo; j < L.length && j < lo + 8; j++) if (L[j][0] > a[0] + 0.001) { b = L[j]; break; }
      const x = b && b[5] === a[5] ? a[2] + (b[2] - a[2]) * Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))) : a[2];
      votes.push([a[5], x, t > a[1] + 0.01, a[0]]);
    });
    // Una voz que calla (silencio) no sabe dónde está su silencio: avanzaría hacia su nota siguiente y adelantaría la
    // línea. Solo cuenta si no suena ninguna.
    if (votes.some((v) => !v[2])) votes = votes.filter((v) => !v[2]);
    if (!votes.length) return;
    const cnt = {};
    votes.forEach((v) => { cnt[v[0]] = (cnt[v[0]] || 0) + 1; });
    // (empate: el sistema de la nota que ha empezado más tarde; al pasar de sistema, una mano aún sostiene la anterior)
    const late = {}; votes.forEach((v) => { late[v[0]] = Math.max(late[v[0]] === undefined ? -1 : late[v[0]], v[3]); });
    const sys = +Object.keys(cnt).sort((p, q) => cnt[q] - cnt[p] || late[q] - late[p])[0], sy = score.sistemas[sys];
    if (!sy) return;
    // (con dos voces, entre las dos: la que va hacia una nota lejana no arrastra la línea)
    const xs = votes.filter((v) => v[0] === sys).map((v) => v[1]).sort((p, q) => p - q), m = xs.length >> 1;
    let x = xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
    // (con el mapa del sistema: de un ataque al siguiente, a velocidad constante)
    const M = score.mapa && score.mapa[sys];
    if (M && M.length) {
      let lo = 0, hi = M.length;
      while (lo < hi) { const q = (lo + hi) >> 1; if (M[q][0] <= t + 0.002) lo = q + 1; else hi = q; }
      const a = M[lo - 1], b = M[lo];
      x = !a ? M[0][1] : b ? a[1] + (b[1] - a[1]) * Math.min(1, (t - a[0]) / (b[0] - a[0])) : a[1];
    }
    // Dentro de un sistema la línea no vuelve atrás mientras suena (un arpegio que cruza de una mano a otra la movía).
    if (lastLine && lastLine.sys === sys && t >= lastLine.t && t - lastLine.t < score.porCompas && x < lastLine.x) x = lastLine.x;
    lastLine = { sys, x, t };
    // Compás de cada tiempo: una nota ligada desde el compás anterior ya no lleva punto en su cabeza (la línea va por el siguiente).
    const B = score.barras || [], barOf = (u) => { let lo = 0, hi = B.length; while (lo < hi) { const q = (lo + hi) >> 1; if (B[q] <= u + 0.002) lo = q + 1; else hi = q; } return lo; }, bNow = barOf(t);
    // Notas que suenan, solo las del sistema de la línea y cerca de ella.
    const dots = [], i = firstAt(t + 0.002) - 1;
    for (let j = i; j >= 0 && P[j][0] > t - score.maxDur - 0.01 && dots.length < 40; j--) { const n = P[j]; if (n[0] <= t + 0.002 && n[1] > t && n[5] === sys && Math.abs(n[2] - x) < 0.12 && barOf(n[0]) === bNow && est[n[6]] && est[n[6]].oir) dots.push([n[2], n[3], n[4]]); }
    o.marks({ line: { pg: sy[0], x, y0: sy[1], y1: sy[2] }, dots });
  }
  // Parado: dónde empezará (línea azul en la primera nota del compás elegido).
  function showStart() {
    if (!score || !score.pts || !score.pts.length) { o.marks(null); return; }
    const n = score.pts[Math.min(score.pts.length - 1, firstAt(inicioCompas(desde)))], sy = score.sistemas[n[5]];
    o.marks(sy ? { start: true, line: { pg: sy[0], x: n[2] - 0.006, y0: sy[1], y1: sy[2] } } : null);
    // Si el compás está en otra página, se va a ella.
    if (sy) o.goPage(sy[0]);
  }
  // Elegir compás tocando la partitura: la nota más cercana del sistema tocado.
  function pickBar() {
    if (!score.pts.length) { askDesde(); return; }
    eligiendo = !eligiendo;
    o.pick(eligiendo ? (pg, x, y) => {
      eligiendo = false;
      const ss = score.sistemas.map((s, i) => [s, i]).filter((q) => q[0][0] === pg);
      if (!ss.length) { toast('En esta página no se han leído notas.'); draw(); return; }
      const s = ss.sort((p, q) => Math.abs((p[0][1] + p[0][2]) / 2 - y) - Math.abs((q[0][1] + q[0][2]) / 2 - y))[0][1];
      const here = score.pts.filter((n) => n[5] === s);
      // La nota más cercana por la izquierda (el compás que empieza antes del dedo); si no, la primera del sistema.
      const left = here.filter((n) => n[2] <= x + 0.01);
      const n = left.length ? left.reduce((m, q) => (q[2] > m[2] ? q : m)) : here[0];
      setDesde(compasDe(n[0]));
    } : null);
    draw();
  }

  // --- pantalla
  let posEl = null, playBtn = null;
  function status() { const s = box.querySelector('.pread'); if (s) s.textContent = readTxt(); }
  const readTxt = () => (leyendo ? 'Leyendo el resto de la partitura: página ' + leyendo.i + ' de ' + leyendo.n + (nuevo ? ' (ya hay más listo)' : '') + '. Ya puedes escucharla.' : '');
  function draw() {
    const t = score.tempo || {};
    const tempoTxt = t.origen === 'metrónomo' ? 'según la partitura' : t.origen === 'palabra' ? '«' + t.texto.slice(0, 30) + '»' : 'la partitura no lo indica';
    posEl = h('b', { class: 'ppos', text: esperando ? 'Esperando…' : 'Compás ' + (playing ? Math.max(score.uno, compasDe(writtenNow)) : desde) });
    const corto = !abierto && (window.innerWidth || 1000) < 600;
    playBtn = h('button', { class: 'main', 'aria-label': playing || esperando ? 'Pausa' : 'Tocar', click: () => (playing || esperando ? stop(true) : play()) }, corto ? (playing || esperando ? '❚❚' : '▶') : playing || esperando ? '❚❚ Pausa' : '▶ Tocar');
    const top = h('div', { class: 'prow' + (corto ? ' corto' : '') }, playBtn, h('button', { 'aria-label': 'Parar', click: () => { stop(); desde = score.uno; draw(); showStart(); } }, corto ? '■' : '■ Parar'), posEl,
      h('span', { class: 'grow' }),
      !abierto ? h('button', { 'aria-label': 'Opciones', click: () => { abierto = true; draw(); } }, corto ? '▴' : 'Opciones ▴') : playing ? h('button', { click: () => { abierto = false; draw(); } }, 'Menos ▾') : null,
      h('button', { 'aria-label': 'Cerrar', click: o.close }, corto ? '✕' : 'Cerrar'));
    const read = leyendo ? h('p', { class: 'pnota pread' + (corto ? ' corto' : ''), text: readTxt() }) : null;
    if (!abierto) { clear(box).appendChild(h('div', null, top, read)); resized(); return; }
    const voces = h('div', { class: 'prow voces' });
    score.voces.forEach((v, i) => {
      voces.appendChild(h('span', { class: 'pv' },
        h('button', { class: est[i].oir ? 'on' : '', 'aria-label': (est[i].oir ? 'Silenciar ' : 'Oír ') + v.nombre, click: () => { est[i].oir = !est[i].oir; again(); } }, (est[i].oir ? '♪ ' : '✕ ') + v.nombre),
        h('button', { class: 'flat', click: () => { est.forEach((e, j) => { e.oir = j === i; }); again(); } }, 'Solo')));
    });
    voces.appendChild(h('button', { click: () => { est.forEach((e) => { e.oir = true; }); again(); } }, 'Todas'));
    const son = lib.prefs.sonido || 'piano', sonI = Math.max(0, SONIDOS.findIndex((x) => x[0] === son));
    clear(box).appendChild(h('div', null,
      top,
      read,
      voces,
      score.escaneada ? h('p', { class: 'pnota', text: 'Leída de una imagen escaneada: puede haber notas equivocadas (cuadran ' + score.fiable + ' % de los compases).' }) : null,
      h('div', { class: 'prow' },
        h('span', { text: 'Velocidad' }),
        h('button', { 'aria-label': 'Más despacio', click: () => setVel(vel - 0.05) }, '−'),
        h('button', { class: 'flat', click: askBpm }, bpm() + ' negras/min'),
        h('button', { 'aria-label': 'Más deprisa', click: () => setVel(vel + 0.05) }, '+'),
        h('small', { text: Math.round(vel * 100) + ' % · ' + tempoTxt }),
        vel !== 1 ? h('button', { class: 'flat', click: () => setVel(1) }, 'Tempo original') : null,
        h('button', { class: lib.prefs.metro ? 'on' : '', click: () => { pref('metro', lib.prefs.metro ? 0 : 1).catch(oops); again(); } }, 'Metrónomo'),
        h('button', { 'aria-label': 'Cambiar el sonido', click: () => { pref('sonido', SONIDOS[(sonI + 1) % SONIDOS.length][0]).catch(oops); again(); } }, 'Sonido: ' + SONIDOS[sonI][1])),
      h('div', { class: 'prow' },
        h('span', { text: 'Empezar en el compás' }),
        h('button', { 'aria-label': 'Compás anterior', click: () => setDesde(desde - 1) }, '−'),
        h('button', { class: 'flat pnum', 'aria-label': 'Escribir el compás', click: askDesde }, String(desde)),
        h('button', { 'aria-label': 'Compás siguiente', click: () => setDesde(desde + 1) }, '+'),
        score.pts && score.pts.length ? h('button', { class: eligiendo ? 'on' : '', click: pickBar }, eligiendo ? 'Toca un compás en la partitura…' : '☝ Elegir en la partitura') : null,
        h('button', { class: paso ? 'on' : '', click: () => { paso = !paso; again(); } }, 'Paso a paso'),
        paso ? h('button', { class: bucle ? 'on' : '', click: () => { bucle = !bucle; draw(); } }, 'Repetir el compás') : null,
        h('button', { class: follow ? 'on' : '', click: () => { follow = !follow; pref('follow', follow ? 1 : 0).catch(oops); draw(); } }, 'Pasar página solo'),
        // Matices, calderones, «rit.» y cambios de tempo de la partitura; se pueden quitar para ensayar siempre igual.
        score.hayExpr ? h('button', { class: expr ? 'on' : '', click: () => { expr = !expr; again(); } }, 'Expresión') : null),
      score.fiable < 100 ? h('p', { class: 'warnline', text: 'Aviso: algunas partes de esta partitura no se han podido leer bien y pueden sonar raras.' }) : null));
    resized();
  }
  // El lector deja la página entera a la vista encima del panel.
  function resized() { if (!dead) o.resized(box.offsetHeight); }
  function setVel(v) { vel = Math.max(0.3, Math.min(2, Math.round(v * 100) / 100)); again(); }
  function setDesde(n) { desde = Math.max(score.uno, Math.min(score.compases, n)); stop(); draw(); showStart(); }
  function askBpm() {
    pedir('Velocidad', [{ k: 'b', label: 'Negras por minuto', value: String(bpm()), type: 'number' }], 'Poner').then((r) => {
      const b = r && Number(r.b);
      if (b >= 20 && b <= 300) setVel(b / score.bpm);
    }).catch(oops);
  }
  function askDesde() {
    pedir('Empezar en el compás', [{ k: 'c', label: 'Compás (' + score.uno + ' a ' + score.compases + ')', value: String(desde), type: 'number' }], 'Empezar aquí').then((r) => {
      const c = r && parseInt(r.c, 10);
      if (c >= score.uno) setDesde(c);
    }).catch(oops);
  }
  // Si se cambia algo mientras suena, se sigue sonando desde el compás actual.
  function again() { if (playing) { desde = compasDe(writtenNow); play(); } else draw(); }

  // --- sonido
  let waves = {};
  function audio() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('este navegador no puede hacer sonar notas');
      ac = new AC(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
    }
    if (ac.resume && ac.state !== 'running') ac.resume();
  }
  // Timbres hechos con armónicos (sin muestras de sonido): piano (golpe y se apaga), suave (como una voz) y el de antes.
  function wave(k) {
    if (waves[k] !== undefined) return waves[k];
    const A = k === 'piano' ? [0, 1, 0.5, 0.32, 0.2, 0.13, 0.08, 0.05, 0.03, 0.02] : [0, 1, 0.22, 0.07, 0.03];
    try { const re = new Float32Array(A.length), im = new Float32Array(A); waves[k] = ac.createPeriodicWave(re, im); } catch (e) { waves[k] = null; }
    return waves[k];
  }
  const seg = (q) => q * 60 / (score.bpm * vel);
  function sound(at, dur, midi, vol, acomp) {
    if (midi === -2) { tic(at, vol); return; }
    if (midi < 0) { clap(at, vol); return; }
    const kind = lib.prefs.sonido || 'piano', os = ac.createOscillator(), g = ac.createGain(), f0 = 440 * Math.pow(2, (midi - 69) / 12);
    os.frequency.value = f0;
    g.gain.setValueAtTime(0, at);
    let end;
    if (kind === 'organo') {
      os.type = 'triangle';
      end = at + (acomp ? Math.min(dur, 2.5) : Math.max(0.08, dur - 0.03));
      if (acomp) { g.gain.linearRampToValueAtTime(0.32 * vol, at + 0.008); g.gain.setTargetAtTime(0, at + 0.01, 0.45); }
      else { g.gain.linearRampToValueAtTime(0.28 * vol, at + 0.03); g.gain.setTargetAtTime(0.2 * vol, at + 0.05, 0.2); }
      g.gain.setTargetAtTime(0, end, 0.04);
      os.connect(g);
    } else {
      const w = wave(kind);
      if (w) os.setPeriodicWave(w); else os.type = kind === 'piano' ? 'triangle' : 'sine';
      // Filtro que se va cerrando: el golpe brilla y luego suena más redondo, como una cuerda.
      const fl = ac.createBiquadFilter();
      fl.type = 'lowpass';
      end = at + Math.max(0.1, dur - 0.02);
      if (kind === 'piano') {
        const tau = Math.max(0.35, Math.min(1.6, 1.6 - (midi - 48) * 0.025)); // los graves duran más
        fl.frequency.setValueAtTime(Math.min(9000, f0 * 9), at); fl.frequency.setTargetAtTime(Math.min(6000, f0 * 3), at, 0.25);
        g.gain.linearRampToValueAtTime(0.42 * vol, at + 0.006); g.gain.setTargetAtTime(0.04 * vol, at + 0.01, tau);
        g.gain.setTargetAtTime(0, end, 0.09);
      } else {
        fl.frequency.value = Math.min(5000, f0 * 4);
        g.gain.linearRampToValueAtTime(0.3 * vol, at + 0.07); g.gain.setTargetAtTime(0.22 * vol, at + 0.1, 0.5);
        g.gain.setTargetAtTime(0, end, 0.08);
      }
      os.connect(fl); fl.connect(g);
    }
    g.connect(master);
    os.start(at); os.stop(end + 0.5);
    nodes.push({ n: os, end: end + 0.5 });
  }
  // Metrónomo: un «toc» muy corto y bajito, algo más agudo en el primer tiempo del compás.
  function tic(at, vol) {
    const os = ac.createOscillator(), g = ac.createGain();
    os.type = 'sine'; os.frequency.value = vol >= 1 ? 1050 : 840;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.06 * vol, at + 0.003); g.gain.exponentialRampToValueAtTime(0.0005, at + 0.045);
    os.connect(g); g.connect(master);
    os.start(at); os.stop(at + 0.06);
    nodes.push({ n: os, end: at + 0.06 });
  }
  // Tiempos del metrónomo entre a y b (tiempo escrito): [t, primero del compás]. El tiempo es la negra (la blanca en
  // 2/2, la negra con puntillo en 6/8, 9/8 y 12/8); la anacrusa cuenta hacia atrás desde el primer compás.
  function beats(a, b) {
    const B = score.barras, c = score.compas, tri = c[1] === 8 && c[0] % 3 === 0 && c[0] > 3, out = [];
    let unit = tri ? 1.5 : 4 / c[1];
    // Si cada tiempo dura más de 1,3 s (obra lenta o 2/2), se marcan las partes: más fácil de seguir.
    if (seg(unit) > 1.3) unit /= tri ? 3 : 2;
    for (let i = 0; i + 1 < B.length; i++) {
      const s = B[i], e = B[i + 1];
      if (e <= a + 0.001) continue;
      if (s >= b - 0.001) break;
      const pick = i === 0 && score.ana && e - s < score.porCompas - 0.01;
      for (let k = 0; k < 64; k++) {
        const t = pick ? e - (k + 1) * unit : s + k * unit;
        if (pick ? t < s - 0.001 : t > e - 0.001) break;
        if (t >= a - 0.001 && t < b - 0.001) out.push([t, !pick && k === 0]);
      }
    }
    return out;
  }
  function clap(at, vol) {
    const len = Math.floor(ac.sampleRate * 0.12), b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = b; f.type = 'bandpass'; f.frequency.value = 1500; g.gain.value = 0.9 * vol;
    s.connect(f); f.connect(g); g.connect(master); s.start(at);
    nodes.push({ n: s, end: at + 0.2 });
  }

  function play(cont) {
    if (cont) { clearInterval(timer); timer = 0; } else stop();
    try { audio(); } catch (e) { oops(e); return; }
    if (eligiendo) { eligiendo = false; o.pick(null); }
    const a = cont ? cont.a : inicioCompas(desde);
    if (paso) tramos = [[a, Math.min(score.fin, inicioCompas(desde + 1))]];
    else { const i = score.plan.findIndex((r) => a < r[1] - 0.001); tramos = i < 0 ? [] : [[Math.max(a, score.plan[i][0]), score.plan[i][1]]].concat(score.plan.slice(i + 1).map((r) => [r[0], r[1]])); }
    // Tiempo de interpretación de cada tramo (calderones, «rit.»…); lo marcado «al final» solo en la última pasada.
    let off = 0;
    tramos.forEach((r, j) => { r.w = !expr ? score.llano : paso || j === tramos.length - 1 ? score.warpF : score.warp; r.off = off; r.w0 = r.w.pos(r[0]); r.len = r.w.pos(r[1]) - r.w0; off += r.len; });
    // Cola de notas en orden de interpretación; se programan poco a poco (el iPad no aguanta miles a la vez).
    queue = [];
    score.voces.forEach((v, i) => {
      if (!est[i].oir || !est[i].vol) return;
      tramos.forEach((r) => v.notas.forEach((n) => { if (n[0] >= r[0] - 0.001 && n[0] < r[1] - 0.001) { const w = r.w.pos(n[0]); queue.push([r.off + w - r.w0, r.w.pos(Math.min(n[0] + n[1], r[1])) - w, n[2], est[i].vol * (expr ? matiz(v, n[0]) : 1), v.acomp, n[0]]); } }));
    });
    if (lib.prefs.metro) tramos.forEach((r) => beats(r[0], r[1]).forEach((b) => { const w = r.w.pos(b[0]); queue.push([r.off + w - r.w0, 0.05, -2, b[1] ? 1 : 0.7, false, b[0]]); }));
    queue.sort((p, q) => p[0] - q[0]);
    qi = 0; t0 = cont ? cont.t : ac.currentTime + 0.15; playing = true; abierto = false; lastW = cont ? lastW : 0;
    const total = off, pages = pageMap();
    let lastPage = 0, lastBar = -1;
    const tick = () => {
      const now = ac.currentTime;
      while (qi < queue.length && t0 + seg(queue[qi][0]) < now + 1.2) { const n = queue[qi++]; sound(t0 + seg(n[0]), seg(n[1]), n[2], n[3], n[4]); lastW = Math.max(lastW, n[5]); }
      nodes = nodes.filter((x) => x.end > now);
      const q = (now - t0) / seg(1), r = tramos.filter((x) => q < x.off + x.len)[0] || tramos[tramos.length - 1];
      if (r) {
        writtenNow = r.w.inv(r.w0 + Math.max(0, q - r.off));
        const bar = Math.max(score.uno, compasDe(writtenNow));
        if (bar !== lastBar) { lastBar = bar; posEl.textContent = 'Compás ' + bar; }
        if (q >= 0) showNow(writtenNow);
      }
      // Pasar página: la de las notas que suenan ahora.
      if (follow && r && q >= 0) { const pg = pageAt(pages, writtenNow); if (pg && pg !== lastPage) { lastPage = pg; o.goPage(pg); } }
      // Obra larga aún leyéndose: cerca del final de lo leído, se toma lo nuevo y se sigue desde aquí.
      if (nuevo && !paso && writtenNow > score.fin - score.porCompas * 2) { apply(); return; }
      if (q >= total) {
        if (paso && bucle) { play(); return; }
        // Se acabó lo leído pero falta por leer: se espera y sigue sola cuando llegue.
        if (leyendo && !paso) { desde = Math.max(score.uno, compasDe(writtenNow)); stop(); esperando = true; draw(); return; }
        stop();
        if (paso && desde < score.compases) { desde += 1; }
        abierto = true;
        draw(); showStart();
      }
    };
    timer = setInterval(tick, 100);
    tick();
    draw();
  }
  function stop(keep) {
    clearInterval(timer); timer = 0;
    if (playing && keep) desde = Math.max(score.uno, compasDe(writtenNow));
    nodes.forEach((x) => { try { x.n.stop(0); } catch (e) { /* ya parado */ } });
    nodes = []; queue = []; playing = false;
    if (keep) { esperando = false; abierto = true; draw(); showStart(); }
  }
  // Página de cada momento: la de la primera nota que suena (las notas llevan su página).
  function pageMap() {
    const m = [];
    score.voces.forEach((v) => v.notas.forEach((n) => { if (n[3]) m.push([n[0], n[3]]); }));
    return m.sort((a, b) => a[0] - b[0]);
  }
  function pageAt(m, t) { let pg = 0; for (let i = 0; i < m.length && m[i][0] <= t + 0.001; i++) pg = m[i][1]; return pg; }

  load();
  return {
    refresh: () => null,
    destroy: () => { dead = true; stop(); o.pick(null); o.marks(null); if (box.parentNode) box.parentNode.removeChild(box); if (ac && ac.close) ac.close().catch(() => null); },
  };
}
