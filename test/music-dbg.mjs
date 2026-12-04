// Vuelca símbolos, verticales y rellenos pequeños de una zona: node test/music-dbg.mjs pdf página x0 x1 pentagrama
import fs from 'fs';
import { createRequire } from 'module';
import { readPage } from '../src/js/music.js';
const require = createRequire(import.meta.url);
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
const [file, pg, x0, x1, k] = process.argv.slice(2);
const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
const page = await pdf.getPage(+pg), P = await readPage(page, pdfjs.OPS), S = P.staves[+k || 0];
console.log('pentagrama', S.top.toFixed(1), S.bot.toFixed(1), 'sp', S.sp.toFixed(2), JSON.stringify(S.label));
P.glyphs.filter((g) => g.staff === S && g.x > +x0 && g.x < +x1).sort((a, b) => a.x - b.x).forEach((g) => console.log('símbolo', g.c.toString(16), g.font, g.x.toFixed(1), g.y.toFixed(1)));
P.V.filter((v) => v.x > +x0 && v.x < +x1 && v.y1 > S.bot - 15 && v.y0 < S.top + 15).forEach((v) => console.log('vertical', v.x.toFixed(1), v.y0.toFixed(1), v.y1.toFixed(1), v.w.toFixed(2)));
P.beams.filter((b) => b.x1 > +x0 && b.x0 < +x1 && b.y1 > S.bot - 15 && b.y0 < S.top + 15).forEach((b) => console.log('barra', b.x0.toFixed(1), b.x1.toFixed(1), b.y0.toFixed(1), b.y1.toFixed(1), 'grosor', b.thick.toFixed(2)));
P.arcs.filter((a) => a.x1 > +x0 && a.x0 < +x1 && a.y > S.bot - 15 && a.y < S.top + 15).forEach((a) => console.log('arco', a.x0.toFixed(1), a.x1.toFixed(1), a.y.toFixed(1)));
