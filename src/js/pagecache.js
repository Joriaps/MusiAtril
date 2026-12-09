// Páginas ya dibujadas, guardadas como imagen JPEG (solo en la versión web: el iPad de iOS 10 no tiene
// memoria ni canvas.toBlob). En las escaneadas enormes (p. ej. 215 páginas de 60 Mpx en JBIG2) dibujar
// una página cuesta segundos; guardada, sale al momento. Base de datos aparte: no entra en las copias.
const NAME = 'atril-paginas', LIMIT = 250 * 1048576; // si se pasa, se borran las obras usadas hace más tiempo
let opening = null;

export const enabled = typeof __WEB__ !== 'undefined' && __WEB__ && typeof indexedDB !== 'undefined' &&
  typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype['to' + 'Blob'] === 'function';

function open() {
  if (opening) return opening;
  opening = new Promise((ok, ko) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { const db = r.result; db.createObjectStore('p'); db.createObjectStore('obras'); };
    r.onerror = () => { opening = null; ko(r.error); };
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => db.close(); db.onclose = () => { opening = null; }; ok(db); };
  });
  return opening;
}
function tx(mode, fn) {
  return open().then((db) => new Promise((ok, ko) => {
    let out; const t = db.transaction(['p', 'obras'], mode);
    t.oncomplete = () => ok(out); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error);
    fn(t.objectStore('p'), t.objectStore('obras'), (v) => { out = v; });
  }));
}

// Clave de una página tal como se ve: archivo, página, tamaño, ajuste, imagen (brillo, recorte…) y densidad.
export function key(blob, n, spec) {
  return blob + '/' + n + '/' + [Math.round(spec.w), Math.round(spec.h), spec.fit, Math.round(spec.max || 0), window.devicePixelRatio || 1, JSON.stringify(spec.adj)].join('|');
}
// → {img: Blob, W, H} o null
export function load(k) {
  if (!enabled) return Promise.resolve(null);
  return tx('readonly', (p, o, set) => { const r = p.get(k); r.onsuccess = () => set(r.result || null); }).catch(() => null);
}
export function has(k) {
  if (!enabled) return Promise.resolve(false);
  return tx('readonly', (p, o, set) => { const r = p.count(k); r.onsuccess = () => set(r.result > 0); }).catch(() => false);
}
// Guarda el lienzo (no lo toca). W, H: tamaño de la página en el PDF, para rehacer la geometría.
export function save(k, canvas, W, H) {
  if (!__WEB__) return Promise.resolve(); // la versión local ni lo lleva (Safari 10 no tiene toBlob)
  if (!enabled || !canvas.width) return Promise.resolve();
  const blob = k.slice(0, k.indexOf('/'));
  return new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85)).then((img) => {
    if (!img) return null;
    return tx('readwrite', (p, o) => {
      p.put({ img, W, H }, k);
      const r = o.get(blob);
      r.onsuccess = () => { const v = r.result || { bytes: 0 }; o.put({ bytes: v.bytes + img.size, t: Date.now() }, blob); };
    }).then(trim);
  }).catch(() => null);
}
// Al abrir una obra: queda como la más reciente.
export function touch(blob) {
  if (!enabled) return Promise.resolve();
  return tx('readwrite', (p, o) => { const r = o.get(blob); r.onsuccess = () => { if (r.result) o.put(Object.assign({}, r.result, { t: Date.now() }), blob); }; }).catch(() => null);
}
export function dropDoc(blob) {
  if (!enabled || !blob) return Promise.resolve();
  return tx('readwrite', (p, o) => { p.delete(IDBKeyRange.bound(blob + '/', blob + '/￿')); o.delete(blob); }).catch(() => null);
}
let trimming = false;
function trim() {
  if (trimming) return Promise.resolve();
  trimming = true;
  return tx('readonly', (p, o, set) => {
    const l = []; const r = o.openCursor();
    r.onsuccess = () => { const c = r.result; if (c) { l.push({ blob: c.key, bytes: c.value.bytes, t: c.value.t }); c.continue(); } else set(l); };
  }).then((l) => {
    let total = l.reduce((a, x) => a + x.bytes, 0);
    const drop = [];
    l.sort((a, b) => a.t - b.t).forEach((x, i) => { if (total > LIMIT && i < l.length - 1) { drop.push(x.blob); total -= x.bytes; } });
    return drop.reduce((q, b) => q.then(() => dropDoc(b)), Promise.resolve());
  }).catch(() => null).then(() => { trimming = false; });
}
// Imagen guardada → lienzo del tamaño con que se dibujó.
export function toCanvas(rec) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(rec.img), im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas');
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      c.getContext('2d', { alpha: false }).drawImage(im, 0, 0);
      URL.revokeObjectURL(url);
      ok(c);
    };
    im.onerror = () => { URL.revokeObjectURL(url); ko(new Error('imagen guardada dañada')); };
    im.src = url;
  });
}
