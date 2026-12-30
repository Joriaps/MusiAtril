// Lector: página visible + siguiente, toques, pedal, anotaciones, ajustes y modo concierto.
import { h, clear, freeCanvas } from './util.js';
import { openStored } from './engine.js';
import { adjust, cssFilter, geometry } from './geometry.js';
import * as pagecache from './pagecache.js';
import { lib, pref, setPage, change } from './lib.js';
import * as db from './db.js';
import { loadNotes, redraw, NoteLayer, COLORS, MARKS, PEN, MARK, TEXT, ERASE, penTouch } from './notes.js';
import { adjustPanel } from './adjust.js';
import { playerPanel } from './player.js';
import { tunerPanel } from './tuner.js';
import { tonesPanel } from './tonespanel.js';
import { toast, oops, modalOpen, elegir, acciones } from './ui.js';

// o: {list: [idDoc], index, concert, group, title, page, onExit}
// group: ensayo abierto. Sus anotaciones son solo suyas.
export function openReader(root, o) {
  const scope = o.group || '', many = (o.concert || o.group) && o.list.length > 1;
  let index = o.index || 0, docId = o.list[index], pdf = null, page = 1, token = 0, dead = false, busy = false;
  let shown = null, cache = {}, building = {}, offset = 0, annot = false, panel = null, layers = [], crop = false, wantEnd = false, navTimer = 0;
  // Zoom con dos dedos: escala y desplazamiento de la página mostrada. Se vuelve a 1 al cambiar de página.
  let zoom = 1, panX = 0, panY = 0, pinch = null, barTimer = 0, dir = 1;
  // Media página: half = se ve arriba el principio de la página siguiente y abajo el final de la actual.
  let half = false, top2 = null;
  let tool = Object.assign({ t: 'pen', pen: 0, mark: 0, pw: 1, mw: 1, tw: 1, ew: 1 }, lib.prefs.pen || {});

  const stage = h('div', { class: 'stage' }), msg = h('div', { class: 'msg' }), info = h('span', { class: 'grow' });
  const bar = h('div', { class: 'bar' }), bottom = h('div', { class: 'abar hidden' }), count = h('div', { class: 'count' });
  // Barra de abajo para deslizar por las páginas: sale con la de arriba (toque en el centro).
  const fill = h('i', { class: 'sfill' }), knob = h('b', { class: 'sknob' }), track = h('div', { class: 'strack' }, fill, knob);
  const scrub = h('div', { class: 'scrub hidden' }, track), bubble = h('div', { class: 'sbub hidden' }, h('div', { class: 'sthumb' }), h('span', null));
  const view = h('div', { class: 'viewer' + (lib.prefs.night ? ' night' : '') }, stage, msg, bar, scrub, count, bottom, bubble);
  clear(root).appendChild(view);

  const doc = () => lib.docs[docId];
  const size = () => [stage.clientWidth || window.innerWidth, stage.clientHeight || window.innerHeight];
  const two = () => { const s = size(); return lib.prefs.fit === 'two' && s[0] > s[1]; };
  const step = () => (two() ? 2 : 1);

  // --- barra: a la vista solo lo de cada día; lo demás, en «Más» con nombres que dicen qué hace.
  function buildBar() {
    clear(bar);
    bar.appendChild(h('button', { click: exit }, '‹ Volver'));
    bar.appendChild(info);
    // En concierto no se edita, pero sí se salta a otra obra o a una página de la obra actual.
    if (o.concert) { bar.appendChild(h('button', { click: pickWork }, 'Otra obra')); bar.appendChild(h('button', { click: pickPage }, 'Ir a página')); bar.appendChild(h('button', { class: lib.prefs.half ? 'on' : '', click: halfPref }, 'Media página')); bar.appendChild(h('button', { click: openTones }, '♪ Tonos')); return; }
    bar.appendChild(h('button', { class: annot ? 'on' : '', click: toggleAnnot }, '✎ Anotar'));
    if (many) bar.appendChild(h('button', { click: pickWork }, 'Otra obra'));
    bar.appendChild(h('button', { click: pickPage }, 'Ir a página'));
    bar.appendChild(h('button', { click: moreMenu }, 'Más'));
  }
  // La barra tapa el principio de la página: se esconde sola a los 5 s y al pasar página.
  function hideBarLater(ms) {
    clearTimeout(barTimer);
    barTimer = setTimeout(() => {
      if (dead || annot || panel || crop || !pdf) return;
      if (modalOpen()) { hideBarLater(2000); return; }
      bar.classList.add('hidden');
    }, ms || 5000);
  }
  function hideBar() { clearTimeout(barTimer); if (!annot && !panel && !crop) bar.classList.add('hidden'); }
  function moreMenu() {
    acciones('Más opciones', [
      { text: '♪ Escuchar la partitura (voces, velocidad)', fn: openPlayer },
      { text: '♪ Dar los tonos (la nota de entrada de cada voz)', fn: openTones },
      __WEB__ ? { text: 'Afinador (escucha qué nota cantas o tocas)', fn: openTuner } : null,
      { text: 'Mejorar la imagen (brillo, recortar, girar)', fn: openAdjust },
      { text: 'Cambiar la vista (página entera, al ancho, dos páginas)', fn: pickFit },
      { text: lib.prefs.night ? 'Quitar el modo noche' : 'Modo noche (fondo negro)', fn: night },
      { text: lib.prefs.half ? 'Quitar media página (pasar la página entera)' : 'Media página (al pasar, primero cambia una mitad)', fn: halfPref },
    ]);
  }

  // Las tres primeras veces se enseña dónde tocar. No recibe toques: se quita con el primero o a los 10 s.
  function showHint() {
    if ((lib.prefs.hints || 0) >= 3) return;
    pref('hints', (lib.prefs.hints || 0) + 1).catch(oops);
    const el = h('div', { class: 'hint' },
      h('div', { class: 'hz' }, h('b', { text: '‹' }), h('span', { text: 'Toca aquí para volver a la página anterior' })),
      h('div', { class: 'hz mid' }, h('span', { text: 'Toca aquí para ver u ocultar los botones' })),
      h('div', { class: 'hz' }, h('b', { text: '›' }), h('span', { text: 'Toca aquí para pasar página' })));
    view.appendChild(el);
    const off = () => {
      clearTimeout(t);
      if (el.parentNode) el.parentNode.removeChild(el);
      stage.removeEventListener('touchstart', off);
      stage.removeEventListener('mousedown', off);
      document.removeEventListener('keydown', off);
    };
    const t = setTimeout(off, 10000);
    stage.addEventListener('touchstart', off);
    stage.addEventListener('mousedown', off);
    document.addEventListener('keydown', off);
  }
  function label() {
    const d = doc(), t = d ? d.name : '', last = Math.min(page + step() - 1, pdf ? pdf.pages : page);
    const n = pdf ? (half ? (page + step() - 1) + '–' + (page + step()) : last > page ? page + '–' + last : page) + '/' + pdf.pages : '';
    const g = scope && lib.groups[scope];
    info.textContent = (g ? g.name + ' · ' : '') + (many ? (index + 1) + ' de ' + o.list.length + ' · ' : '') + t + (n ? ' · ' + n : '');
    count.textContent = n;
    scrub.classList.toggle('hidden', !pdf || pdf.pages < 2);
    if (!drag) setKnob(page);
  }
  function night() {
    pref('night', lib.prefs.night ? 0 : 1).catch(oops);
    view.className = 'viewer' + (lib.prefs.night ? ' night' : '');
    buildBar();
  }
  function halfPref() {
    pref('half', lib.prefs.half ? 0 : 1).catch(oops);
    if (!lib.prefs.half && half) { half = false; dropHalf(); label(); }
    // «Al ancho» avanza por pantallas y ahí no hay media página: se pasa a página entera para que se note.
    if (lib.prefs.half && lib.prefs.fit === 'width') { pref('fit', 'page').catch(oops); offset = 0; show(true); }
    buildBar(); hideBarLater();
    toast(!lib.prefs.half ? 'Media página quitada: al pasar cambia la página entera.' : two() ? 'Media página puesta: al pasar cambia primero la página de la izquierda.' : 'Media página puesta: al pasar cambia primero la parte de arriba.');
  }
  function pickFit() {
    elegir('Vista', [{ v: 'page', text: 'Página entera' }, { v: 'width', text: 'Ajustar al ancho (avanza por pantallas)' }, { v: 'two', text: 'Dos páginas en horizontal' }]).then((v) => {
      if (!v || dead) return;
      pref('fit', v).catch(oops);
      half = false; offset = 0; show(true);
      if (v === 'width' && lib.prefs.half) toast('Con «Ajustar al ancho» no hay media página: avanza por pantallas.');
    });
  }
  function pickPage() {
    if (!pdf) return;
    const l = [];
    for (let i = 1; i <= pdf.pages; i++) l.push({ v: i, text: 'Página ' + i });
    elegir('Ir a la página', l).then((v) => { if (v && !dead) { half = false; page = v; offset = 0; show(); } });
  }
  function pickWork() {
    elegir(o.concert ? 'Obras del concierto' : 'Obras del ensayo', o.list.map((id, i) => ({ v: i, text: (i + 1) + '. ' + (lib.docs[id] ? lib.docs[id].name : '—') }))).then((v) => { if (v !== undefined && v !== index) goWork(v, 1); });
  }

  // --- páginas
  function dropSpread(s) {
    if (!s) return;
    s.slots.forEach((t) => { freeCanvas(t.canvas); freeCanvas(t.over); });
    if (s.el.parentNode) s.el.parentNode.removeChild(s.el);
  }
  function specKey(n) {
    const s = size(), d = doc();
    return [docId, n, s[0], s[1], lib.prefs.fit, crop, JSON.stringify(d.adj || {})].join('|');
  }
  // Dibuja las 1 o 2 páginas a partir de n, fuera de pantalla.
  function build(n, wanted) {
    const s = size(), d = doc(), fit = lib.prefs.fit === 'width' && !crop ? 'width' : 'page', k = step(), key = specKey(n);
    const nums = [n];
    if (k === 2 && n + 1 <= pdf.pages) nums.push(n + 1);
    const out = { n, key, slots: [], el: h('div', { class: 'spread', 'data-p': String(n) }) }, cur = pdf;
    let p = Promise.resolve(true);
    nums.forEach((num) => {
      p = p.then((go) => {
        if (!go || !wanted()) return false;
        const adj = adjust(d, num);
        if (crop) { adj.x = 0; adj.y = 0; adj.w = 1; adj.h = 1; }
        const spec = { w: s[0] / k, h: s[1], fit, adj, max: 3300000 / k };
        return drawn(cur, num, spec, !crop && pagecache.enabled ? pagecache.key(d.blob, num, spec) : null, wanted).then((r) => {
          if (!r) return false;
          const slot = { n: num, canvas: r.canvas, geo: r.geo, adj, over: null, notes: [] };
          slot.el = h('div', { class: 'page' }, r.canvas);
          slot.el.style.width = r.geo.cssW + 'px';
          slot.el.style.height = r.geo.cssH + 'px';
          filter(slot, adj);
          out.slots.push(slot);
          out.el.appendChild(slot.el);
          return loadNotes(d.id, num, scope).then((l) => { slot.notes = l; redraw(slot, l); }, oops).then(() => true);
        });
      });
    });
    const fail = (e) => { dropSpread(out); throw e; };
    return p.then((go) => { if (!go || !wanted()) { dropSpread(out); return null; } return out; }, fail);
  }
  // Página dibujada: la guardada si la hay (web); si no, PDF.js, y se guarda para la próxima vez.
  function drawn(cur, num, spec, ck, wanted) {
    const fresh = () => cur.render(num, spec, wanted).then((r) => { if (r && ck) pagecache.save(ck, r.canvas, r.geo.W, r.geo.H); return r; });
    if (!ck) return fresh();
    return pagecache.load(ck).then((rec) => {
      if (wanted && !wanted()) return null;
      if (!rec) return fresh();
      return pagecache.toCanvas(rec).then((c) => {
        const geo = geometry(rec.W, rec.H, spec.adj, spec.w, spec.h, spec.fit);
        c.style.width = geo.cssW + 'px'; c.style.height = geo.cssH + 'px';
        return { canvas: c, geo };
      }, fresh);
    });
  }
  // Mientras se lee, la obra entera se va preparando (solo web), empezando por las páginas que vienen.
  // Cede el paso en cuanto se pide una página.
  let fillT = 0;
  function fillLater(ms) { clearTimeout(fillT); if (pagecache.enabled && !dead) fillT = setTimeout(fillCache, ms || 1500); }
  function fillCache() {
    if (dead || !pdf) return;
    if (crop || panel || Object.keys(building).length) { fillLater(); return; }
    const cur = pdf, d = doc(), sz = size(), k = step(), fit = lib.prefs.fit === 'width' ? 'width' : 'page', order = [];
    for (let i = page + 1; i <= pdf.pages; i++) order.push(i);
    for (let i = 1; i < page; i++) order.push(i);
    const spec = (num) => ({ w: sz[0] / k, h: sz[1], fit, adj: adjust(d, num), max: 3300000 / k });
    const busyNow = () => dead || pdf !== cur || !!panel || Object.keys(building).length > 0;
    const next = (j) => {
      if (j >= order.length || dead || pdf !== cur) return null;
      const num = order[j], sp = spec(num), ck = pagecache.key(d.blob, num, sp);
      return pagecache.has(ck).then((done) => {
        if (done) return next(j + 1);
        if (busyNow()) { fillLater(); return null; }
        return cur.render(num, sp, () => !busyNow()).then((r) => {
          if (!r) return null;
          return pagecache.save(ck, r.canvas, r.geo.W, r.geo.H).then(() => freeCanvas(r.canvas));
        }, () => null).then(() => fillLater(300));
      });
    };
    next(0);
  }
  function filter(slot, adj) { slot.canvas.style.webkitFilter = slot.canvas.style.filter = cssFilter(adj); }

  // Páginas dibujadas (o dibujándose) alrededor de la actual: la siguiente y, en la web (iPad con más memoria),
  // una más y la anterior. Una página que se está dibujando no se tira al pedirla: se espera a que acabe.
  function windowKeys() {
    if (!pdf) return [];
    return [page].concat(around()).map(specKey);
  }
  // Las que se preparan, en orden. Hacia atrás (se está repasando), primero la anterior.
  function around() {
    // En el iPad antiguo (versión local) solo una más, por memoria; en la web, tres.
    const k = step(), l = dir < 0 ? [page - k] : [page + k];
    if (__WEB__) { if (dir < 0) l.push(page + k, page - 2 * k); else l.push(page + 2 * k, page - k); }
    if (half && l.indexOf(page + k) < 0) l.unshift(page + k);
    return l.filter((n) => n >= 1 && n <= pdf.pages);
  }
  function dropCache() { Object.keys(cache).forEach((key) => dropSpread(cache[key])); cache = {}; building = {}; }
  function trim() { const w = windowKeys(); Object.keys(cache).forEach((key) => { if (w.indexOf(key) < 0) { dropSpread(cache[key]); delete cache[key]; } }); }
  function prepare(n) {
    const key = specKey(n), cur = pdf;
    if (cache[key]) return Promise.resolve(cache[key]);
    if (building[key]) return building[key];
    const wanted = () => !dead && pdf === cur && windowKeys().indexOf(key) >= 0;
    const p = build(n, wanted).then((sp) => {
      if (building[key] === p) delete building[key];
      if (!sp) return null;
      if (!wanted()) { dropSpread(sp); return null; }
      if (cache[key] && cache[key] !== sp) dropSpread(cache[key]);
      cache[key] = sp;
      return sp;
    }, (e) => { if (building[key] === p) delete building[key]; throw e; });
    building[key] = p;
    return p;
  }

  function show(refresh) {
    if (!pdf || dead) return;
    const t = ++token;
    page = Math.max(1, Math.min(pdf.pages, page));
    label();
    save();
    msg.textContent = '';
    if (refresh) dropCache();
    const k = specKey(page);
    if (cache[k]) { const n = cache[k]; delete cache[k]; place(n); ahead(); return; }
    trim();
    const wait = setTimeout(() => { if (t === token && !dead) msg.textContent = 'Cargando…'; }, 250);
    prepare(page).then((sp) => {
      clearTimeout(wait);
      if (t !== token || dead) return;
      msg.textContent = '';
      if (!sp) return;
      if (cache[k] === sp) delete cache[k];
      place(sp);
      ahead();
    }, (e) => {
      clearTimeout(wait);
      if (t !== token || dead) return;
      dropSpread(shown); shown = null; layers = [];
      msg.textContent = 'No se puede mostrar esta página: ' + (e && e.message || e);
    });
  }
  // --- marcas del reproductor: línea por donde va y notas que suenan, en coordenadas de página (0–1).
  let marks = null, pickFn = null;
  function drawMarks() {
    if (!shown) return;
    shown.slots.forEach((slot) => {
      let o = slot.mk;
      const m = marks && (marks.line && marks.line.pg === slot.n || (marks.dots || []).some((d) => d[2] === slot.n)) ? marks : null;
      if (!m) { if (o) o.style.display = 'none'; return; }
      if (!o) { o = slot.mk = h('div', { class: 'pmark' }); o.line = h('div', { class: 'pline' }); o.appendChild(o.line); o.dots = []; slot.el.appendChild(o); }
      o.style.display = '';
      o.className = 'pmark' + (m.ring ? ' ring' : '');
      const L = m.line && m.line.pg === slot.n ? m.line : null;
      o.line.style.display = L ? '' : 'none';
      o.line.className = 'pline' + (m.start ? ' start' : '');
      if (L) { const a = slot.geo.toCss(L.x, L.y0), b = slot.geo.toCss(L.x, L.y1); o.line.style.left = Math.round(a[0]) + 'px'; o.line.style.top = Math.round(Math.min(a[1], b[1])) + 'px'; o.line.style.height = Math.round(Math.abs(b[1] - a[1])) + 'px'; }
      const ds = (m.dots || []).filter((d) => d[2] === slot.n);
      while (o.dots.length < ds.length) { const d = h('i', { class: 'pdot' }); o.dots.push(d); o.appendChild(d); }
      o.dots.forEach((d, i) => { if (i >= ds.length) { d.style.display = 'none'; return; } const c = slot.geo.toCss(ds[i][0], ds[i][1]); d.style.display = ''; d.style.left = Math.round(c[0]) + 'px'; d.style.top = Math.round(c[1]) + 'px'; });
    });
  }
  // Toque sobre la página con «elegir compás»: punto de la página (0–1) bajo el dedo.
  function pickAt(x, y) {
    if (!shown) return false;
    for (let i = 0; i < shown.slots.length; i++) {
      const sl = shown.slots[i], r = sl.el.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const k = sl.geo.cssW / (r.width || 1), q = sl.geo.toPage((x - r.left) * k, (y - r.top) * k);
      const fn = pickFn; pickFn = null; view.classList.remove('picking');
      fn(sl.n, q[0], q[1]);
      return true;
    }
    return false;
  }
  function place(sp) {
    const old = shown;
    dropHalf();
    if (half && !halfOk()) half = false;
    shown = sp;
    stage.appendChild(sp.el);
    if (old && old !== sp) keep(old);
    trim();
    layers = sp.slots.map((slot) => { const l = new NoteLayer(slot, docId, currentTool, refreshUndo, oops, scope); return l; });
    if (annot) sp.slots.forEach((x) => redraw(x, x.notes));
    const room = overflow();
    if (wantEnd) { offset = room; wantEnd = false; }
    offset = Math.max(0, Math.min(room, offset));
    zoom = 1; panX = panY = 0;
    scroll();
    drawMarks();
    refreshUndo();
    if (panel) panel.refresh();
    if (half) attachHalf();
    label();
  }
  // --- media página. Con la página entera a la vista (una o dos), sin anotar ni paneles abiertos.
  function halfOk() { return !!lib.prefs.half && !!pdf && lib.prefs.fit !== 'width' && !crop && !annot && !panel; }
  // Encima de la página actual, la parte de arriba de la siguiente. Se corta entre dos sistemas de la actual (lo de
  // debajo sigue entero) y la siguiente se enseña hasta su último sistema completo antes del corte.
  function attachHalf() {
    dropHalf();
    if (!half || !shown || !pdf) return;
    const t = token, n = page + step(), cur = shown, pair = step() === 2;
    const wait = setTimeout(() => { if (t === token && half && !dead) msg.textContent = 'Cargando…'; }, 250);
    const ready = () => { clearTimeout(wait); if (t === token && !dead) msg.textContent = ''; };
    prepare(n).then((sp) => {
      ready();
      if (!sp || t !== token || !half || dead || shown !== cur || top2) return;
      const wrap = h('div', { class: 'halftop' }), inner = h('div', { class: 'halfin' });
      wrap.appendChild(inner);
      stage.appendChild(wrap);
      inner.appendChild(sp.el);
      const sz0 = size(), hh = sp.slots[0] ? sp.slots[0].geo.cssH : 0, f = hh > sz0[1] ? sz0[1] / hh : 1;
      sp.el.style.top = Math.max(0, Math.floor((sz0[1] - hh * f) / 2)) + 'px';
      sp.el.style.webkitTransform = sp.el.style.transform = f < 1 ? 'translate3d(' + Math.round(sz0[0] * (1 - f) / 2) + 'px,0,0) scale(' + f + ')' : 'translate3d(0,0,0)';
      top2 = { wrap, sp };
      if (pair) {
        // Dos páginas: cambia primero la de la izquierda. Una última página suelta va centrada: se lleva a su sitio.
        wrap.className = 'halftop side';
        if (sp.slots.length === 1) sp.el.style.webkitTransform = sp.el.style.transform = 'translate3d(' + -Math.round(sp.slots[0].geo.cssW / 2) + 'px,0,0)';
        wrap.style.height = inner.style.height = sz0[1] + 'px';
        inner.style.width = sz0[0] + 'px';
        return;
      }
      const c = splitAt(cur, sp);
      wrap.style.height = c.y + 'px';
      inner.style.height = c.yb + 'px';
    }).catch(() => {
      // Si no se puede enseñar media, se pasa entera: un toque nunca se queda sin efecto.
      ready();
      if (t === token && half && !dead) { half = false; page = n; offset = 0; show(); }
    });
  }
  function dropHalf() {
    if (!top2) return;
    const t = top2;
    top2 = null;
    if (t.sp.el.parentNode) t.sp.el.parentNode.removeChild(t.sp.el);
    if (t.wrap.parentNode) t.wrap.parentNode.removeChild(t.wrap);
  }
  // Corte {y, yb} en px del escenario: y en la página actual, yb (≤ y) en la siguiente.
  function splitAt(a, b) {
    const sr = stage.getBoundingClientRect(), ca = a.slots[0] && a.slots[0].canvas, cb = b.slots[0] && b.slots[0].canvas;
    const ra = ca && ca.getBoundingClientRect(), mid0 = Math.round(sr.height / 2);
    if (!ra || !ra.height) return { y: mid0, yb: mid0 };
    let pa = null, pb = null;
    try { pa = profile(ca); pb = profile(cb); } catch (e) { return { y: mid0, yb: mid0 }; }
    const top = ra.top - sr.top, mid = top + ra.height / 2;
    const A = breaks(ca, pa, sr, 0.25, 0.8), B = breaks(cb, pb, sr, 0.06, 0.94);
    if (A.length) {
      let best = null;
      A.forEach((y) => {
        const yb = B.filter((v) => v <= y + 2).pop();
        const c = Math.abs(y - mid) / ra.height + (yb === undefined ? 0.4 : (y - yb) / ra.height * 0.7);
        if (!best || c < best.c) best = { y, yb: yb === undefined ? y : yb, c };
      });
      return { y: Math.round(best.y), yb: Math.round(best.yb) };
    }
    // Sin sistemas reconocibles: la franja más limpia a la vez en las dos páginas, cerca de la mitad.
    const H = Math.max(1, Math.round(sr.height)), ink = [[ca, pa], [cb, pb]].map((q) => toStage(q[0], q[1], sr, H));
    const lo = Math.round(top + ra.height * 0.3), hi = Math.round(top + ra.height * 0.7), band = Math.max(3, Math.round(ra.height * 0.012));
    let y = Math.round(mid), bc = Infinity;
    for (let k = Math.max(band, lo); k <= Math.min(H - band - 1, hi); k++) {
      let c = Math.abs(k - mid) / (hi - lo + 1) * 0.5;
      for (let j = k - band; j <= k + band; j++) c += ink[0][j] + ink[1][j];
      if (c < bc) { bc = c; y = k; }
    }
    return { y, yb: y };
  }
  // Tinta de cada fila de píxeles (0–1), mirando una copia estrecha: las líneas del pentagrama son horizontales y no se
  // pierden. dark: página invertida (fondo oscuro).
  function profile(c) {
    const W = c.width, H = c.height, w = 96, t = document.createElement('canvas');
    if (!W || !H) return { row: new Float32Array(0), dark: false };
    t.width = w; t.height = H;
    const x = t.getContext('2d');
    x.drawImage(c, 0, 0, w, H);
    const d = x.getImageData(0, 0, w, H).data, row = new Float32Array(H);
    freeCanvas(t);
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    const dark = sum / (d.length / 4) < 384;
    for (let y = 0; y < H; y++) {
      let k = 0;
      for (let i = y * w * 4, e = i + w * 4; i < e; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; if (dark ? v > 150 : v < 615) k++; }
      row[y] = k / w;
    }
    return { row, dark };
  }
  function toStage(c, p, sr, H) {
    const r = c.getBoundingClientRect(), out = new Float32Array(H), n = p.row.length;
    for (let Y = 0; Y < H && r.height; Y++) { const cy = Math.floor((Y + sr.top - r.top) / r.height * n); if (cy >= 0 && cy < n) out[Y] = p.row[cy]; }
    return out;
  }
  // Huecos entre sistemas (px del escenario) entre las fracciones lo y hi del alto: franjas en blanco que no cruza
  // ninguna línea por la izquierda. Entre dos pentagramas del mismo sistema siempre hay una (la llave o la barra de inicio).
  function breaks(c, p, sr, lo, hi) {
    const r = c.getBoundingClientRect(), H = p.row.length, W = c.width, out = [];
    if (!H || !r.height) return out;
    const ctx = c.getContext('2d'), minRun = Math.max(4, Math.round(H * 0.006)), cw = Math.max(1, Math.round(W * 0.35));
    let y = Math.floor(H * lo);
    while (y < H * hi) {
      if (p.row[y] > 0.035) { y++; continue; }
      let e = y;
      while (e + 1 < H && p.row[e + 1] <= 0.035) e++;
      if (e - y + 1 >= minRun && !crossed(ctx, p.dark, cw, y, e)) out.push(r.top - sr.top + ((y + e + 1) / 2) / H * r.height);
      y = e + 1;
    }
    return out;
  }
  // ¿Hay una línea oscura que baje sin cortarse de la fila y0 a la y1 (en el 35 % izquierdo)? Admite algo de inclinación.
  function crossed(ctx, dark, cw, y0, y1) {
    const d = ctx.getImageData(0, y0, cw, y1 - y0 + 1).data;
    let reach = null;
    for (let k = 0; k <= y1 - y0; k++) {
      const nx = new Uint8Array(cw);
      let any = false;
      for (let i = 0; i < cw; i++) {
        const j = (k * cw + i) * 4, v = d[j] + d[j + 1] + d[j + 2];
        if (!(dark ? v > 384 : v < 384)) continue;
        if (reach && !(reach[i] || (i && reach[i - 1]) || (i + 1 < cw && reach[i + 1]))) continue;
        nx[i] = 1; any = true;
      }
      if (!any) return false;
      reach = nx;
    }
    return true;
  }
  // La página que se deja no se tira si es de las de alrededor: volver a ella es inmediato.
  function keep(old) {
    if (old.el.parentNode) old.el.parentNode.removeChild(old.el);
    if (old.key !== shown.key && !cache[old.key] && windowKeys().indexOf(old.key) >= 0) { cache[old.key] = old; return; }
    dropSpread(old);
  }
  // lift: alto del panel del reproductor; la página se ve encima de él.
  let lift = 0;
  function overflow() { return shown && lib.prefs.fit === 'width' && shown.slots[0] ? Math.max(0, shown.slots[0].geo.cssH - (size()[1] - lift)) : 0; }
  function scroll() {
    if (!shown) return;
    const room = overflow(), sz0 = size(), sz = [sz0[0], sz0[1] - lift], hh = shown.slots[0] ? shown.slots[0].geo.cssH : 0;
    const f = !room && zoom <= 1.02 && hh > sz[1] ? sz[1] / hh : 1;
    const top = room ? 0 : Math.max(0, Math.floor((sz[1] - hh * f) / 2));
    shown.el.style.top = top + 'px';
    if (zoom <= 1.02) { zoom = 1; panX = panY = 0; } else {
      // Con zoom, la página no puede despegarse de los bordes; si cabe en alto, se centra.
      const base = top - offset, ch = zoom * hh;
      panX = Math.min(0, Math.max(sz[0] - zoom * sz[0], panX));
      panY = ch >= sz[1] ? Math.min(-base, Math.max(sz[1] - ch - base, panY)) : (sz[1] - ch) / 2 - base;
    }
    if (f < 1) { shown.el.style.webkitTransform = shown.el.style.transform = 'translate3d(' + Math.round(sz[0] * (1 - f) / 2) + 'px,0,0) scale(' + f + ')'; return; }
    shown.el.style.webkitTransform = shown.el.style.transform = 'translate3d(' + Math.round(panX) + 'px,' + Math.round(panY - offset) + 'px,0)' + (zoom > 1 ? ' scale(' + zoom + ')' : '');
  }
  // Se preparan en orden: la siguiente primero.
  function ahead() {
    if (crop || !pdf || drag) return;
    around().forEach((n) => { prepare(n).catch(() => null); });
    fillLater();
  }

  // --- barra de abajo: deslizar el dedo enseña la página (número y miniatura); al soltar, se va a ella.
  let drag = null, thumbT = 0, thumbs = {}, peekT = 0;
  // Al deslizar, la página grande también se ve si ya está dibujada (en memoria o guardada); si no, solo la miniatura.
  function peek(n) {
    if (!drag || drag.n !== n || n === page || !pdf) return;
    const go = () => { if (drag && drag.n === n && n !== page) { half = false; page = n; offset = 0; show(); } };
    if (cache[specKey(n)]) { go(); return; }
    if (!pagecache.enabled || crop) return;
    const d = doc(), sz = size(), k = step();
    pagecache.has(pagecache.key(d.blob, n, { w: sz[0] / k, h: sz[1], fit: lib.prefs.fit === 'width' ? 'width' : 'page', adj: adjust(d, n), max: 3300000 / k })).then((ok) => { if (ok) go(); });
  }
  function setKnob(n) { const f = pdf && pdf.pages > 1 ? (n - 1) / (pdf.pages - 1) : 0; knob.style.left = fill.style.width = (f * 100) + '%'; }
  function pageAtX(x) {
    const r = track.getBoundingClientRect(), f = Math.max(0, Math.min(1, (x - r.left) / (r.width || 1)));
    return Math.max(1, Math.min(pdf.pages, 1 + Math.round(f * (pdf.pages - 1))));
  }
  function dropThumbs() { Object.keys(thumbs).forEach((k) => freeCanvas(thumbs[k])); thumbs = {}; }
  function thumb(n) {
    if (!drag || drag.n !== n || !pdf) return;
    const box = bubble.firstChild;
    if (thumbs[n]) { clear(box).appendChild(thumbs[n]); return; }
    const d = doc(), adj = adjust(d, n), cur = pdf, sz = size(), k = step();
    const main = { w: sz[0] / k, h: sz[1], fit: lib.prefs.fit === 'width' ? 'width' : 'page', adj, max: 3300000 / k };
    const quick = pagecache.enabled ? pagecache.load(pagecache.key(d.blob, n, main)).then((rec) => rec && pagecache.toCanvas(rec)).catch(() => null) : Promise.resolve(null);
    quick.then((big) => {
      if (!big) return thumbPdf(n, d, adj, cur);
      const f = Math.min(150 / big.width, 200 / big.height), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(big.width * f)); c.height = Math.max(1, Math.round(big.height * f));
      c.getContext('2d', { alpha: false }).drawImage(big, 0, 0, c.width, c.height);
      freeCanvas(big);
      c.style.webkitFilter = c.style.filter = cssFilter(adj);
      if (pdf !== cur) { freeCanvas(c); return; }
      thumbs[n] = c;
      if (drag && drag.n === n) clear(bubble.firstChild).appendChild(c);
    });
  }
  function thumbPdf(n, d, adj, cur) {
    const box = bubble.firstChild;
    cur.render(n, { w: 150, h: 200, fit: 'page', adj, max: 120000 }, () => !dead && pdf === cur && !!drag && drag.n === n).then((r) => {
      if (!r) return;
      r.canvas.style.webkitFilter = r.canvas.style.filter = cssFilter(adj);
      if (pdf !== cur) { freeCanvas(r.canvas); return; }
      thumbs[n] = r.canvas;
      if (drag && drag.n === n) clear(box).appendChild(r.canvas);
    }, () => null);
  }
  function scrubTo(x) {
    const n = pageAtX(x);
    setKnob(n);
    const r = track.getBoundingClientRect(), vw = view.clientWidth || window.innerWidth;
    bubble.style.left = Math.max(100, Math.min(vw - 100, r.left + (r.width * (pdf.pages > 1 ? (n - 1) / (pdf.pages - 1) : 0)))) + 'px';
    if (drag.n === n) return;
    drag.n = n;
    bubble.lastChild.textContent = 'Página ' + n + ' de ' + pdf.pages;
    clear(bubble.firstChild);
    if (thumbs[n]) bubble.firstChild.appendChild(thumbs[n]);
    clearTimeout(thumbT);
    thumbT = setTimeout(() => thumb(n), 250);
    clearTimeout(peekT);
    peekT = setTimeout(() => peek(n), 90);
  }
  function startDrag(id, x) {
    if (!pdf || pdf.pages < 2) return;
    clearTimeout(barTimer);
    drag = { id, n: 0 };
    bubble.classList.remove('hidden');
    scrubTo(x);
  }
  function endDrag(cancel) {
    if (!drag) return;
    const n = drag.n;
    drag = null;
    clearTimeout(thumbT); clearTimeout(peekT);
    bubble.classList.add('hidden');
    if (!cancel && n && n !== page) { half = false; page = n; offset = 0; show(); } else { setKnob(page); ahead(); }
    hideBarLater(4000);
  }
  scrub.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); if (!drag) { const t = e.changedTouches[0]; startDrag(t.identifier, t.clientX); } }, { passive: false });
  scrub.addEventListener('touchmove', (e) => { e.preventDefault(); e.stopPropagation(); const t = drag && find(e.changedTouches, drag.id); if (t) scrubTo(t.clientX); }, { passive: false });
  scrub.addEventListener('touchend', (e) => { e.preventDefault(); e.stopPropagation(); if (drag && find(e.changedTouches, drag.id)) endDrag(); }, { passive: false });
  scrub.addEventListener('touchcancel', () => endDrag(true));
  scrub.addEventListener('mousedown', (e) => { if (e.button === 0) { e.preventDefault(); startDrag('m', e.clientX); } });

  // iOS 10 reinicia la app al volver a ella: se guarda la posición en cada cambio.
  let saved = '';
  function save() {
    const key = docId + page + index;
    if (key === saved || !doc()) return;
    saved = key;
    setPage(docId, page, pdf && pdf.pages).catch(oops);
    db.put('meta', 'session', { doc: docId, page, concert: o.concert || '', group: scope, index }).catch(() => null);
  }

  function go(d) {
    if (busy || !pdf || crop) return;
    // Media página: entre una página y la siguiente se pasa primero la mitad de arriba.
    if (halfOk() && zoom <= 1.02) {
      if (d > 0 && !half && page + step() <= pdf.pages) { hideBar(); dir = 1; half = true; label(); ahead(); attachHalf(); return; }
      if (d < 0 && half) { half = false; msg.textContent = ''; dropHalf(); label(); return; }
      if (d < 0 && !half && page > step()) { hideBar(); dir = -1; half = true; page -= step(); offset = 0; show(); return; }
    }
    half = false;
    const room = overflow(), hh = size()[1] * 0.88;
    if (d > 0 && offset < room - 2) { offset = Math.min(room, offset + hh); scroll(); return; }
    if (d < 0 && offset > 2) { offset = Math.max(0, offset - hh); scroll(); return; }
    const p = page + d * step();
    // En la última y en la primera página no se avisa: simplemente no pasa nada.
    if (p > pdf.pages) {
      if (many && index < o.list.length - 1) goWork(index + 1, 1);
      return;
    }
    if (p < 1 && page === 1) {
      if (many && index > 0) goWork(index - 1, -1);
      return;
    }
    hideBar();
    dir = d < 0 ? -1 : 1;
    page = Math.max(1, p);
    if (d < 0 && lib.prefs.fit === 'width') { wantEnd = true; offset = 0; } else offset = 0;
    show();
  }
  function goWork(i, at) {
    if (busy || dead) return;
    index = i; docId = o.list[i];
    load(at);
  }

  function load(at) {
    busy = true; token++; half = false; dropHalf();
    dropCache(); dropThumbs(); endDrag(true); clearTimeout(fillT); layers = [];
    const old = pdf, mine = docId;
    pdf = null;
    msg.textContent = 'Abriendo…';
    label();
    const d = doc();
    (old ? old.close() : Promise.resolve()).then(() => {
      if (!d) throw new Error('esta partitura ya no existe');
      if (!d.blob) throw new Error(__WEB__ ? 'falta el archivo. Vuelve a añadirla con «Añadir partituras»' : 'falta el PDF. Vuelve a importarlo desde el PC');
      return openStored(d);
    }).then((p) => {
      if (dead) { p.close(); return; }
      pdf = p; busy = false; offset = 0;
      pagecache.touch(d.blob);
      page = at === -1 ? p.pages : Math.max(1, Math.min(p.pages, at || d.page || 1));
      show();
      if (!bar.classList.contains('hidden')) hideBarLater();
    }).catch((e) => {
      busy = false;
      if (dead || mine !== docId) return;
      dropSpread(shown); shown = null;
      msg.textContent = 'No se puede abrir: ' + (e && e.name === 'PasswordException' ? 'el PDF tiene contraseña' : e && e.message || e);
      clearTimeout(barTimer);
      bar.classList.remove('hidden');
    });
  }

  // --- anotar
  function currentTool() {
    const t = tool.t;
    return t === 'pen' ? { t, c: COLORS[tool.pen], w: PEN[tool.pw] } : t === 'mark' ? { t, c: MARKS[tool.mark], w: MARK[tool.mw] }
      : t === 'text' ? { t, c: COLORS[tool.pen], w: TEXT[tool.tw] } : { t: 'erase', w: ERASE[tool.ew] };
  }
  function keepTool(p) {
    tool = Object.assign({}, tool, p);
    pref('pen', tool).catch(oops);
    buildTools();
  }
  function toggleAnnot() {
    annot = !annot;
    closePanel();
    bottom.classList.toggle('hidden', !annot);
    view.classList.toggle('annotating', annot);
    bar.classList.toggle('hidden', annot);
    if (!annot) hideBarLater();
    buildBar(); buildTools();
    fitStage();
    offset = 0;
    show(true);
  }
  let stageH = 0;
  function fitStage() {
    // La página se encoge para que la barra de lápices no tape los últimos pentagramas.
    stage.style.bottom = annot ? bottom.offsetHeight + 'px' : '0';
    stage.style.top = annot ? '20px' : '0';
    stageH = annot ? bottom.offsetHeight : 0;
  }
  let last = null;
  // Tras cada trazo solo cambian Deshacer y Rehacer: rehacer toda la barra se comía el toque en un color.
  let undoBtn = null, redoBtn = null;
  function refreshUndo() {
    if (!annot) return;
    if (!undoBtn || !undoBtn.parentNode) { buildTools(); return; }
    const a = active();
    undoBtn.disabled = !(a && a.undoList.length);
    redoBtn.disabled = !(a && a.redoList.length);
  }
  function active() { return last && layers.indexOf(last) >= 0 ? last : layers[0]; }
  function buildTools() {
    clear(bottom);
    if (!annot) return;
    const T = (t, text) => bottom.appendChild(h('button', { class: tool.t === t ? 'on' : '', click: () => keepTool({ t }) }, text));
    T('pen', 'Lápiz'); T('mark', 'Resaltar'); T('text', 'Texto'); T('erase', 'Goma');
    const isMark = tool.t === 'mark', cols = isMark ? MARKS : tool.t === 'erase' ? [] : COLORS, ci = isMark ? 'mark' : 'pen';
    if (cols.length) bottom.appendChild(h('span', { class: 'sep' }));
    cols.forEach((c, i) => {
      const dot = h('i', null);
      dot.style.background = c;
      bottom.appendChild(h('button', { class: 'dot' + (tool[ci] === i ? ' on' : ''), 'aria-label': 'Color ' + (i + 1), click: () => keepTool({ [ci]: i }) }, dot));
    });
    const wk = { pen: 'pw', mark: 'mw', text: 'tw', erase: 'ew' }[tool.t], ws = { pen: PEN, mark: MARK, text: TEXT, erase: ERASE }[tool.t];
    bottom.appendChild(h('span', { class: 'sep' }));
    ws.forEach((w, i) => {
      const d = h('i', null), px = tool.t === 'text' ? 0 : Math.min(26, 4 + i * (tool.t === 'pen' ? 5 : 8));
      if (tool.t === 'text') { d.className = 'letter'; d.textContent = 'A'; d.style.fontSize = (13 + i * 6) + 'px'; } else { d.style.width = d.style.height = px + 'px'; d.style.background = '#1c2b3a'; }
      bottom.appendChild(h('button', { class: 'dot' + (tool[wk] === i ? ' on' : ''), 'aria-label': 'Tamaño ' + (i + 1), click: () => keepTool({ [wk]: i }) }, d));
    });
    bottom.appendChild(h('span', { class: 'sep' }));
    const a = active(), B = (text, ok, fn) => bottom.appendChild(h('button', { disabled: !ok, click: fn }, text));
    undoBtn = B('↶ Deshacer', a && a.undoList.length, () => active().undo());
    redoBtn = B('↷ Rehacer', a && a.redoList.length, () => active().redo());
    // «Enlazar un lápiz» está en Opciones: aquí solo lo que se usa al escribir.
    bottom.appendChild(h('button', { 'aria-label': 'Página anterior', click: () => go(-1) }, '◀'));
    bottom.appendChild(h('button', { 'aria-label': 'Página siguiente', click: () => go(1) }, '▶'));
    bottom.appendChild(h('button', { class: 'main', click: toggleAnnot }, '✓ Listo'));
    if (stageH && bottom.offsetHeight > stageH) { fitStage(); show(true); }
  }

  // --- ajustes de escaneo
  function openAdjust() {
    if (panel) { closePanel(); return; }
    if (!shown) return;
    if (annot) toggleAnnot();
    if (half) { half = false; dropHalf(); label(); }
    view.classList.add('haspanel');
    panel = adjustPanel(view, {
      doc, page: () => page, slot: () => (shown ? shown.slots[0] : null), night: () => lib.prefs.night,
      save: (adj) => change('docs', docId, { adj }),
      preview: (adj, all) => { if (shown) shown.slots.forEach((s, i) => { const own = doc().adj && doc().adj.pages && doc().adj.pages[s.n]; if (!i || (all && !own)) filter(s, adj); }); },
      redraw: () => show(true),
      crop: (on) => { crop = on; bar.classList.toggle('hidden', on); show(true); },
      close: closePanel,
    });
  }
  // --- escuchar: lee las notas del PDF y las hace sonar
  function openPlayer() {
    if (panel) closePanel();
    if (!pdf) return;
    if (annot) toggleAnnot();
    if (half) { half = false; dropHalf(); label(); }
    view.classList.add('haspanel');
    panel = playerPanel(view, {
      pdf: () => pdf, doc,
      // Pasar página mientras suena: solo si la página que toca no está ya a la vista.
      goPage: (n) => { if (half) { half = false; dropHalf(); label(); } if (dead || !pdf || n < 1 || n > pdf.pages || (n >= page && n < page + step())) return; page = n; offset = 0; show(); },
      marks: (m) => { marks = m; drawMarks(); },
      pick: (fn) => { pickFn = fn; view.classList.toggle('picking', !!fn); },
      resized: (hgt) => { if (Math.abs(hgt - lift) > 2) { lift = hgt; offset = Math.min(offset, overflow()); scroll(); } },
      close: closePanel,
    });
    // Mientras se escucha, la barra de arriba solo estorba (tapa el principio de la página que se sigue): fuera. Al
    // cerrar el reproductor vuelve.
    clearTimeout(barTimer);
    bar.classList.add('hidden');
  }
  // --- dar los tonos: la nota de entrada de cada voz, marcada en la partitura.
  function openTones() {
    if (panel) closePanel();
    if (!pdf) return;
    if (annot) toggleAnnot();
    if (half) { half = false; dropHalf(); label(); }
    view.classList.add('haspanel');
    panel = tonesPanel(view, {
      pdf: () => pdf, doc,
      goPage: (n) => { if (dead || !pdf || n < 1 || n > pdf.pages || (n >= page && n < page + step())) return; page = n; offset = 0; show(); },
      marks: (m) => { marks = m; drawMarks(); },
      resized: (hgt) => { if (Math.abs(hgt - lift) > 2) { lift = hgt; offset = Math.min(offset, overflow()); scroll(); } },
      close: closePanel,
    });
    clearTimeout(barTimer);
    bar.classList.add('hidden');
  }
  // --- afinador: escucha el micrófono. Como el reproductor, la página se ve encima del panel.
  function openTuner() {
    if (panel) closePanel();
    if (annot) toggleAnnot();
    if (half) { half = false; dropHalf(); label(); }
    view.classList.add('haspanel');
    panel = tunerPanel(view, {
      resized: (hgt) => { if (Math.abs(hgt - lift) > 2) { lift = hgt; offset = Math.min(offset, overflow()); scroll(); } },
      close: closePanel,
    });
    clearTimeout(barTimer);
    bar.classList.add('hidden');
  }
  function closePanel() {
    if (!panel) return;
    const p = panel;
    panel = null;
    view.classList.remove('haspanel', 'picking');
    p.destroy();
    marks = null; pickFn = null; drawMarks();
    if (lift) { lift = 0; offset = Math.min(offset, overflow()); scroll(); }
    if (crop) { crop = false; show(true); }
    bar.classList.remove('hidden');
    hideBarLater();
  }

  // --- toques. Un único recorrido: toque = página; arrastre horizontal = página; vertical = desplazar.
  let g = null, lastTouch = 0;
  function layerAt(e) {
    let el = e.target;
    while (el && el !== stage) {
      for (let i = 0; i < layers.length; i++) if (layers[i].slot.el === el) return layers[i];
      el = el.parentNode;
    }
    return null;
  }
  function down(e, id, draws) {
    if (crop) return;
    g = { id, x: e.clientX, y: e.clientY, off: offset, px: panX, py: panY, layer: null, far: false, scrolled: false };
    if (annot && draws) {
      const l = layerAt(e);
      if (l) { g.layer = l; last = l; l.start(e); }
    }
  }
  function moveTo(e) {
    if (!g) return;
    if (g.layer) { g.layer.move(e); return; }
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    // El dedo tiembla al pulsar: hasta 40 px sigue siendo un toque.
    if (Math.abs(dx) > 40 || Math.abs(dy) > 40) g.far = true;
    // Con zoom, arrastrar mueve la página en vez de pasarla.
    if (zoom > 1) { if (Math.abs(dx) > 10 || Math.abs(dy) > 10) g.scrolled = true; panX = g.px + dx; panY = g.py + dy; scroll(); return; }
    if (overflow() && Math.abs(dy) > 8) { offset = Math.max(0, Math.min(overflow(), g.off - dy)); g.scrolled = true; scroll(); }
  }
  function up(e) {
    const s = g;
    g = null;
    if (!s) return;
    if (s.layer) { s.layer.end(); return; }
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (s.scrolled) return;
    if (pickFn && !s.far) { pickAt(e.clientX, e.clientY); return; }
    if (s.far) { if (!annot && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) go(dx < 0 ? 1 : -1); return; }
    // Al anotar, el dedo solo pasa página si está reconocido un Apple Pencil.
    if (annot && lib.prefs.hand !== 'stylus') return;
    const x = e.clientX / (view.clientWidth || 1);
    if (x < 1 / 3) go(-1);
    else if (x > 2 / 3) go(1);
    else if (!annot && !panel) {
      if (!bar.classList.toggle('hidden')) hideBarLater();
      count.classList.toggle('hidden', false);
    }
  }
  function abort() { if (g && g.layer) g.layer.cancel(); g = null; }

  // --- zoom con dos dedos (de 1 a 4 veces), alrededor del punto entre los dedos.
  const dist = (a, b) => Math.sqrt(Math.pow(a.clientX - b.clientX, 2) + Math.pow(a.clientY - b.clientY, 2));
  function startPinch(l) {
    abort();
    const r = stage.getBoundingClientRect();
    pinch = { d: Math.max(10, dist(l[0], l[1])), mx: (l[0].clientX + l[1].clientX) / 2 - r.left, my: (l[0].clientY + l[1].clientY) / 2 - r.top, z: zoom, px: panX, py: panY };
  }
  function movePinch(l) {
    if (!shown) return;
    const r = stage.getBoundingClientRect(), base = (parseFloat(shown.el.style.top) || 0) - offset;
    const z = Math.max(1, Math.min(4, pinch.z * dist(l[0], l[1]) / pinch.d));
    const mx = (l[0].clientX + l[1].clientX) / 2 - r.left, my = (l[0].clientY + l[1].clientY) / 2 - r.top;
    // El punto de la partitura que estaba entre los dedos sigue entre los dedos.
    panX = mx - z * (pinch.mx - pinch.px) / pinch.z;
    panY = my - base - z * (pinch.my - base - pinch.py) / pinch.z;
    zoom = z;
    scroll();
  }
  const find = (l, id) => { for (let i = 0; i < l.length; i++) if (l[i].identifier === id) return l[i]; return null; };
  stage.addEventListener('touchstart', (e) => {
    e.preventDefault();
    lastTouch = Date.now();
    if (document.activeElement && document.activeElement.blur && document.activeElement !== document.body) document.activeElement.blur();
    // Tras un zoom no se hace nada hasta levantar todos los dedos.
    if (pinch) return;
    // iOS puede perder el final de un toque (gestos del sistema): no debe bloquear el lector.
    if (g && g.id !== 'm' && !find(e.touches, g.id)) abort();
    const t = e.changedTouches[0], pen = penTouch(t, lib.prefs);
    // Dos dedos: zoom. Con un lápiz enlazado, el lápiz que llega con la mano apoyada sigue escribiendo.
    if (e.touches.length >= 2 && !crop && shown && !half && !(annot && pen && lib.prefs.hand !== 'finger')) { startPinch(e.touches); return; }
    if (g) {
      // Con Apple Pencil, la mano apoyada antes no impide escribir.
      if (annot && pen && !g.layer && lib.prefs.hand !== 'finger') { down(t, t.identifier, true); return; }
      if (!annot) abort();
      return;
    }
    down(t, t.identifier, pen);
  }, { passive: false });
  stage.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (pinch) { if (e.touches.length >= 2) movePinch(e.touches); return; }
    const t = g && find(e.changedTouches, g.id);
    if (t) moveTo(t);
  }, { passive: false });
  stage.addEventListener('touchend', (e) => {
    e.preventDefault();
    lastTouch = Date.now();
    if (pinch) { if (!e.touches.length) pinch = null; return; }
    const t = g && find(e.changedTouches, g.id);
    if (t) up(t);
  }, { passive: false });
  stage.addEventListener('touchcancel', (e) => { if (pinch && !e.touches.length) pinch = null; if (g && find(e.changedTouches, g.id)) abort(); });
  stage.addEventListener('mousedown', (e) => { if (e.button === 0 && Date.now() - lastTouch > 800) { down(e, 'm', true); e.preventDefault(); } });
  const mm = (e) => { if (g && g.id === 'm') moveTo(e); if (drag && drag.id === 'm') scrubTo(e.clientX); }, mu = (e) => { if (g && g.id === 'm') up(e); if (drag && drag.id === 'm') endDrag(); };
  document.addEventListener('mousemove', mm);
  document.addEventListener('mouseup', mu);

  // --- pedal. iOS 10 nombra algunas teclas como UIKeyInput…
  const FWD = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Spacebar', 'Right', 'Down', 'UIKeyInputRightArrow', 'UIKeyInputDownArrow', 'UIKeyInputPageDown'];
  const BACK = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Left', 'Up', 'UIKeyInputLeftArrow', 'UIKeyInputUpArrow', 'UIKeyInputPageUp'];
  function onKey(e) {
    if (modalOpen() || (e.target && /INPUT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range')) return;
    const k = e.key || '', c = e.keyCode, f = FWD.indexOf(k) >= 0 || [39, 40, 34, 32].indexOf(c) >= 0, b = BACK.indexOf(k) >= 0 || [37, 38, 33].indexOf(c) >= 0;
    if (!f && !b) return;
    e.preventDefault();
    const t = Date.now();
    if (e.repeat || t - navTimer < 150) return;
    navTimer = t;
    go(f ? 1 : -1);
  }
  let timer = 0;
  function onResize() {
    clearTimeout(timer);
    timer = setTimeout(() => { zoom = 1; panX = panY = 0; pinch = null; if (annot) fitStage(); if (shown && specKey(page) !== shown.key) { abort(); offset = 0; show(true); } else scroll(); }, 250);
  }

  function exit() {
    if (dead) return;
    closePanel();
    dead = true; token++;
    clearTimeout(timer); clearTimeout(barTimer); clearTimeout(thumbT); clearTimeout(fillT);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('mousemove', mm);
    document.removeEventListener('mouseup', mu);
    window.removeEventListener('resize', onResize);
    dropSpread(shown); dropCache(); dropThumbs();
    shown = null;
    db.del('meta', 'session').catch(() => null);
    if (pdf) pdf.close();
    o.onExit();
  }

  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  buildBar();
  if (o.concert) { bar.classList.add('hidden'); view.classList.add('concert'); }
  showHint();
  load(o.page || (o.concert ? 1 : 0));
}
