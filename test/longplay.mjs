// Obra larga en el reproductor (versión web): cuánto tarda en poder sonar, si la música se corta mientras se lee el
// resto y cuánta memoria usa. Uso: [THROTTLE=4] [PLAY=60] [REOPEN=1] node test/longplay.mjs partitura.pdf
// THROTTLE simula un iPad más lento (CPU x veces más lenta). REOPEN: cierra a medias y vuelve a abrir.
// MOBILE=1: pantalla de móvil. SHOTS=carpeta: una captura cada 10 s mientras suena (no se suben: partituras con derechos).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('Uso: node test/longplay.mjs partitura.pdf'); process.exit(1); }
const SHOTS = process.env.SHOTS, MOBILE = !!process.env.MOBILE, THROTTLE = +process.env.THROTTLE || 1, PLAY = +process.env.PLAY || 60, REOPEN = !!process.env.REOPEN;
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
const DOCS = path.join(root, 'docs');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const BASE = '/atril-local/', port = 8398, URL0 = `http://127.0.0.1:${port}${BASE}`;
const srv = http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), rel = u.pathname.startsWith(BASE) ? decodeURIComponent(u.pathname.slice(BASE.length)) || 'index.html' : null;
  const f = rel === null ? null : path.join(DOCS, rel);
  if (!f || !f.startsWith(DOCS + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); s.end('404'); return; }
  s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  s.end(fs.readFileSync(f));
});
await new Promise((ok) => srv.listen(port, '127.0.0.1', ok));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const page = await browser.newPage();
  await page.setViewport(MOBILE ? { width: 390, height: 844, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { width: 1024, height: 1366, deviceScaleFactor: 1, hasTouch: true });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.stack || e)));
  // Notas que llegan tarde: se programan para un momento que ya ha pasado (se oiría un corte).
  await page.evaluateOnNewDocument(() => {
    window.__n = 0; window.__late = 0; window.__worst = 0;
    const s = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (at) { window.__n++; const d = this.context.currentTime - (at || 0); if (d > 0.02) { window.__late++; window.__worst = Math.max(window.__worst, d); } return s.apply(this, arguments); };
  });
  const click = async (t, sel = 'button,.item .tapable') => {
    await page.waitForFunction((t, sel) => [...document.querySelectorAll(sel)].some((x) => x.textContent.includes(t) && !x.disabled), { timeout: 60000 }, t, sel);
    await page.evaluate((t, sel) => { const l = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(t)); (l.find((x) => x.textContent === t) || l[l.length - 1]).click(); }, t, sel);
    await sleep(200);
  };
  const text = (t, ms = 60000) => page.waitForFunction((t) => document.body.textContent.includes(t), { timeout: ms }, t);
  const state = () => page.evaluate(() => ({ read: (document.querySelector('.pread') || {}).textContent || '', pos: (document.querySelector('.ppos') || {}).textContent || '', mem: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : 0, n: window.__n, late: window.__late, worst: window.__worst }));
  const name = path.basename(file).replace(/\.pdf$/i, '');
  const open = async () => {
    await click(name.slice(0, 12), '.item .tapable'); await page.waitForSelector('.viewer'); await sleep(2000);
    await page.evaluate(() => { const b = document.querySelector('.bar'); if (b.classList.contains('hidden')) b.classList.remove('hidden'); });
    await click('Más', '.bar button'); await click('Escuchar', '.sheet button');
  };
  await page.goto(URL0, { waitUntil: 'networkidle0' });
  await text('Todavía no hay partituras');
  const inp = await page.$('input[type=file]'); await inp.uploadFile(file); await text(name.slice(0, 12), 120000); await sleep(500);
  if (THROTTLE > 1) { const cdp = await page.target().createCDPSession(); await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE }); }
  console.log('CPU x' + THROTTLE + ' más lenta');
  let t0 = Date.now();
  await open();
  await text('Velocidad', 30 * 60000);
  console.log('se puede tocar a los', ((Date.now() - t0) / 1000).toFixed(1), 's ·', (await state()).read);
  await click('▶ Tocar');
  for (let s = 10; s <= PLAY; s += 10) { await sleep(10000); const st = await state(); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'suena-' + s + '.png') }); console.log(String(s).padStart(4) + ' s', st.pos.padEnd(12), '· notas', st.n, '· tarde', st.late, '(peor ' + st.worst.toFixed(2) + ' s) · memoria', st.mem, 'MB ·', st.read.replace('Leyendo el resto de la partitura: ', '')); }
  if (REOPEN) {
    await click('Cerrar', '.player button'); await sleep(500);
    t0 = Date.now(); await open(); await text('Velocidad', 30 * 60000);
    console.log('al volver a abrir, se puede tocar a los', ((Date.now() - t0) / 1000).toFixed(1), 's ·', (await state()).read);
  }
  console.log(errs.length ? 'ERRORES: ' + errs.slice(0, 3).join(' | ') : 'sin errores');
} finally { await browser.close(); srv.close(); }
