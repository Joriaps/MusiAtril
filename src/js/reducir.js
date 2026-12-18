// «Reducir tamaño» en la biblioteca: una partitura (con vista previa antes / después) o todas las escaneadas de golpe.
import { h, mb as mb0 } from './util.js';
import { list, change } from './lib.js';
import { openStored, openData } from './engine.js';
import { reducePdf } from './reduce.js';
import { replacePdf } from './importer.js';
import { modal, progreso, confirmar, toast, oops } from './ui.js';

// Lo que ocupe menos de 0,1 MB, en KB (si no, saldría «0,0 MB»).
const mb = (b) => (b < 104858 ? Math.max(1, Math.round(b / 1024)) + ' KB' : mb0(b));
const WORTH = 0.75; // si no baja al menos una cuarta parte, no merece la pena
const OPS = () => window.pdfjsLib.OPS;
const ORIGINAL = __WEB__ ? 'El original sigue donde lo tuvieras (Archivos, Drive…).' : 'El original sigue en el PC.';

// Abre la guardada y la reduce. → {doc (abierto: hay que cerrarlo), r: {data, pages}}
function squeeze(d, onPage, stopped) {
  return openStored(d).then((doc) => Promise.race([reducePdf(doc.pdf, OPS(), onPage, stopped, d.size * WORTH), doc.failed])
    .then((r) => ({ doc, r }), (e) => { doc.close(); throw e; }));
}

const why = (e) => (e.skip === 'no es una partitura escaneada' || e.skip === 'tiene texto o dibujos'
  ? 'Esta partitura no es un escaneo (está hecha con un programa de música o lleva texto y dibujos): ya ocupa poco y pasarla a imagen la empeoraría.'
  : 'No se puede reducir: ' + (e.skip || e.message) + (e.page ? ' (página ' + e.page + ').' : '.'));

// Franja de una página (del 6 % al 28 % de alto) a lo ancho de la ventana, para comparar.
function strip(pdf, n, cssW) {
  return pdf.getPage(n).then((pg) => {
    const v1 = pg.getViewport({ scale: 1 }), k = Math.min(window.devicePixelRatio || 1, 2), vp = pg.getViewport({ scale: cssW * k / v1.width });
    const top = Math.round(vp.height * 0.06), H = Math.max(1, Math.round(vp.height * 0.22));
    const cv = h('canvas', { class: 'bwstrip' });
    cv.width = Math.max(1, Math.round(vp.width)); cv.height = H;
    cv.style.width = cssW + 'px'; cv.style.height = Math.round(H / k) + 'px';
    const ctx = cv.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    return pg.render({ canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, 0, -top], renderInteractiveForms: false }).promise
      .then(() => { try { pg.cleanup(); } catch (e) { /* aún en uso */ } return cv; });
  });
}

export function reduceOne(d, done) {
  let stop = false;
  const ui = progreso('Reducir tamaño', () => { stop = true; });
  ui.set(0, 'Preparando…');
  squeeze(d, (i, n) => ui.set((i - 1) / n, 'Pasando a blanco y negro: página ' + i + ' de ' + n), () => stop).then((x) => {
    ui.close();
    if (x.r.data.length > d.size * WORTH) {
      x.doc.close();
      modal(d.name, h('p', { text: 'Ya ocupa poco (' + mb(d.size) + '; en blanco y negro serían ' + mb(x.r.data.length) + '): no merece la pena reducirla.' }), [{ text: 'Entendido', class: 'main', fn: () => null }]);
      return null;
    }
    return openData(x.r.data.slice().buffer).then((nd) => preview(d, x.doc, nd, x.r, done), (e) => { x.doc.close(); throw e; });
  }).catch((e) => {
    ui.close();
    if (e.cancelled) return;
    if (e.small) modal(d.name, h('p', { text: 'Ya viene bien comprimida (' + mb(d.size) + '): en blanco y negro no ocuparía menos.' }), [{ text: 'Entendido', class: 'main', fn: () => null }]);
    else if (e.skip) modal(d.name, h('p', { text: why(e) }), [{ text: 'Entendido', class: 'main', fn: () => null }]);
    else oops(e);
  });
}

