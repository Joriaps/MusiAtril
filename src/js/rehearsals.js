// Ensayos: una carpeta por coral o grupo. Como los conciertos, solo guardan identificadores, así que
// la misma partitura puede estar en varios ensayos. Cada ensayo tiene sus propias anotaciones.
import { h, clear } from './util.js';
import { lib, list, create, change, removeGroup, copyNotes, byName } from './lib.js';
import * as db from './db.js';
import { confirmar, acciones, elegir, toast, oops, modal } from './ui.js';
import { openReader } from './reader.js';
import { newConcert, sortable, picker } from './concerts.js';

// Datos del ensayo: todos opcionales salvo el nombre, más los que añada el usuario.
const DATA = [['when', 'Día y hora de ensayo'], ['place', 'Lugar'], ['director', 'Director o directora'], ['voice', 'Mi voz o cuerda'], ['desc', 'Notas']];
const count = (n) => n + (n === 1 ? ' obra' : ' obras');
const lines = (g) => DATA.filter(([k]) => g[k]).map(([k, t]) => t + ': ' + g[k]).concat((g.extra || []).filter((e) => e.k || e.v).map((e) => (e.k ? e.k + ': ' : '') + e.v));

// Formulario del ensayo. Resuelve con los datos o null si se cancela.
function form(title, g, yes) {
  return new Promise((ok) => {
    const input = (v, max, hint) => { const i = h('input', { type: 'text', maxlength: String(max), autocomplete: 'off', placeholder: hint || '' }); i.value = v || ''; return i; };
    const name = input(g.name, 120, 'Por ejemplo, el nombre de la coral'), ins = {};
    const box = h('div', null, h('label', { class: 'field' }, h('span', { text: 'Nombre' }), name));
    DATA.forEach(([k, t]) => { ins[k] = input(g[k], 500); box.appendChild(h('label', { class: 'field' }, h('span', { text: t + ' (opcional)' }), ins[k])); });
    const extras = h('div', null), rows = [];
    const addRow = (e) => {
      const k = input(e.k, 60, 'Dato (p. ej. Teléfono)'), v = input(e.v, 500, 'Valor'), row = h('div', { class: 'tools extra' }, k, v);
      row.appendChild(h('button', { class: 'flat', 'aria-label': 'Quitar este dato', click: () => { extras.removeChild(row); rows.splice(rows.indexOf(r), 1); } }, '✕'));
      const r = { k, v };
      rows.push(r);
      extras.appendChild(row);
    };
    (g.extra || []).forEach(addRow);
    box.appendChild(extras);
    box.appendChild(h('button', { click: () => { if (rows.length < 30) addRow({}); } }, '＋ Añadir otro dato'));
    modal(title, box, [{ text: 'Cancelar', fn: () => ok(null) }, {
      text: yes, class: 'main', fn: () => {
        const o = { name: name.value.trim() };
        if (!o.name) { toast('Escribe un nombre.'); name.focus(); return false; }
        DATA.forEach(([k]) => { o[k] = ins[k].value.trim(); });
        o.extra = rows.map((r) => ({ k: r.k.value.trim(), v: r.v.value.trim() })).filter((e) => e.k || e.v);
        ok(o);
        return true;
      },
    }], () => ok(null));
  });
}

export function newGroup(items, done) {
  form('Ensayo nuevo', {}, 'Crear').then((r) => {
    if (!r) return null;
    return create('groups', Object.assign(r, { items: items || [] })).then((g) => { toast('Ensayo «' + g.name + '» creado.'); done(g); });
  }).catch(oops);
}
function edit(g, done) {
  form('Datos del ensayo', g, 'Guardar').then((r) => (r ? change('groups', g.id, r).then(done) : null)).catch(oops);
}

export function groupsTab(body, root, home) {
  const rows = h('div', { class: 'rows scroll fillrows' });
  body.appendChild(h('div', { class: 'tools' }, h('button', { class: 'main', click: () => newGroup([], (g) => detail(root, g.id, home)) }, '＋ Ensayo nuevo')));
  body.appendChild(rows);
  list('groups').sort(byName).forEach((g) => {
    rows.appendChild(h('div', { class: 'item' }, h('span', { class: 'ico', text: '📂' }),
      h('span', { class: 'grow tapable', click: () => detail(root, g.id, home) }, h('b', { text: g.name }), h('small', { text: [g.when, g.place, count(g.items.filter((i) => lib.docs[i]).length)].filter(Boolean).join(' · ') })),
      h('button', { class: 'more', 'aria-label': 'Opciones del ensayo', click: () => menu(g, root, home) }, 'Más')));
  });
  if (!rows.firstChild) rows.appendChild(h('p', { class: 'empty', text: 'Todavía no hay ensayos. Crea uno por cada coral o grupo. Una misma partitura puede estar en varios ensayos, y lo que anotes dentro de un ensayo queda solo en ese ensayo.' }));
}

export function playGroup(root, id, index, page, home) {
  const g = lib.groups[id], items = g ? g.items.filter((i) => lib.docs[i]) : [];
  if (!items.length) { home(); return; }
  openReader(root, { list: items, index: Math.min(index, items.length - 1), page, group: id, onExit: home });
}

