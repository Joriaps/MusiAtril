// Lector de notas en un navegador de verdad (Chrome): digital y, si no sale nada, escaneada/dibujada.
// Uso: node test/omr-browser.mjs carpeta pdf1 pdf2…   (no guarda nada de las partituras)
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';
import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [dir, ...files] = process.argv.slice(2);
const tmp = path.join(root, 'test', 'tmp-omr'); fs.mkdirSync(tmp, { recursive: true });
fs.writeFileSync(path.join(tmp, 'entry.js'), "import { readScore } from '../../src/js/music.js';\nimport { readScanned } from '../../src/js/omrscore.js';\nwindow.OMR = { readScore, readScanned };\n");
await build({ entryPoints: [path.join(tmp, 'entry.js')], bundle: true, format: 'iife', outfile: path.join(tmp, 'omr.js'), logLevel: 'error' });
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
const srv = http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/') { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end('<script src="/pdf.js"></script><script src="/omr.js"></script>'); return; }
  if (u.pathname === '/pdf') { s.writeHead(200); s.end(fs.readFileSync(path.join(dir, u.searchParams.get('f')))); return; }
  const f = u.pathname === '/omr.js' ? path.join(tmp, 'omr.js') : path.join(root, 'dist', path.basename(u.pathname));
  if (!fs.existsSync(f)) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }); s.end(fs.readFileSync(f));
});
await new Promise((ok) => srv.listen(8398, '127.0.0.1', ok));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('ERROR', e.message));
  await page.goto('http://127.0.0.1:8398/');
  if (process.env.THROTTLE) { const cdp = await page.createCDPSession(); await cdp.send('Emulation.setCPUThrottlingRate', { rate: +process.env.THROTTLE }); console.log('procesador', process.env.THROTTLE + ' veces más lento'); }
  for (const f of files) {
    const r = await page.evaluate(async (f) => {
      const t = Date.now(), lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = '/pdf.worker.js';
      const data = new Uint8Array(await (await fetch('/pdf?f=' + encodeURIComponent(f))).arrayBuffer());
      const pdf = await lib.getDocument({ data }).promise;
      let s = await window.OMR.readScore(pdf, lib.OPS), via = 'digital';
      if (!s.voces.length) { s = await window.OMR.readScanned(pdf, lib.OPS); via = 'óptico'; }
      return { via, fiable: s.fiable, compas: s.compas, voces: s.voces.map((v) => v.nombre + ' ' + v.notas.length), ms: Date.now() - t, mem: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : 0 };
    }, f);
    console.log(f.slice(0, 36).padEnd(37), r.via.padEnd(8), (r.fiable ?? '-') + ' %', (r.compas || []).join('/'), '·', r.voces.length, 'voces ·', (r.ms / 1000).toFixed(1), 's ·', r.mem, 'MB');
  }
} finally { await browser.close(); srv.close(); }
