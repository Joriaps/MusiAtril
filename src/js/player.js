// Reproductor: lee las notas del PDF (en el iPad, con music.js) y las hace sonar por voces.
// Elegir voces, velocidad, empezar en un compás, paso a paso y pasar página solo.
import { h, clear } from './util.js';
import * as db from './db.js';
import { lib, pref } from './lib.js';
import { readScore, VERSION } from './music.js';
import { readScanned } from './omrscore.js';
import { toast, oops, pedir } from './ui.js';

// o: {pdf(), doc(), page(), goPage(n), close()}
export function playerPanel(view, o) {
  const box = h('div', { class: 'panel player scroll' });
  view.appendChild(box);
  let dead = false, score = null, est = [], vel = 1, desde = 1, paso = false, bucle = false, expr = true;
  let ac = null, master = null, timer = 0, nodes = [], queue = [], qi = 0, t0 = 0, tramos = [], playing = false, writtenNow = 0, follow = lib.prefs.follow !== 0;
  const key = 'musica/' + o.doc().id;

  // --- leer (o recuperar lo ya leído)
  function load() {
    const d = o.doc();
    clear(box).appendChild(h('p', { class: 'pmsg', text: 'Leyendo las notas de la partitura…' }));
    db.get('meta', key).then((c) => {
      if (c && c.version === VERSION && c.hash === d.hash && c.score) return c.score;
      const msg = box.firstChild;
      const pdf = o.pdf().pdf, OPS = window.pdfjsLib.OPS;
      return readScore(pdf, OPS, (i, n) => { if (!dead) msg.textContent = 'Leyendo las notas… página ' + i + ' de ' + n; })
        // Si no hay notas «de programa de música», se intenta leer como partitura escaneada (imagen).
        .then((s) => (s.voces && s.voces.length) || dead ? s : readScanned(pdf, OPS, (i, n) => { if (!dead) msg.textContent = 'Partitura escaneada: mirando la página ' + i + ' de ' + n + '…'; }))
        .then((s) => db.put('meta', key, { version: VERSION, hash: d.hash, score: s }).catch(() => null).then(() => s));
    }).then((s) => { if (!dead) { score = s; ready(); } }, (e) => { if (!dead) { fail(e); } });
  }
  function fail(e) {
    clear(box).appendChild(h('div', null, h('p', { class: 'pmsg', text: 'No se han podido leer las notas: ' + (e && e.message || e) }),
      h('div', { class: 'prow' }, h('button', { class: 'main', click: o.close }, 'Cerrar'))));
  }

  function ready() {
    if (!score.voces || !score.voces.length) {
      clear(box).appendChild(h('div', null,
        h('p', { class: 'pmsg', text: 'Esta partitura no se puede escuchar todavía.' }),
        h('p', { text: 'Funciona mejor con partituras hechas con un programa de música (MuseScore, Finale, Sibelius…). En esta no se han encontrado pentagramas con notas que se puedan leer.' }),
        h('div', { class: 'prow' }, h('button', { class: 'main', click: o.close }, 'Cerrar'))));
      return;
    }
    score.porCompas = score.compas[0] * 4 / score.compas[1];
    score.ana = score.anacrusa || 0;
    score.fin = Math.max.apply(null, score.voces.map((v) => { const n = v.notas[v.notas.length - 1]; return n[0] + n[1]; }));
    // Compases: con la lista del lector (cambios de compás incluidos); si no la hay, por el compás inicial.
    score.uno = score.primerCompas === 0 || score.ana ? 0 : 1;
    if (!score.barras || score.barras.length < 2) { score.barras = []; for (let t = 0, n = 0; t < score.fin - 0.001 && n < 5000; n++) { score.barras.push(t); t = n === 0 && score.ana ? score.ana : t + score.porCompas; } }
    score.compases = score.uno + score.barras.length - 1;
    score.plan = plan(score);
    score.warp = warp(score, false); score.warpF = warp(score, true); score.llano = warp({ fin: score.fin, bpm: score.bpm }, false);
    score.hayExpr = !!((score.calderones || []).length || (score.rit || []).length || (score.metronomos || []).length || score.voces.some((v) => v.matices && v.matices.length));
    est = score.voces.map((v) => ({ oir: true, vol: v.acomp ? 0.45 : 0.85 }));
    desde = score.uno;
    draw();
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

  // --- pantalla
  let posEl = null, playBtn = null;
  function draw() {
    const t = score.tempo || {};
    const tempoTxt = t.origen === 'metrónomo' ? 'según la partitura' : t.origen === 'palabra' ? '«' + t.texto.slice(0, 30) + '»' : 'la partitura no lo indica';
    posEl = h('b', { class: 'ppos', text: 'Compás ' + desde });
    playBtn = h('button', { class: 'main', click: () => (playing ? stop(true) : play()) }, playing ? '❚❚ Pausa' : '▶ Tocar');
    const voces = h('div', { class: 'prow voces' });
    score.voces.forEach((v, i) => {
      voces.appendChild(h('span', { class: 'pv' },
        h('button', { class: est[i].oir ? 'on' : '', 'aria-label': (est[i].oir ? 'Silenciar ' : 'Oír ') + v.nombre, click: () => { est[i].oir = !est[i].oir; again(); } }, (est[i].oir ? '♪ ' : '✕ ') + v.nombre),
        h('button', { class: 'flat', click: () => { est.forEach((e, j) => { e.oir = j === i; }); again(); } }, 'Solo')));
    });
    voces.appendChild(h('button', { click: () => { est.forEach((e) => { e.oir = true; }); again(); } }, 'Todas'));
    clear(box).appendChild(h('div', null,
      h('div', { class: 'prow' }, playBtn, h('button', { click: () => { stop(); desde = score.uno; draw(); } }, '■ Parar'), posEl,
        h('span', { class: 'grow' }), h('button', { click: o.close }, 'Cerrar')),
      voces,
      score.escaneada ? h('p', { class: 'pnota', text: 'Leída de una imagen escaneada: puede haber notas equivocadas (cuadran ' + score.fiable + ' % de los compases).' }) : null,
      h('div', { class: 'prow' },
        h('span', { text: 'Velocidad' }),
        h('button', { 'aria-label': 'Más despacio', click: () => setVel(vel - 0.05) }, '−'),
        h('button', { class: 'flat', click: askBpm }, bpm() + ' negras/min'),
        h('button', { 'aria-label': 'Más deprisa', click: () => setVel(vel + 0.05) }, '+'),
        h('small', { text: Math.round(vel * 100) + ' % · ' + tempoTxt }),
        vel !== 1 ? h('button', { class: 'flat', click: () => setVel(1) }, 'Tempo original') : null),
      h('div', { class: 'prow' },
        h('span', { text: 'Empezar en el compás' }),
        h('button', { 'aria-label': 'Compás anterior', click: () => setDesde(desde - 1) }, '−'),
        h('b', { class: 'pnum', text: String(desde) }),
        h('button', { 'aria-label': 'Compás siguiente', click: () => setDesde(desde + 1) }, '+'),
        h('button', { class: paso ? 'on' : '', click: () => { paso = !paso; again(); } }, 'Paso a paso'),
        paso ? h('button', { class: bucle ? 'on' : '', click: () => { bucle = !bucle; draw(); } }, 'Repetir el compás') : null,
        h('button', { class: follow ? 'on' : '', click: () => { follow = !follow; pref('follow', follow ? 1 : 0).catch(oops); draw(); } }, 'Pasar página solo'),
        // Matices, calderones, «rit.» y cambios de tempo de la partitura; se pueden quitar para ensayar siempre igual.
        score.hayExpr ? h('button', { class: expr ? 'on' : '', click: () => { expr = !expr; again(); } }, 'Expresión') : null),
      score.fiable < 100 ? h('p', { class: 'warnline', text: 'Aviso: algunas partes de esta partitura no se han podido leer bien y pueden sonar raras.' }) : null));
  }
  function setVel(v) { vel = Math.max(0.3, Math.min(2, Math.round(v * 100) / 100)); again(); }
  function setDesde(n) { desde = Math.max(score.uno, Math.min(score.compases, n)); stop(); draw(); }
  function askBpm() {
    pedir('Velocidad', [{ k: 'b', label: 'Negras por minuto', value: String(bpm()), type: 'number' }], 'Poner').then((r) => {
      const b = r && Number(r.b);
      if (b >= 20 && b <= 300) setVel(b / score.bpm);
    }).catch(oops);
  }
  // Si se cambia algo mientras suena, se sigue sonando desde el compás actual.
  function again() { if (playing) { desde = compasDe(writtenNow); play(); } else draw(); }

  // --- sonido
  function audio() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('este navegador no puede hacer sonar notas');
      ac = new AC(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
    }
    if (ac.resume && ac.state !== 'running') ac.resume();
  }
  const seg = (q) => q * 60 / (score.bpm * vel);
  function sound(at, dur, midi, vol, piano) {
    if (midi < 0) { clap(at, vol); return; }
    const os = ac.createOscillator(), g = ac.createGain();
    os.type = 'triangle';
    os.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
    const fin = at + (piano ? Math.min(dur, 2.5) : Math.max(0.08, dur - 0.03));
    g.gain.setValueAtTime(0, at);
    if (piano) { g.gain.linearRampToValueAtTime(0.32 * vol, at + 0.008); g.gain.setTargetAtTime(0, at + 0.01, 0.45); }
    else { g.gain.linearRampToValueAtTime(0.28 * vol, at + 0.03); g.gain.setTargetAtTime(0.2 * vol, at + 0.05, 0.2); }
    g.gain.setTargetAtTime(0, fin, 0.04);
    os.connect(g); g.connect(master);
    os.start(at); os.stop(fin + 0.3);
    nodes.push({ n: os, end: fin + 0.3 });
  }
  function clap(at, vol) {
    const len = Math.floor(ac.sampleRate * 0.12), b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = b; f.type = 'bandpass'; f.frequency.value = 1500; g.gain.value = 0.9 * vol;
    s.connect(f); f.connect(g); g.connect(master); s.start(at);
    nodes.push({ n: s, end: at + 0.2 });
  }

  function play() {
    stop();
    try { audio(); } catch (e) { oops(e); return; }
    const a = inicioCompas(desde);
    if (paso) tramos = [[a, Math.min(score.fin, inicioCompas(desde + 1))]];
    else { const i = score.plan.findIndex((r) => a < r[1] - 0.001); tramos = i < 0 ? [] : [[Math.max(a, score.plan[i][0]), score.plan[i][1]]].concat(score.plan.slice(i + 1).map((r) => [r[0], r[1]])); }
    // Tiempo de interpretación de cada tramo (calderones, «rit.»…); lo marcado «al final» solo en la última pasada.
    let off = 0;
    tramos.forEach((r, j) => { r.w = !expr ? score.llano : paso || j === tramos.length - 1 ? score.warpF : score.warp; r.off = off; r.w0 = r.w.pos(r[0]); r.len = r.w.pos(r[1]) - r.w0; off += r.len; });
    // Cola de notas en orden de interpretación; se programan poco a poco (el iPad no aguanta miles a la vez).
    queue = [];
    score.voces.forEach((v, i) => {
      if (!est[i].oir || !est[i].vol) return;
      tramos.forEach((r) => v.notas.forEach((n) => { if (n[0] >= r[0] - 0.001 && n[0] < r[1] - 0.001) { const w = r.w.pos(n[0]); queue.push([r.off + w - r.w0, r.w.pos(Math.min(n[0] + n[1], r[1])) - w, n[2], est[i].vol * (expr ? matiz(v, n[0]) : 1), v.acomp]); } }));
    });
    queue.sort((p, q) => p[0] - q[0]);
    qi = 0; t0 = ac.currentTime + 0.15; playing = true;
    const total = off, pages = pageMap();
    let lastPage = 0;
    const tick = () => {
      const now = ac.currentTime;
      while (qi < queue.length && t0 + seg(queue[qi][0]) < now + 1.2) { const n = queue[qi++]; sound(t0 + seg(n[0]), seg(n[1]), n[2], n[3], n[4]); }
      nodes = nodes.filter((x) => x.end > now);
      const q = (now - t0) / seg(1), r = tramos.filter((x) => q < x.off + x.len)[0] || tramos[tramos.length - 1];
      if (r) { writtenNow = r.w.inv(r.w0 + Math.max(0, q - r.off)); posEl.textContent = 'Compás ' + Math.max(score.uno, compasDe(writtenNow)); }
      // Pasar página: la de las notas que suenan ahora.
      if (follow && r && q >= 0) { const pg = pageAt(pages, writtenNow); if (pg && pg !== lastPage) { lastPage = pg; o.goPage(pg); } }
      if (q >= total) {
        if (paso && bucle) { play(); return; }
        stop();
        if (paso && desde < score.compases) { desde += 1; }
        draw();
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
    if (keep) draw();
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
    destroy: () => { dead = true; stop(); if (box.parentNode) box.parentNode.removeChild(box); if (ac && ac.close) ac.close().catch(() => null); },
  };
}
