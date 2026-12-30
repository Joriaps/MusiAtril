// «Dar los tonos»: la nota con la que entra cada voz, de la más grave a la más aguda, con sonido de diapasón. Las notas se
// leen de la partitura y se marcan en ella para comprobarlas; se pueden corregir y se guardan con la obra.
import { h, clear } from './util.js';
import * as db from './db.js';
import { lib } from './lib.js';
import { toast, oops } from './ui.js';
import { newContext, strike, damp } from './fork.js';
import { readTones, VERSION } from './tonesread.js';

const SOST = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'], BEM = ['Do', 'Re♭', 'Re', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
const CADA = 1.5; // segundos entre un tono y el siguiente

// o: {pdf(), doc(), goPage(n), marks(m), resized(alto), close()}
export function tonesPanel(view, o) {
  const box = h('div', { class: 'panel tones scroll' });
  view.appendChild(box);
  let dead = false, id = '', T = null, sel = -1, ac = null, sound = [], timers = [], chips = [], playBtn = null, run = 0;

  const say = (t) => { if (!dead) { clear(box).appendChild(h('div', { class: 'prow' }, h('b', { class: 'pmsg grow', text: t }), h('button', { click: o.close }, 'Cerrar'))); resized(); } };
  function resized() { if (!dead) o.resized(box.offsetHeight); }
  const key = () => 'tonos/' + id;
  function save() { db.put('meta', key(), { version: VERSION, hash: o.doc().hash, r: T }).catch(oops); }

  // again: volver a leer aunque ya estén guardadas
  function load(again) {
    hush();
    const d = o.doc(), mine = ++run, ok = () => !dead && mine === run;
    id = d.id; T = null; sel = -1; chips = []; o.marks(null);
    say('Buscando la primera nota de cada voz…');
    db.get('meta', key()).then((c) => {
      // (lo corregido a mano vale aunque cambie la forma de leer)
      if (!again && c && c.hash === d.hash && c.r && (c.version === VERSION || c.r.mano)) return c.r;
      if (!ok()) return null;
      return readTones(o.pdf().pdf, window.pdfjsLib.OPS, (t) => { if (ok()) say(t); }).then((r) => {
        const v = r || { notes: [], why: ['nada'], ok: false, pg: 1 };
        return ok() ? db.put('meta', key(), { version: VERSION, hash: d.hash, r: v }).catch(() => null).then(() => v) : v;
      });
    }).then((r) => { if (!ok()) return; T = r; if (T.notes.length) o.goPage(T.pg); draw(); }).catch((e) => { if (ok()) { T = { notes: [], why: ['nada'], ok: false, pg: 1 }; draw(); toast('No se han podido leer las notas: ' + (e && e.message || e)); } });
  }

  const nombre = (n) => (n.fl ? BEM : SOST)[n.m % 12];
  // De grave a aguda.
  const order = () => T.notes.map((n, i) => i).sort((a, b) => T.notes[a].m - T.notes[b].m || b - a);
  function aviso() {
    if (T.mano) return ['Notas corregidas por ti.', true];
    if (!T.notes.length) return ['No he podido leer la entrada de las voces. Puedes ponerlas tú con «Añadir nota».', false];
    if (T.ok) return [T.digital ? 'Leídas del PDF.' : 'Se leen bien. Están marcadas en la partitura: compruébalas de un vistazo.', true];
    const w = T.why.join(' ');
    return [(/falta|voz|acorde|sistema/.test(w) ? 'Puede que falte alguna voz.' : /armadura/.test(w) ? 'La armadura no se lee clara.' : /clave|altura/.test(w) ? 'La clave no se lee clara: alguna nota puede estar en otra octava.' : 'No se lee clara.') + ' Compruébalas con la partitura antes de darlas.', false];
  }
  function draw() {
    if (dead || !T) return;
    const a = aviso(), row = h('div', { class: 'prow tchips' }), x = T.notes[sel];
    chips = [];
    order().forEach((i) => {
      const n = T.notes[i], b = h('button', { class: 'tchip' + (n.on ? '' : ' off') + (i === sel ? ' on' : '') + (n.sure || T.mano ? '' : ' duda'), click: () => { stop(); sel = sel === i ? -1 : i; draw(); if (sel >= 0) one(n.m); } }, h('b', { text: nombre(n) }), h('small', { text: n.v + (n.on ? '' : ' · entra después') }));
      chips[i] = b; row.appendChild(b);
    });
    row.appendChild(h('button', { click: add }, '+ Añadir nota'));
    playBtn = h('button', { class: 'main', click: () => (timers.length ? stop() : give()) }, '♪ Dar los tonos');
    clear(box).appendChild(h('div', null,
      h('div', { class: 'prow' }, h('b', { class: 'ttitle', text: 'Tonos de entrada' }), h('span', { class: 'grow' }), T.notes.some((n) => n.on) ? playBtn : null, h('button', { click: o.close }, 'Cerrar')),
      h('p', { class: a[1] ? 'tnote' : 'tnote pnota', text: a[0] }),
      row,
      x ? h('div', { class: 'prow' }, h('span', { class: 'tlab', text: x.v + ': ' + nombre(x) }),
        h('button', { 'aria-label': 'Medio tono más grave', click: () => move(-1) }, '−'), h('button', { 'aria-label': 'Medio tono más aguda', click: () => move(1) }, '+'),
        h('button', { click: () => { x.on = x.on ? 0 : 1; edited(); } }, x.on ? 'No darla' : 'Darla'), h('button', { click: () => { T.notes.splice(sel, 1); sel = -1; edited(); } }, 'Quitar'))
        : h('div', { class: 'prow' }, h('small', { text: T.notes.length ? 'Toca una nota para oírla sola o corregirla.' : '' }), T.mano ? h('button', { click: () => load(true) }, 'Volver a leer') : null)));
    paint();
    resized();
  }
  // Puntos en la partitura: la nota elegida o la que suena; si no, todas las que se van a dar.
  function paint(now) {
    if (dead || !T) return;
    const only = now || (sel >= 0 ? [sel] : null);
    const dots = T.notes.filter((n, i) => n.x !== undefined && (only ? only.indexOf(i) >= 0 : n.on)).map((n) => [n.x, n.y, n.pg]);
    o.marks(dots.length ? { dots, ring: true } : null);
    chips.forEach((b, i) => { if (b) b.classList.toggle('suena', !!now && now.indexOf(i) >= 0); });
  }
  function edited() { stop(); T.mano = 1; save(); draw(); }
  function move(d) { const n = T.notes[sel]; n.m = Math.max(36, Math.min(88, n.m + d)); edited(); one(n.m); }
  function add() {
    const n = { m: sel >= 0 ? T.notes[sel].m : 69, v: 'Añadida', fl: T.notes.length && T.notes[0].fl ? 1 : 0, sure: 1, on: 1 };
    T.notes.push(n); sel = T.notes.length - 1; edited(); one(n.m);
  }

  // --- sonido
  function context() { if (!ac) ac = newContext(); if (ac.resume && ac.state !== 'running') ac.resume(); return ac; }
  const hz = (m) => (lib.prefs.la || 440) * Math.pow(2, (m - 69) / 12);
  function hush() { timers.forEach(clearTimeout); timers = []; if (ac) sound.forEach((s) => damp(ac, s)); sound = []; }
  function stop() { const was = timers.length; hush(); if (was) { if (playBtn) playBtn.textContent = '♪ Dar los tonos'; paint(); } }
  function one(m) { try { const c = context(); hush(); sound = [strike(c, hz(m), c.currentTime + 0.02)]; } catch (e) { oops(e); } }
  // Una detrás de otra; dos voces con la misma nota, una sola vez.
  function give() {
    let c;
    try { c = context(); } catch (e) { oops(e); return; }
    hush();
    if (sel >= 0) { sel = -1; draw(); }
    const G = [];
    order().forEach((i) => { const n = T.notes[i], q = G[G.length - 1]; if (!n.on) return; if (q && q.m === n.m) q.l.push(i); else G.push({ m: n.m, l: [i] }); });
    const t = c.currentTime + 0.05;
    G.forEach((q, k) => { sound.push(strike(c, hz(q.m), t + k * CADA)); timers.push(setTimeout(() => paint(q.l), k * CADA * 1000 + 50)); });
    timers.push(setTimeout(stop2, (G.length - 1) * CADA * 1000 + 3000));
    playBtn.textContent = '■ Parar';
  }
  function stop2() { timers = []; sound = []; if (dead) return; if (playBtn) playBtn.textContent = '♪ Dar los tonos'; paint(); }

  function onHide() { if (document.hidden) stop(); }
  document.addEventListener('visibilitychange', onHide);
  load();
  return {
    // Al pasar de obra con el panel abierto (concierto o ensayo), los tonos de la nueva.
    refresh: () => { if (!dead && o.doc() && o.doc().id !== id) load(); },
    destroy: () => {
      hush(); dead = true;
      document.removeEventListener('visibilitychange', onHide);
      if (box.parentNode) box.parentNode.removeChild(box);
      if (ac && ac.close) ac.close().catch(() => null);
    },
  };
}
