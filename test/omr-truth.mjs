// Mide el lector óptico contra una respuesta conocida: una partitura digital se lee con music.js (fiable)
// y, dibujada como imagen, con el lector óptico; se comparan las notas compás a compás.
// Uso: node test/omr-truth.mjs carpeta pdf1 pdf2…   [OMR_SCALE=2200 ancho en píxeles]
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
await new Promise((ok) => srv.listen(8397, '127.0.0.1', ok));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const NAMES = ['Do', 'Do#', 'Re', 'Mib', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'Sib', 'Si'];
// Notas por compás: {compás: [[offset, dur, midi]]}; con barras del propio lector.
function byBar(s, voicesOnly) {
  const out = {}, B = s.barras && s.barras.length ? s.barras : [0];
  s.voces.forEach((v) => { if (voicesOnly && v.acomp) return; v.notas.forEach(([t, d, m]) => {
    let i = 0; while (i + 1 < B.length && B[i + 1] <= t + 0.001) i++;
    (out[i] = out[i] || []).push([Math.round((t - B[i]) * 100) / 100, d, m]);
  }); });
  return out;
}
function compare(T, O) {
  let tot = 0, pitchBar = 0, exact = 0, durOk = 0, extra = 0;
  const bars = new Set(Object.keys(T).concat(Object.keys(O)));
  const errs = {};
  bars.forEach((b) => {
    const t = (T[b] || []).slice(), o = (O[b] || []).slice(), used = new Array(o.length).fill(false), usedP = new Array(o.length).fill(false);
    tot += t.length;
    t.forEach(([off, d, m]) => {
      const k = o.findIndex((x, j) => !used[j] && x[2] === m && Math.abs(x[0] - off) < 0.02);
      if (k >= 0) { used[k] = true; exact++; if (Math.abs(o[k][1] - d) < 0.02) durOk++; else errs.dur = (errs.dur || 0) + 1; }
      const p = o.findIndex((x, j) => !usedP[j] && x[2] === m); if (p >= 0) { usedP[p] = true; pitchBar++; }
      else {
        const near = o.find((x) => Math.abs(x[0] - off) < 0.02);
        const k2 = near ? (Math.abs(near[2] - m) === 12 ? 'octava' : Math.abs(near[2] - m) <= 2 ? 'semitono/tono' : 'otra altura') : 'falta';
        errs[k2] = (errs[k2] || 0) + 1;
      }
    });
    extra += Math.max(0, o.length - t.length);
  });
  return { tot, exact, pitchBar, durOk, extra, errs };
}
// Alineación de secuencias (como comparar dos textos): para cada voz verdadera, la voz leída que más se le parece.
function lcs(a, b, eq) {
  const n = a.length, m = b.length; let prev = new Uint16Array(m + 1), cur = new Uint16Array(m + 1);
  for (let i = 1; i <= n; i++) { for (let j = 1; j <= m; j++) cur[j] = eq(a[i - 1], b[j - 1]) ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]); [prev, cur] = [cur, prev]; }
  return prev[m];
}
function byVoice(T, O) {
  return T.voces.filter((v) => !v.acomp).map((v) => {
    let best = null;
    O.voces.forEach((o) => { const p = lcs(v.notas, o.notas, (x, y) => x[2] === y[2]); if (!best || p > best.p) best = { o, p }; });
    if (!best) return { nombre: v.nombre, n: v.notas.length, p: 0, pd: 0, extra: 0, a: '-' };
    const pd = lcs(v.notas, best.o.notas, (x, y) => x[2] === y[2] && Math.abs(x[1] - y[1]) < 0.02);
    const oct = lcs(v.notas, best.o.notas, (x, y) => x[2] % 12 === y[2] % 12);
    return { nombre: v.nombre, n: v.notas.length, p: best.p, pd, oct, extra: best.o.notas.length - best.p, a: best.o.nombre };
  });
}
const pc = (a, b) => (b ? Math.round(a / b * 100) : 0) + ' %';
const TOT = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('ERROR', e.message));
  await page.goto('http://127.0.0.1:8397/');
  for (const f of files) {
    const r = await page.evaluate(async (f) => {
      const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = '/pdf.worker.js';
      const data = new Uint8Array(await (await fetch('/pdf?f=' + encodeURIComponent(f))).arrayBuffer());
      const pdf = await lib.getDocument({ data }).promise;
      const T = await window.OMR.readScore(pdf, lib.OPS), t0 = Date.now(), O = await window.OMR.readScanned(pdf, lib.OPS);
      return { T, O, ms: Date.now() - t0 };
    }, f);
    const { T, O } = r;
    const c = compare(byBar(T, true), byBar(O));
    console.log('==', f, '·', (r.ms / 1000).toFixed(1) + ' s');
    if (process.env.BARS) console.log('   fallos:', JSON.stringify(c.errs));
    console.log('   verdad:', T.voces.filter((v) => !v.acomp).length, 'voces,', T.compas.join('/'), (T.barras || []).length, 'compases · óptico:', O.voces.length, 'voces,', (O.compas || []).join('/'), (O.barras || []).length, 'compases,', O.fiable + ' % cuadran');
    if (process.env.BARS) console.log('   notas de las voces:', c.tot, '· altura en su compás:', pc(c.pitchBar, c.tot), '· altura y momento exactos:', pc(c.exact, c.tot), '· y además duración:', pc(c.durOk, c.tot), '· notas de más:', c.extra);
    let tn = 0, tp = 0, tpd = 0;
    byVoice(T, O).forEach((v) => { tn += v.n; tp += v.p; tpd += v.pd; console.log('   ' + v.nombre.slice(0, 14).padEnd(15), '←', v.a.padEnd(12), 'altura', pc(v.p, v.n).padStart(5), '· altura+duración', pc(v.pd, v.n).padStart(5), '· nota sin octava', pc(v.oct, v.n).padStart(5), '· de más', v.extra); });
    console.log('   TOTAL altura', pc(tp, tn), '· altura+duración', pc(tpd, tn));
    TOT.push([f, tp / tn, tpd / tn]);
    fs.writeFileSync(path.join(tmp, f.replace(/\W+/g, '_') + '.json'), JSON.stringify({ T, O }));
  }
  if (TOT.length > 1) console.log('\nMEDIA altura', Math.round(TOT.reduce((a, x) => a + x[1], 0) / TOT.length * 100) + ' %', '· altura+duración', Math.round(TOT.reduce((a, x) => a + x[2], 0) / TOT.length * 100) + ' %');
} finally { await browser.close(); srv.close(); }
