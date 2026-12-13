// Proceso aparte del navegador para las partituras escaneadas: recibe la imagen de cada página, la analiza y, cuando
// se le pide, devuelve la partitura de lo analizado hasta ahora. Así el análisis no para la música.
import { fromImage, shrink, BLANK, scoreFromAnalyses } from './omrscore.js';
import { analysePage } from './omrpage.js';

const As = [];
self.onmessage = (e) => {
  const d = e.data;
  try {
    if (d.type === 'page') {
      const img = d.raw ? fromImage(d.raw) : d.gray ? shrink(d.gray) : null;
      if (img) img.place = d.place;
      As.push(analysePage(img || BLANK)); // sin imagen: página vacía (así los números de página cuadran)
      self.postMessage({ id: d.id });
    } else if (d.type === 'score') {
      self.postMessage({ id: d.id, s: As.length ? scoreFromAnalyses(As).s : { voces: [] } });
    }
  } catch (err) {
    self.postMessage({ id: d.id, error: String((err && err.message) || err) });
  }
};
