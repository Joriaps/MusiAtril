// Revisión del lector de notas: compases que cuadran por voz y last.json para dibujar lo leído sobre la página.
// Uso: node test/music-check.mjs archivo.pdf [salida.json]
import fs from 'fs';
import { createRequire } from 'module';
import { readPage, analyseAll, tempoOf } from '../src/js/music.js';
const require = createRequire(import.meta.url);
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
const [file, out] = process.argv.slice(2);
const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
const pages = [];
for (let p = 1; p <= pdf.numPages; p++) pages.push(await readPage(await pdf.getPage(p), pdfjs.OPS));
const r = analyseAll(pages), full = r.beats * 4 / r.beatType;
console.log('tempo', JSON.stringify(tempoOf(pages.filter((P) => P.systems.length)[0], r.beats, r.beatType)), '· compás', r.beats + '/' + r.beatType, '· anacrusa', r.pickup, '· repeticiones', JSON.stringify(r.repeats), '· casillas', JSON.stringify(r.voltas));
let all = 0, good = 0;
Object.keys(r.voices).sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || (a < b ? -1 : 1)).forEach((v) => {
  const k = Object.keys(r.barSum).filter((x) => x.startsWith(v + '|'));
  const bad = k.filter((x) => Math.abs(r.barSum[x] - full) > 0.01 && !(r.pickup && x.endsWith('|' + r.first + ':0') && Math.abs(r.barSum[x] - r.pickup) < 0.01));
  all += k.length; good += k.length - bad.length;
  const sys0 = [].concat(...pages.map((P) => P.systems)).sort((a, b) => b.length - a.length)[0] || [], labels = sys0[parseInt(v, 10)];
  console.log(v.padEnd(4), (labels && labels.label || '').slice(0, 20).padEnd(20), (k.length ? k.length - bad.length + '/' + k.length : '—').padEnd(8), bad.slice(0, 10).map((x) => x.slice(x.indexOf('|') + 1) + '=' + r.barSum[x]).join(' '));
});
console.log('compases que cuadran: ' + good + ' de ' + all + ' (' + Math.round(good / (all || 1) * 100) + ' %)');
fs.writeFileSync(out || 'C:/Users/jmpsa/Documents/Claude/LectorNotasPrueba/last.json', JSON.stringify(r));