function menu(g, root, home) {
  acciones(g.name, [
    { text: 'Abrir', fn: () => detail(root, g.id, home) },
    { text: 'Cambiar nombre y datos', fn: () => edit(g, home) },
    { text: 'Crear un concierto con sus obras', fn: () => newConcert(g.items.filter((i) => lib.docs[i]), g.name, () => toast('Lo tienes en «Conciertos».')) },
    { text: 'Borrar ensayo', danger: true, fn: () => confirmar('Borrar ensayo', 'Se borra «' + g.name + '» con las anotaciones hechas dentro de este ensayo. Las partituras no se borran.', 'Borrar', true).then((y) => (y ? removeGroup(g.id).then(home) : null)).catch(oops) },
  ]);
}

// Trae a este ensayo las anotaciones de la misma partitura en otro ensayo o en «Partituras».
function copyFrom(g, d, done) {
  const others = list('groups').filter((x) => x.id !== g.id && x.items.indexOf(d.id) >= 0).sort(byName);
  const opts = others.map((x) => ({ v: x.id, text: 'Del ensayo «' + x.name + '»' })).concat([{ v: '-', text: 'De «Partituras» (sin ensayo)' }]);
  elegir('Copiar anotaciones de «' + d.name + '»', opts).then((v) => {
    if (v === undefined) return null;
    const from = v === '-' ? '' : v;
    return hasNotes(d.id, g.id).then((has) => (has
      ? elegir('Este ensayo ya tiene anotaciones en esta partitura', [{ v: 'add', text: 'Añadirlas a las que ya hay' }, { v: 'rep', text: 'Sustituir las que hay' }])
      : 'add')).then((mode) => {
      if (!mode) return null;
      return copyNotes(d.id, from, g.id, mode === 'rep').then((n) => { toast(n ? 'Anotaciones copiadas en ' + n + (n === 1 ? ' página.' : ' páginas.') : 'Allí no había anotaciones que copiar.'); done(); });
    });
  }).catch(oops);
}
function hasNotes(docId, gid) {
  return db.tx(['notes'], 'readonly', (s, set) => {
    let n = 0;
    db.each(s.notes, db.prefix(docId + '/' + gid), () => { n++; }, () => set(n > 0));
  });
}

function detail(root, id, home) {
  const g = lib.groups[id];
  if (!g) { home(); return; }
  const rows = h('div', { class: 'rows scroll fillrows' }), again = () => detail(root, id, home), info = lines(g);
  clear(root).appendChild(h('div', { class: 'screen col' },
    h('div', { class: 'head' }, h('button', { click: home }, '‹ Ensayos'), h('h1', { class: 'grow', text: g.name })),
    info.length ? h('div', { class: 'sub' }, ...info.map((t) => h('div', { text: t }))) : h('p', { class: 'sub', text: 'Lo que anotes aquí solo se ve en este ensayo.' }),
    h('div', { class: 'tools' }, h('button', { class: 'main', click: () => picker('groups', id, again) }, 'Añadir obras'), h('button', { click: () => edit(g, again) }, 'Cambiar nombre y datos')), rows));
  g.items.forEach((docId, i) => {
    const d = lib.docs[docId], grip = h('span', { class: 'grip', text: '≡' });
    const quitar = () => confirmar('Quitar del ensayo', '«' + (d ? d.name : 'Partitura borrada') + '» sale de este ensayo y se borran las anotaciones hechas en él. La partitura no se borra.', 'Quitar')
      .then((y) => (y ? change('groups', id, { items: g.items.filter((x, j) => j !== i) }).then(() => dropNotes(docId, id)).then(again) : null)).catch(oops);
    const open = () => playGroup(root, id, g.items.slice(0, i).filter((x) => lib.docs[x]).length, 0, again);
    const more = () => acciones(d ? d.name : 'Partitura borrada', [
      d ? { text: 'Abrir', fn: open } : null,
      d ? { text: 'Copiar anotaciones de otro ensayo', fn: () => copyFrom(g, d, again) } : null,
      { text: 'Quitar del ensayo', danger: true, fn: quitar },
    ]);
    const row = h('div', { class: 'item' }, grip, h('span', { class: 'num', text: String(i + 1) }),
      h('span', { class: 'grow tapable', click: () => { if (d) open(); } }, h('b', { text: d ? d.name : 'Partitura borrada' }), h('small', { text: d ? d.composer || '' : '' })),
      h('button', { class: 'more', disabled: !d, click: open }, 'Abrir'),
      h('button', { class: 'more', 'aria-label': 'Opciones de la obra', click: more }, 'Más'));
    sortable(grip, row, rows, i, g.items.length, (to) => {
      const l = g.items.slice();
      l.splice(to, 0, l.splice(i, 1)[0]);
      change('groups', id, { items: l }).then(again, oops);
    });
    rows.appendChild(row);
  });
  if (g.items.length > 1) rows.appendChild(h('p', { class: 'empty', text: 'Arrastra por ≡ para cambiar el orden.' }));
  if (!g.items.length) rows.appendChild(h('p', { class: 'empty', text: 'Añade las obras que ensayáis en esta coral.' }));
}
// Al quitar una obra del ensayo, sus anotaciones de ese ensayo ya no sirven a nadie.
function dropNotes(docId, gid) {
  return db.tx(['notes'], 'readwrite', (s) => { s.notes.delete(db.prefix(docId + '/' + gid)); });
}
