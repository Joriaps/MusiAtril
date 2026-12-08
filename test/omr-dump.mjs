// Guarda en gris la página dibujada tal como la ve el lector óptico en el navegador (para revisar con overlay).
// Uso: node test/omr-dump.mjs carpeta archivo.pdf página salida.raw
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';
import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [dir, file, pg, out] = process.argv.slice(2);
const tmp = path.join(root, 'test', 'tmp-omr'); fs.mkdirSync(tmp, { recursive: true });
fs.writeFileSync(path.join(tmp, 'dump.js'), "import { pageGray } from '../../src/js/omrscore.js';\nwindow.pageGray = pageGray;\n");
await build({ entryPoints: [path.join(tmp, 'dump.js')], bundle: true, format: 'iife', outfile: path.join(tmp, 'dumpb.js'), logLevel: 'error' });
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
const srv = http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/') { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end('<script src="/pdf.js"></script><script src="/dumpb.js"></script>'); return; }
  if (u.pathname === '/pdf') { s.writeHead(200); s.end(fs.readFileSync(path.join(dir, file))); return; }
  const f = u.pathname === '/dumpb.js' ? path.join(tmp, 'dumpb.js') : path.join(root, 'dist', path.basename(u.pathname));
  if (!fs.existsSync(f)) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }); s.end(fs.readFileSync(f));
});
await new Promise((ok) => srv.listen(8396, '127.0.0.1', ok));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage(); await page.goto('http://127.0.0.1:8396/');
  const N = +pg ? [+pg] : null;
  for (let n = N ? N[0] : 1; ; n++) {
  const r = await page.evaluate(async (n) => {
    const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = '/pdf.worker.js';
    const pdf = await lib.getDocument({ data: new Uint8Array(await (await fetch('/pdf')).arrayBuffer()) }).promise;
    const im = await window.pageGray(await pdf.getPage(n), lib.OPS);
    let s = ''; for (let i = 0; i < im.g.length; i += 32768) s += String.fromCharCode.apply(null, im.g.subarray(i, i + 32768));
    return { w: im.w, h: im.h, b64: btoa(s), pages: pdf.numPages };
  }, n);
  const o = N ? out : out.replace(/.raw$/, '-' + n + '.raw');
  fs.writeFileSync(o, Buffer.from(r.b64, 'base64')); fs.writeFileSync(o + '.json', JSON.stringify({ w: r.w, h: r.h, pages: r.pages }));
  console.log('guardada', o, r.w + '×' + r.h);
  if (N || n >= r.pages) break;
  }
} finally { await browser.close(); srv.close(); }
