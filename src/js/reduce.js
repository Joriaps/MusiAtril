// «Reducir tamaño»: las partituras escaneadas se guardan en blanco y negro (1 bit por punto) con la compresión de los
// faxes (CCITT grupo 4, sin pérdida), en el mismo sitio de la página. Cada imagen se amplía como la amplía el lector de
// notas (pentagramas de unos 24 puntos entre líneas) y pasa a blanco y negro con su mismo umbral: así el lector ve lo
// mismo que con el original y los bordes salen suaves aunque el escaneo sea de poca resolución. Sin DOM: se prueba en Node.
import { binarize, inkToKeep } from './omr.js';
import { shrink } from './omrscore.js';

// --- Códigos de longitud de tramo (UIT-T T.4): terminación 0–63 y relleno de 64 en 64.
const WT = '00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100';
const WM = '11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011';
const BT = '0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111';
const BM = '0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101';
const XM = '00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111'; // 1792–2560, iguales en los dos colores
const codes = (s) => s.split(' ').map((c) => [parseInt(c, 2), c.length]);
const TERM = [codes(WT), codes(BT)], MAKE = [codes(WM), codes(BM)], XMAKE = codes(XM);
const V = [[2, 7], [2, 6], [2, 3], [1, 1], [3, 3], [3, 6], [3, 7]]; // V_L3 … V0 … V_R3 (a1 − b1 de −3 a 3)

function bitWriter(cap) {
  let buf = new Uint8Array(cap), pos = 0, acc = 0, n = 0;
  return {
    put(code, len) {
      acc = (acc << len) | code; n += len;
      while (n >= 8) {
        if (pos >= buf.length) { const b = new Uint8Array(buf.length * 2); b.set(buf); buf = b; }
        buf[pos++] = (acc >>> (n - 8)) & 255; n -= 8;
      }
      acc &= (1 << n) - 1;
    },
    end() { if (n) this.put(0, 8 - n); return buf.subarray(0, pos); },
  };
}

function run(bw, len, color) {
  while (len >= 2560) { bw.put(XMAKE[12][0], XMAKE[12][1]); len -= 2560; }
  if (len >= 64) {
    const k = len >> 6, c = k <= 27 ? MAKE[color][k - 1] : XMAKE[k - 28];
    bw.put(c[0], c[1]); len &= 63;
  }
  bw.put(TERM[color][len][0], TERM[color][len][1]);
}

// Cambios de color de una fila (posiciones donde empieza otro color; el primero siempre pasa a negro) + dos topes en w.
function changes(bits, off, w, out) {
  let n = 0, prev = 0;
  for (let x = 0; x < w; x++) { const v = bits[off + x]; if (v !== prev) { out[n++] = x; prev = v; } }
  out[n] = w; out[n + 1] = w; out[n + 2] = w;
  return n;
}

// bits: 1 = negro, una fila tras otra. Devuelve el flujo CCITT G4 (K −1, BlackIs1 false) con su fin de bloque.
export function g4(bits, w, h) {
  const bw = bitWriter(Math.max(1024, (w * h) >> 5));
  let ref = new Int32Array(w + 3), cur = new Int32Array(w + 3);
  ref[0] = ref[1] = ref[2] = w; // fila imaginaria toda en blanco
  for (let y = 0; y < h; y++) {
    changes(bits, y * w, w, cur);
    let a0 = -1, c = 0, ia = 0, ib = 0;
    while (a0 < w) {
      while (cur[ia] <= a0) ia++;
      const a1 = cur[ia];
      // b1: primer cambio de la fila de arriba a la derecha de a0 hacia el color contrario al de a0
      while (ib > 0 && ref[ib - 1] > a0) ib--; // tras un vertical a la izquierda puede tocar uno anterior
      while (ref[ib] <= a0 && ref[ib] < w) ib++;
      if ((ib & 1) !== c && ref[ib] < w) ib++;
      const b1 = ref[ib], b2 = b1 < w ? ref[ib + 1] : w;
      if (b2 < a1) { bw.put(1, 4); a0 = b2; continue; } // pase
      const d = a1 - b1;
      if (d >= -3 && d <= 3) { bw.put(V[d + 3][0], V[d + 3][1]); a0 = a1; c ^= 1; continue; }
      const a2 = cur[ia + 1]; // horizontal: dos tramos
      bw.put(1, 3);
      run(bw, a1 - Math.max(a0, 0), c);
      run(bw, a2 - a1, c ^ 1);
      a0 = a2;
    }
    const t = ref; ref = cur; cur = t;
  }
  bw.put(1, 12); bw.put(1, 12);
  return bw.end();
}