function preview(d, before, after, r, done) {
  const cssW = Math.max(200, Math.min(560, window.innerWidth * 0.9 - 50));
  const boxA = h('div', { class: 'bwbox' }), boxB = h('div', { class: 'bwbox' }), pageNo = h('span', { class: 'grow sub' });
  let page = 1, busy = false;
  const show = () => {
    if (busy) return;
    busy = true;
    pageNo.textContent = 'Página ' + page + ' de ' + r.pages;
    Promise.all([strip(before.pdf, page, cssW), strip(after.pdf, page, cssW)]).then((c) => {
      [boxA, boxB].forEach((b, i) => { const old = b.firstChild; if (old) { old.width = old.height = 0; b.removeChild(old); } b.appendChild(c[i]); });
    }).catch(oops).then(() => { busy = false; });
  };
  const go = (k) => { if (page + k >= 1 && page + k <= r.pages) { page += k; show(); } };
  const saved = Math.round((1 - r.data.length / d.size) * 100);
  const body = h('div', null,
    h('p', { text: 'Ahora ocupa ' + mb(d.size) + '; en blanco y negro, ' + mb(r.data.length) + ' (' + saved + ' % menos).' }),
    h('p', { class: 'sub', text: 'Así se ve ahora:' }), boxA,
    h('p', { class: 'sub', text: 'Así se verá en blanco y negro:' }), boxB,
    h('div', { class: 'tools' }, h('button', { click: () => go(-1) }, '‹ Anterior'), pageNo, h('button', { click: () => go(1) }, 'Siguiente ›')),
    h('p', { class: 'sub', text: 'Se sustituye el PDF guardado en el iPad. Anotaciones, ajustes y lo leído para escuchar se conservan. ' + ORIGINAL }));
  const end = () => { before.close(); after.close(); };
  modal('Reducir «' + d.name + '»', body, [
    { text: 'Cancelar', fn: end },
    { text: 'Reducir', class: 'main', fn: () => { end(); replacePdf(d, r.data).then((n) => { toast('Reducida: de ' + mb(d.size) + ' a ' + mb(n.size) + '.'); done(); }, oops); } },
  ], end);
  show();
}

// Candidatas para «Reducir las escaneadas»: con PDF, sin reducir y sin haber visto ya que no son escaneos.
export function candidates() { return list('docs').filter((d) => d.blob && !d.bw && !d.nobw); }

export function reduceAll(done) {
  const l = candidates();
  if (!l.length) { toast('No queda ninguna partitura por reducir.'); return; }
  confirmar('Reducir las escaneadas',
    'Se pasan a blanco y negro las partituras escaneadas (las digitales no se tocan) y se sustituye el PDF guardado en el iPad. Anotaciones y ajustes se conservan. ' +
    (__WEB__ ? 'Los originales siguen donde los tuvieras (Archivos, Drive…).' : 'Si quieres guardar los originales, haz antes una copia completa al PC.') +
    ' Para ver antes cómo queda una, usa «Más › Reducir tamaño» en esa partitura.', 'Reducir ' + l.length).then((y) => { if (y) run(l, done); }).catch(oops);
}

function run(l, done) {
  let stop = false, before = 0, after = 0, good = 0, no = 0, small = 0;
  const ui = progreso('Reduciendo', () => { stop = true; });
  const one = (d, k) => squeeze(d, (i, n) => ui.set((k + (i - 1) / n) / l.length, (k + 1) + ' de ' + l.length + ' · ' + d.name + ' · página ' + i + ' de ' + n), () => stop).then((x) => {
    x.doc.close();
    if (x.r.data.length > d.size * WORTH) { small++; return change('docs', d.id, { nobw: 1 }); }
    return replacePdf(d, x.r.data).then((n) => { good++; before += d.size; after += n.size; });
  }, (e) => {
    if (e.cancelled) { stop = true; return null; }
    if (e.small) { small++; return change('docs', d.id, { nobw: 1 }); }
    if (e.skip) { no++; return change('docs', d.id, { nobw: 1 }); }
    if (e.quota) throw e;
    ui.log('✗ ' + d.name + ': ' + e.message);
    return null;
  });
  l.reduce((p, d, k) => p.then(() => (stop ? null : one(d, k))), Promise.resolve()).then(() => null, (e) => e).then((e) => {
    ui.close();
    done();
    const t = [good ? good + (good === 1 ? ' reducida' : ' reducidas') + ': de ' + mb(before) + ' a ' + mb(after) + '.' : 'No se ha reducido ninguna.'];
    if (no) t.push(no === 1 ? '1 no es escaneada (ya ocupa poco).' : no + ' no son escaneadas (ya ocupan poco).');
    if (small) t.push(small === 1 ? '1 ya estaba bien comprimida.' : small + ' ya estaban bien comprimidas.');
    if (stop) t.push('Cancelado: puedes seguir otro día, empezará por las que faltan.');
    if (e) t.push(e.message);
    modal('Reducir las escaneadas', h('div', null, ...t.map((s) => h('p', { text: s }))), [{ text: 'Entendido', class: 'main', fn: () => null }]);
  });
}
