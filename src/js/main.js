import { h, clear } from './util.js';
import { load, lib } from './lib.js';
import * as db from './db.js';
import { start, home, read } from './library.js';
import { play } from './concerts.js';
import { playGroup } from './rehearsals.js';
import { sweep } from './importer.js';
import { watchOffline } from './offline.js';

const root = document.getElementById('app');

// --- Zoom y rebote ---
// En la biblioteca y los menús se puede ampliar con dos dedos (en el móvil se ve pequeño). En el lector no: tiene su
// propio zoom de la partitura, y la pantalla ampliada dejaba los botones fuera (al abrir una obra se devuelve a su tamaño).
const inReader = () => !!document.querySelector('.viewer');
const zoomed = () => { const vv = window.visualViewport; return (vv ? vv.scale : (document.documentElement.clientWidth || 1) / (window.innerWidth || 1)) > 1.02; }; // iOS 10: sin visualViewport
['gesturestart', 'gesturechange', 'gestureend'].forEach((n) => document.addEventListener(n, (e) => { if (inReader()) e.preventDefault(); }));
document.addEventListener('touchmove', (e) => {
  // Dos dedos: en el lector los maneja él (dentro de una lista, iOS ampliaba la pantalla entera y los botones quedaban fuera).
  if ((e.touches && e.touches.length > 1) || (e.scale !== undefined && e.scale !== 1)) { if (inReader()) e.preventDefault(); return; }
  if (!inReader() && zoomed()) return; // ampliada: un dedo mueve la vista
  let el = e.target;
  if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
  while (el && el !== document.body) {
    if (el.classList && (el.classList.contains('scroll') || el.classList.contains('abar')) && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)) return;
    el = el.parentNode;
  }
  e.preventDefault();
}, { passive: false });
// En los extremos de una lista, iOS arrastra toda la página: se separa 1 px del borde.
document.addEventListener('touchstart', (e) => {
  let el = e.target;
  while (el && el.classList && !el.classList.contains('scroll')) el = el.parentNode;
  if (!el || !el.classList) return;
  const max = el.scrollHeight - el.clientHeight;
  if (max <= 0) return;
  if (el.scrollTop <= 0) el.scrollTop = 1;
  else if (el.scrollTop >= max) el.scrollTop = max - 1;
}, { passive: true });

// Si aun así la pantalla queda ampliada (Safari deja ampliar por accesibilidad), se devuelve a su tamaño.
const vpMeta = document.querySelector('meta[name=viewport]');
function unzoom() {
  const vv = window.visualViewport, scale = vv ? vv.scale : (document.documentElement.clientWidth || 1) / (window.innerWidth || 1);
  if (!vpMeta || !(scale > 1.02) || !inReader()) return;
  const c = vpMeta.getAttribute('content');
  vpMeta.setAttribute('content', 'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=0');
  setTimeout(() => { vpMeta.setAttribute('content', c); window.scrollTo(0, 0); }, 300);
}
document.addEventListener('touchend', () => setTimeout(unzoom, 350), { passive: true });
window.addEventListener('resize', () => setTimeout(unzoom, 100));
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => setTimeout(unzoom, 100));

watchOffline();
start(root);
load().then(() => {
  sweep().catch(() => null);
  return db.get('meta', 'session');
}).then((s) => {
  // Si iOS cerró la app con una partitura abierta, se vuelve a ella.
  if (s && s.concert && lib.concerts[s.concert]) play(root, s.concert, s.index || 0, s.page || 1, home);
  else if (s && s.group && lib.groups[s.group]) playGroup(root, s.group, s.index || 0, s.page || 1, home);
  else if (s && lib.docs[s.doc] && lib.docs[s.doc].blob) read(lib.docs[s.doc], s.page);
  else home();
}).catch((e) => {
  clear(root).appendChild(h('div', { class: 'screen' }, h('h1', { text: 'No se pueden abrir los datos' }),
    h('p', { text: e && e.message || String(e) }), h('p', { text: 'Reinicia el iPad y abre Atril otra vez desde el icono. No borres el icono.' }),
    h('button', { click: () => location.reload() }, 'Reintentar')));
});