// --- PDF mínimo: una página por página original, con sus imágenes en blanco y negro.
// pages: [{view: [x0, y0, x1, y1], rotate, images: [{w, h, data, m: [a, b, c, d, e, f]}]}]
export function writePdf(pages) {
  const parts = [], offs = [];
  let size = 0;
  const enc = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
  const add = (b) => { parts.push(b); size += b.length; };
  const num = (v) => { const r = Math.round(v * 10000) / 10000; return String(Object.is(r, -0) ? 0 : r); };
  const obj = (n, head, stream) => {
    offs[n] = size;
    add(enc(n + ' 0 obj\n' + head + (stream ? '\nstream\n' : '\nendobj\n')));
    if (stream) { add(stream); add(enc('\nendstream\nendobj\n')); }
  };
  add(enc('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'));
  let next = 3;
  const kids = [];
  pages.forEach((p) => {
    const pn = next++, cn = next++, ims = p.images.map(() => next++);
    kids.push(pn);
    const xo = p.images.map((im, i) => '/I' + i + ' ' + ims[i] + ' 0 R').join(' ');
    obj(pn, '<< /Type /Page /Parent 2 0 R /MediaBox [' + p.view.map(num).join(' ') + ']' + (p.rotate ? ' /Rotate ' + p.rotate : '') +
      ' /Resources << /XObject << ' + xo + ' >> >> /Contents ' + cn + ' 0 R >>');
    const content = enc(p.images.map((im, i) => 'q ' + im.m.map(num).join(' ') + ' cm /I' + i + ' Do Q').join('\n') + '\n');
    obj(cn, '<< /Length ' + content.length + ' >>', content);
    p.images.forEach((im, i) => obj(ims[i], '<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h +
      ' /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns ' + im.w + ' /Rows ' + im.h +
      ' /BlackIs1 false >> /Length ' + im.data.length + ' >>', im.data));
  });
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [' + kids.map((k) => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>');
  const xref = size;
  let t = 'xref\n0 ' + next + '\n0000000000 65535 f \n';
  for (let i = 1; i < next; i++) t += ('000000000' + offs[i]).slice(-10) + ' 00000 n \n';
  add(enc(t + 'trailer\n<< /Size ' + next + ' /Root 1 0 R /Info << /Producer (Atril: reducido a blanco y negro) >> >>\nstartxref\n' + xref + '\n%%EOF\n'));
  const out = new Uint8Array(size);
  let at = 0;
  parts.forEach((b) => { out.set(b, at); at += b.length; });
  return out;
}

// --- Qué hay en una página: solo imágenes (y texto invisible de OCR) → se puede reducir.
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export function survey(ol, OPS) {
  const out = { images: [], other: 0, text: 0, paths: 0 };
  const TEXT = [OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText];
  const OTHER = [OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat,
    OPS.paintSolidColorImageMask, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup, OPS.paintJpegXObject, OPS.shadingFill];
  let m = [1, 0, 0, 1, 0, 0], mode = 0, annot = 0;
  const st = [], modes = [];
  for (let i = 0; i < ol.fnArray.length; i++) {
    const f = ol.fnArray[i], a = ol.argsArray[i];
    if (f === OPS.save) { st.push(m); modes.push(mode); } else if (f === OPS.restore) { m = st.pop() || m; mode = modes.length ? modes.pop() : mode; } else if (f === OPS.transform) m = mul(m, a);
    else if (f === OPS.paintFormXObjectBegin) { st.push(m); modes.push(mode); if (a && a[0]) m = mul(m, a[0]); } else if (f === OPS.paintFormXObjectEnd) { m = st.pop() || m; mode = modes.length ? modes.pop() : mode; }
    else if (f === OPS.beginAnnotation) annot++; else if (f === OPS.endAnnotation) annot--;
    else if (f === OPS.setTextRenderingMode) mode = a[0];
    else if (TEXT.indexOf(f) >= 0) { if ((mode & 3) !== 3) out.text++; } else if (f === OPS.constructPath) out.paths++;
    else if (OTHER.indexOf(f) >= 0) out.other++;
    else if (f === OPS.paintImageXObject) { if (annot) out.other++; else out.images.push({ id: a[0], m: m.slice() }); }
  }
  return out;
}

