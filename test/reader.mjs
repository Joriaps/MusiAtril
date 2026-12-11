// Prueba del lector en la versión web (docs/) con un PDF tuyo de varias páginas: barra de abajo para deslizar
// por las páginas, rapidez al pasar página y que dos dedos amplíen la lista pero no la pantalla del lector.
// Uso: node test/reader.mjs partitura.pdf [carpeta-docs-a-comparar]
// Con una segunda carpeta (p. ej. la versión publicada) compara el tiempo de pasar página.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [file, other] = process.argv.slice(2);
if (!file || !fs.existsSync(file)) { console.error('Uso: node test/reader.mjs partitura.pdf [docs-a-comparar]'); process.exit(1); }
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const BASE = '/atril-local/';
function serve(DOCS, port) {
  const srv = http.createServer((q, s) => {
    const u = new URL(q.url, 'http://x'), rel = u.pathname.startsWith(BASE) ? decodeURIComponent(u.pathname.slice(BASE.length)) || 'index.html' : null;
    const f = rel === null ? null : path.join(DOCS, rel);
    if (!f || !f.startsWith(DOCS + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); s.end('404'); return; }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    s.end(fs.readFileSync(f));
  });
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok(srv)));
}
let bad = 0;
const check = (ok, m) => { if (!ok) bad++; console.log((ok ? '  ok  ' : 'FALLO ') + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(DOCS, port, full) {
  const srv = await serve(DOCS, port), URL0 = `http://127.0.0.1:${port}${BASE}`;
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  const out = {};
  try {
    const page = await browser.newPage();
    // THROTTLE=6 simula un iPad lento; GAP = ms entre toques al pasar página.
    if (process.env.THROTTLE) { const c = await page.target().createCDPSession(); await c.send('Emulation.setCPUThrottlingRate', { rate: +process.env.THROTTLE }); }
    await page.setViewport({ width: 1024, height: 1366, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e.stack || e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|ServiceWorker|Failed to (load|fetch)/.test(m.text())) errs.push(m.text()); });
    const text = (t, ms = 30000) => page.waitForFunction((t) => document.body.textContent.includes(t), { timeout: ms }, t);
    await page.goto(URL0, { waitUntil: 'networkidle0' });
    await text('Todavía no hay partituras');
    const inp = await page.$('input[type=file]'); await inp.uploadFile(file);
    const name = path.basename(file).replace(/\.pdf$/i, '');
    await page.waitForFunction((n) => [...document.querySelectorAll('.item .tapable')].some((x) => x.textContent.toLowerCase().includes(n)), { timeout: 60000 }, name.slice(0, 12).toLowerCase()); await sleep(500);

    if (full) {
      // Dos dedos sobre la lista de partituras: se deja ampliar (en el móvil se ve pequeño).
      const blocked = await page.evaluate(() => {
        const el = document.querySelector('.scroll') || document.body, r = el.getBoundingClientRect();
        const mk = (id, x) => new Touch({ identifier: id, target: el, clientX: r.left + x, clientY: r.top + 60 });
        const t = [mk(1, 40), mk(2, 140)], ev = new TouchEvent('touchmove', { touches: t, targetTouches: t, changedTouches: t, bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
        return ev.defaultPrevented;
      });
      check(!blocked, 'dos dedos sobre la lista sí amplían (móvil)');
    }

    await page.evaluate((n) => { const l = [...document.querySelectorAll('.item .tapable')].filter((x) => x.textContent.toLowerCase().includes(n.toLowerCase())); l[l.length - 1].click(); }, name.slice(0, 12));
    await page.waitForSelector('.viewer');
    if (full) {
      // En el lector, dos dedos sobre la barra no amplían la pantalla (los botones quedaban fuera).
      const inReader = await page.evaluate(() => {
        const el = document.querySelector('.viewer .bar'), r = el.getBoundingClientRect();
        const mk = (id, x) => new Touch({ identifier: id, target: el, clientX: r.left + x, clientY: r.top + 20 });
        const t = [mk(1, 40), mk(2, 140)], ev = new TouchEvent('touchmove', { touches: t, targetTouches: t, changedTouches: t, bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
        return ev.defaultPrevented;
      });
      check(inReader, 'en el lector dos dedos no amplían la pantalla');
    }
    const shownPage = () => page.evaluate(() => { const s = [...document.querySelectorAll('.stage .spread')].pop(); return s ? +s.getAttribute('data-p') : 0; });
    const pages = await page.waitForFunction(() => { const m = /(\d+)\/(\d+)/.exec(document.querySelector('.count').textContent); return m && +m[2]; }, { timeout: 60000 }).then((h) => h.jsonValue());
    await page.waitForFunction(() => document.querySelector('.stage .spread canvas'), { timeout: 60000 });
    if (full) check(pages > 1, 'partitura de ' + pages + ' páginas');

    // Pasar página deprisa: cada GAP ms (0,8 s) un toque a la derecha; se mide cuánto tarda en verse cada una.
    await sleep(1500);
    // WAIT=ms: tiempo leyendo la primera página (mientras, la web va preparando la obra); TURNS = páginas a pasar.
    if (process.env.WAIT) { await sleep(+process.env.WAIT); out.cached = await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('atril-paginas'); r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains('p')) { ok(0); return; } const q = db.transaction('obras').objectStore('obras').openCursor(); let b = 0; q.onsuccess = () => { const c = q.result; if (c) { b += c.value.bytes; c.continue(); } else { const n = db.transaction('p').objectStore('p').count(); n.onsuccess = () => ok(n.result + ' (' + (b / 1048576).toFixed(1) + ' MB)'); } }; q.onerror = () => ok(-1); }; r.onerror = () => ok(-1); })); console.log('   páginas ya preparadas tras ' + process.env.WAIT + ' ms:', out.cached); }
    await page.evaluate(() => { const b = document.querySelector('.bar'); b.classList.add('hidden'); });
    const times = [], n = Math.min(+process.env.TURNS || 6, pages - 1);
    for (let i = 0; i < n; i++) {
      const want = (await shownPage()) + 1, t0 = Date.now();
      await page.touchscreen.tap(900, 700);
      await page.waitForFunction((w) => { const s = [...document.querySelectorAll('.stage .spread')].pop(); return s && +s.getAttribute('data-p') === w; }, { timeout: 60000, polling: 20 }, want);
      times.push(Date.now() - t0);
      await sleep(+process.env.GAP || 800);
    }
    out.times = times;
    console.log('   pasar página (ms):', times.join(' '), '· total', times.reduce((a, b) => a + b, 0));

    if (full) {
      // Barra de abajo: un toque en el centro la enseña con la de arriba.
      await page.touchscreen.tap(512, 700); await sleep(300);
      const vis = await page.evaluate(() => { const s = document.querySelector('.scrub'); return s && getComputedStyle(s).display !== 'none' && s.getBoundingClientRect().height > 40; });
      check(vis, 'al tocar en el centro sale la barra de abajo para deslizar');
      const r = await page.evaluate(() => { const b = document.querySelector('.strack').getBoundingClientRect(); return { x: b.left, w: b.width, y: b.top + b.height / 2 }; });
      await page.touchscreen.touchStart(r.x + 2, r.y); await sleep(100);
      const mid = Math.max(2, Math.round(pages / 2));
      await page.touchscreen.touchMove(r.x + r.w * (mid - 1) / (pages - 1), r.y); await sleep(700);
      const bub = await page.evaluate(() => { const b = document.querySelector('.sbub'); return { on: getComputedStyle(b).display !== 'none', t: b.textContent, thumb: !!b.querySelector('canvas') }; });
      check(bub.on && bub.t === 'Página ' + mid + ' de ' + pages, 'al deslizar se ve la página: «' + bub.t + '»' + (bub.thumb ? ' con miniatura' : ' (miniatura aún dibujándose)'));
      // La página grande también, sin soltar: ya se había visto, así que está guardada.
      const big = await page.evaluate(() => document.querySelector('.bar .grow').textContent);
      check(new RegExp(' ' + mid + '/').test(big), 'sin soltar el dedo se ve la página grande (' + big.split('·').pop().trim() + ')');
      await page.screenshot({ path: path.join(root, 'test', 'tmp-web', 'deslizar.png'), clip: { x: 0, y: 0, width: 1024, height: 1366, scale: 0.5 } });
      await page.touchscreen.touchEnd();
      await page.waitForFunction((w) => { const s = [...document.querySelectorAll('.stage .spread')].pop(); return s && +s.getAttribute('data-p') === w; }, { timeout: 60000 }, mid);
      check(true, 'al soltar va a la página ' + mid);
      const hidden = await page.evaluate(() => getComputedStyle(document.querySelector('.sbub')).display === 'none');
      check(hidden, 'al soltar se quita el aviso de la página');
      // Ir al principio deslizando hasta el borde izquierdo.
      await page.touchscreen.tap(512, 700); await sleep(200);
      const shownBar = await page.evaluate(() => !document.querySelector('.bar').classList.contains('hidden'));
      if (!shownBar) { await page.touchscreen.tap(512, 700); await sleep(200); }
      await page.touchscreen.touchStart(r.x + r.w * 0.5, r.y); await page.touchscreen.touchMove(r.x - 30, r.y); await page.touchscreen.touchEnd();
      await page.waitForFunction(() => { const s = [...document.querySelectorAll('.stage .spread')].pop(); return s && +s.getAttribute('data-p') === 1; }, { timeout: 60000 });
      check(true, 'deslizar hasta el borde va a la página 1');
      check(!errs.length, 'consola sin errores ' + errs.slice(0, 3).join(' | '));
    }
  } finally {
    await browser.close();
    srv.close();
  }
  return out;
}

fs.mkdirSync(path.join(root, 'test', 'tmp-web'), { recursive: true });
const now = await run(path.join(root, 'docs'), 8411, true);
if (other) {
  console.log('   versión a comparar (' + other + '):');
  const old = await run(path.resolve(other), 8412, false);
  const a = now.times.reduce((x, y) => x + y, 0), b = old.times.reduce((x, y) => x + y, 0);
  console.log('   total ahora', a, 'ms · antes', b, 'ms');
}
console.log(bad ? bad + ' fallo(s)' : 'Pruebas correctas');
process.exit(bad ? 1 : 0);
