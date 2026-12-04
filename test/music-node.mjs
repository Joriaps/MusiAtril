// Prueba del lector de notas en Node con PDFs reales: node test/music-node.mjs carpeta [archivo…]
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { readScore } from '../src/js/music.js';
const require = createRequire(import.meta.url);
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
const [dir, ...files] = process.argv.slice(2);
for (const f of files) {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(path.join(dir, f))), verbosity: 0 }).promise;
  const t = Date.now(), s = await readScore(pdf, pdfjs.OPS);
  console.log(f.padEnd(40), (s.fiable ?? '-') + ' %', '· tempo', s.bpm, '·', s.voces.map((v) => v.nombre + ' ' + v.notas.length).join(', '), '·', Date.now() - t, 'ms');
}