// Gris de una imagen tal como la da PDF.js (1 bit, RGB o RGBA sobre blanco).
export function grayOf(im) {
  const n = im.width * im.height, g = new Uint8Array(n), d = im.data;
  if (im.kind === 1) {
    const row = (im.width + 7) >> 3;
    for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) g[y * im.width + x] = (d[y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
  } else if (im.kind === 2) {
    for (let i = 0; i < n; i++) g[i] = (d[i * 3] * 0.3 + d[i * 3 + 1] * 0.59 + d[i * 3 + 2] * 0.11) | 0;
  } else {
    for (let i = 0; i < n; i++) { const a = d[i * 4 + 3] / 255; g[i] = ((d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) * a + 255 * (1 - a)) | 0; }
  }
  return { w: im.width, h: im.height, g };
}

// Una página → {view, rotate, images} o {skip: motivo}. Las imágenes pequeñas (sellos, logos) también se pasan a blanco y negro.
export function reducePage(pg, OPS) {
  return pg.getOperatorList().then((ol) => {
    const s = survey(ol, OPS);
    if (s.other || s.text || s.paths > 2) return { skip: 'tiene texto o dibujos' };
    const images = [];
    for (let k = 0; k < s.images.length; k++) {
      let im = null;
      try { im = pg.objs.get(s.images[k].id); } catch (e) { im = null; }
      if (!im || !im.data || !(im.kind >= 1 && im.kind <= 3)) return { skip: 'imagen que no se puede leer' };
      const g = grayOf(im), bin = g.w * g.h > 250000 ? inkToKeep(shrink(g)) : binarize(g);
      images.push({ w: bin.w, h: bin.h, data: g4(bin.b, bin.w, bin.h), m: s.images[k].m, px: bin.w * bin.h });
    }
    return { view: pg.view.slice(), rotate: pg.rotate || 0, images, big: images.some((i) => i.px > 250000) };
  });
}

// Todo el PDF. onPage(i, n) para el progreso; stopped() para cancelar; limit: bytes a partir de los que no compensa (se
// corta en cuanto se ve venir: los escaneos ya guardados en blanco y negro, p. ej. en JBIG2, no bajan). → {data, pages}.
export function reducePdf(pdf, OPS, onPage, stopped, limit) {
  const pages = [];
  let big = 0, bytes = 0;
  const step = (i) => {
    if (i > pdf.numPages) return Promise.resolve();
    if (stopped && stopped()) { const e = new Error('Cancelado'); e.cancelled = true; return Promise.reject(e); }
    if (onPage) onPage(i, pdf.numPages);
    return pdf.getPage(i).then((pg) => reducePage(pg, OPS).then((r) => {
      try { pg.cleanup(); } catch (e) { /* aún en uso */ }
      if (r.skip) { const e = new Error(r.skip); e.skip = r.skip; e.page = i; throw e; }
      if (r.big) big++;
      pages.push(r);
      r.images.forEach((im) => { bytes += im.data.length + 200; });
      if (limit && (bytes > limit || (i >= 3 && bytes / i * pdf.numPages > limit * 1.15))) { const e = new Error('ya está bien comprimida'); e.small = true; throw e; }
      // Las imágenes ya leídas se sueltan cada pocas páginas (obras largas en el iPad).
      return (i % 10 === 0 && pdf.cleanup ? pdf.cleanup().catch(() => null) : Promise.resolve()).then(() => step(i + 1));
    }));
  };
  return step(1).then(() => {
    if (!big) { const e = new Error('no es una partitura escaneada'); e.skip = e.message; throw e; }
    return { data: writePdf(pages), pages: pages.length };
  });
}
