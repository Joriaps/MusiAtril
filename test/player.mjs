// Prueba del reproductor en la versión web (docs/), con un PDF tuyo de partitura digital.
// Uso: node test/player.mjs partitura-digital.pdf [partitura-escaneada.pdf]
// Las capturas van a test/tmp-player (no se suben: pueden mostrar partituras con derechos).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [digital, scanned] = process.argv.slice(2);
if (!digital || !fs.existsSync(digital)) { console.error('Uso: node test/player.mjs partitura-digital.pdf [escaneada.pdf]'); process.exit(1); }
const out = path.join(root, 'test', 'tmp-player');
fs.mkdirSync(out, { recursive: true });
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
const DOCS = path.join(root, 'docs');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const BASE = '/atril-local/', port = 8399, URL0 = `http://127.0.0.1:${port}${BASE}`;
const srv = http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), rel = u.pathname.startsWith(BASE) ? decodeURIComponent(u.pathname.slice(BASE.length)) || 'index.html' : null;
  const f = rel === null ? null : path.join(DOCS, rel);
  if (!f || !f.startsWith(DOCS + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); s.end('404'); return; }
  s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  s.end(fs.readFileSync(f));
});
await new Promise((ok) => srv.listen(port, '127.0.0.1', ok));
let bad = 0;
const check = (ok, m) => { if (!ok) bad++; console.log((ok ? '  ok  ' : 'FALLO ') + m); };
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1024, height: 1366, deviceScaleFactor: 1, hasTouch: true });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|ServiceWorker|Failed to (load|fetch)/.test(m.text())) errs.push(m.text()); });
  // Cuenta las notas que se programan.
  await page.evaluateOnNewDocument(() => { window.__notes = 0; const s = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { window.__notes++; return s.apply(this, a); }; });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const click = async (t, sel = 'button,.item .tapable') => {
    await page.waitForFunction((t, sel) => [...document.querySelectorAll(sel)].some((x) => x.textContent.includes(t) && !x.disabled), { timeout: 20000 }, t, sel);
    await page.evaluate((t, sel) => { const l = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(t)); (l.find((x) => x.textContent === t) || l[l.length - 1]).click(); }, t, sel);
    await sleep(200);
  };
  const text = (t, ms = 30000) => page.waitForFunction((t) => document.body.textContent.includes(t), { timeout: ms }, t);
  const add = async (f) => { const inp = await page.$('input[type=file]'); await inp.uploadFile(f); await text(path.basename(f).replace(/\.pdf$/i, '').slice(0, 12), 60000); await sleep(500); };
  const openPlayer = async (name) => {
    await click(name.slice(0, 12), '.item .tapable'); await page.waitForSelector('.viewer'); await sleep(2500);
    await page.evaluate(() => { const b = document.querySelector('.bar'); if (b.classList.contains('hidden')) b.classList.remove('hidden'); });
    await click('Más', '.bar button'); await click('Escuchar', '.sheet button');
  };

  await page.goto(URL0, { waitUntil: 'networkidle0' });
  await text('Todavía no hay partituras');
  await add(digital);
  const name = path.basename(digital).replace(/\.pdf$/i, '');
  const t0 = Date.now();
  await openPlayer(name);
  await text('Velocidad', 120000);
  check(true, 'lee las notas del PDF en el navegador (' + (Date.now() - t0) + ' ms)');
  const voces = await page.evaluate(() => [...document.querySelectorAll('.pv button:first-child')].map((b) => b.textContent));
  check(voces.length > 0, 'voces: ' + voces.join(', '));
  await page.screenshot({ path: path.join(out, 'reproductor.png') });
  await click('▶ Tocar'); await sleep(2500);
  const n1 = await page.evaluate(() => window.__notes);
  check(n1 > 0, 'al tocar se programan notas (' + n1 + ' en 2,5 s)');
  check(await page.evaluate(() => /Compás \d/.test(document.querySelector('.ppos').textContent)), 'muestra el compás que suena');
  // Solo una voz: se programan menos notas.
  await click('Pausa'); await page.evaluate(() => { window.__notes = 0; }); await click('Solo', '.pv button'); await click('▶ Tocar'); await sleep(2500);
  const n2 = await page.evaluate(() => window.__notes);
  check(n2 < n1, 'con «Solo» suena una sola voz (' + n2 + ' notas; 0 si esa voz calla al principio)');
  // Velocidad: más despacio.
  await click('Pausa');
  const b0 = await page.evaluate(() => [...document.querySelectorAll('.prow button')].find((b) => /negras\/min/.test(b.textContent)).textContent);
  await page.evaluate(() => document.querySelector('[aria-label="Más despacio"]').click()); await sleep(200);
  const b1 = await page.evaluate(() => [...document.querySelectorAll('.prow button')].find((b) => /negras\/min/.test(b.textContent)).textContent);
  check(parseInt(b1, 10) < parseInt(b0, 10), 'velocidad: ' + b0 + ' → ' + b1);
  // Paso a paso: un compás y se para en el siguiente.
  await click('Todas'); await click('Paso a paso');
  const d0 = await page.evaluate(() => +document.querySelector('.pnum').textContent);
  await click('▶ Tocar'); await page.waitForFunction(() => /Tocar/.test(document.querySelector('.player .main').textContent), { timeout: 20000 });
  const d1 = await page.evaluate(() => +document.querySelector('.pnum').textContent);
  check(d1 === d0 + 1, 'paso a paso: toca el compás ' + d0 + ' y queda en el ' + d1);
  // Pasar página solo: empezar cerca del final y ver que el lector cambia de página.
  await click('Paso a paso');
  const pages = await page.evaluate(() => document.querySelector('.bar .grow').textContent);
  if (/\/([2-9]|\d\d)/.test(pages)) {
    await page.evaluate(() => { for (let i = 0; i < 400; i++) document.querySelector('[aria-label="Compás siguiente"]').click(); });
    await page.evaluate(() => { for (let i = 0; i < 6; i++) document.querySelector('[aria-label="Compás anterior"]').click(); });
    await click('▶ Tocar'); await sleep(3000);
    const p2 = await page.evaluate(() => document.querySelector('.bar .grow').textContent);
    check(p2 !== pages, 'pasa página solo: ' + pages.split('·').pop().trim() + ' → ' + p2.split('·').pop().trim());
    await click('Pausa');
  }
  // Calderones y «rit.»: el botón sale solo si la partitura los tiene; se puede quitar y sigue sonando.
  const exprBtn = () => page.evaluate(() => { const b = [...document.querySelectorAll('.player button')].find((x) => x.textContent === 'Calderones y rit.'); return b ? b.className : null; });
  if ((await exprBtn()) !== null) {
    await click('▶ Tocar'); await sleep(800); await click('Calderones y rit.'); await sleep(1200);
    check(!/\bon\b/.test(await exprBtn()) && await page.evaluate(() => /Pausa/.test(document.querySelector('.player .main').textContent)), 'se pueden quitar los calderones y «rit.» mientras suena');
    await click('Pausa'); await click('Calderones y rit.');
  } else console.log('   (esta partitura no tiene calderones ni «rit.»)');
  await click('Cerrar', '.player button'); await sleep(300);
  check(!(await page.$('.player')), 'se cierra');
  // La segunda vez no vuelve a leer: está guardado.
  const t1 = Date.now();
  await click('Más', '.bar button'); await click('Escuchar', '.sheet button'); await text('Velocidad', 20000);
  check(Date.now() - t1 < 3000, 'la segunda vez sale al momento (' + (Date.now() - t1) + ' ms)');
  await click('Cerrar', '.player button');
  if (scanned && fs.existsSync(scanned)) {
    await page.evaluate(() => [...document.querySelectorAll('.bar button')].find((b) => /Volver/.test(b.textContent)).click()); await sleep(800);
    await add(scanned);
    await openPlayer(path.basename(scanned).replace(/\.pdf$/i, ''));
    const t2 = Date.now();
    await page.waitForFunction(() => /Velocidad|no se puede escuchar/.test(document.body.textContent), { timeout: 240000 });
    const sc = await page.evaluate(() => ({ ok: /Velocidad/.test(document.body.textContent), nota: (document.querySelector('.pnota') || {}).textContent || '', voces: [...document.querySelectorAll('.pv button:first-child')].map((b) => b.textContent) }));
    console.log('   escaneada:', ((Date.now() - t2) / 1000).toFixed(1) + ' s', sc.voces.join(' | '), '·', sc.nota);
    check(sc.ok && sc.nota, 'una escaneada se lee con aviso');
    if (sc.ok) {
      await click('▶ Tocar'); await sleep(2500);
      const pos = await page.evaluate(() => document.querySelector('.ppos').textContent);
      check(/Compás/.test(pos), 'la escaneada suena (' + pos + ')');
      await page.screenshot({ path: path.join(out, 'escaneada.png') });
      await click('Pausa'); await click('Cerrar', '.player button');
    }
  }
  check(!errs.length, 'consola sin errores' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
} finally { await browser.close(); srv.close(); }
console.log(bad ? '\n' + bad + ' fallo(s)' : '\nPruebas correctas');
process.exit(bad ? 1 : 0);
