// Afinador: escucha el micrófono y dice qué nota suena y si está alta o baja. «Dar el La» la hace sonar.
import { h, clear } from './util.js';
import { lib, pref } from './lib.js';
import { oops } from './ui.js';
import { pitch, nota } from './pitch.js';

// o: {resized(alto), close()}
export function tunerPanel(view, o) {
  const box = h('div', { class: 'panel tuner' });
  view.appendChild(box);
  let dead = false, ac = null, an = null, src = null, stream = null, timer = 0, buf = null, bytes = null, last = [], quiet = 0, tone = null;
  const la = () => lib.prefs.la || 440;

  const name = h('div', { class: 'tname', text: '—' });
  const dot = h('i', { class: 'tdot' }), meter = h('div', { class: 'tmeter' }, h('b', { class: 'tmid' }), dot);
  const say = h('div', { class: 'tsay', text: 'Escuchando…' }), hz = h('small', { class: 'thz' });
  const laBtn = h('button', { class: 'flat' });
  const listenBtn = h('button', { class: 'main', click: () => (stream ? stop() : start()) });

  clear(box).appendChild(h('div', null,
    h('div', { class: 'prow' }, h('b', { class: 'ttitle', text: 'Afinador' }), h('span', { class: 'grow' }), listenBtn, h('button', { click: o.close }, 'Cerrar')),
    h('div', { class: 'tbig' }, name, meter, say, hz),
    h('div', { class: 'prow' },
      h('span', { text: 'La de referencia' }),
      h('button', { 'aria-label': 'Bajar el La', click: () => setLa(la() - 1) }, '−'), laBtn,
      h('button', { 'aria-label': 'Subir el La', click: () => setLa(la() + 1) }, '+'),
      h('button', { click: giveLa }, '♪ Dar el La'))));
  paintLa();
  resized();

  function resized() { if (!dead) o.resized(box.offsetHeight); }
  function paintLa() { laBtn.textContent = la() + ' Hz'; listenBtn.textContent = stream ? '■ Dejar de escuchar' : '🎤 Escuchar'; }
  function setLa(v) { pref('la', Math.max(415, Math.min(466, v))).catch(oops); paintLa(); }
  function context() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('este navegador no puede usar sonido');
      ac = new AC();
    }
    if (ac.resume && ac.state !== 'running') ac.resume();
    return ac;
  }

  function start() {
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) { show(null, 'Este iPad no deja que Atril use el micrófono.'); return; }
    let c;
    try { c = context(); } catch (e) { oops(e); return; }
    say.textContent = 'Pidiendo permiso para el micrófono…';
    md.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then((s) => {
      if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s;
      src = c.createMediaStreamSource(s);
      an = c.createAnalyser();
      an.fftSize = 2048;
      src.connect(an);
      buf = new Float32Array(an.fftSize);
      if (!an.getFloatTimeDomainData) bytes = new Uint8Array(an.fftSize);
      last = []; quiet = 0;
      show(null, 'Canta o toca una nota.');
      paintLa();
      timer = setInterval(listen, 70);
    }, (e) => {
      const no = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      show(null, no ? 'No hay permiso para el micrófono. Puedes darlo en Ajustes del iPad › Safari › Micrófono.' : 'No se puede usar el micrófono: ' + (e && e.message || e));
    });
  }
  function stop() {
    clearInterval(timer); timer = 0;
    if (src) { try { src.disconnect(); } catch (e) { /* ya */ } src = null; }
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null; an = null;
    show(null, 'Pulsa «Escuchar» para afinar.');
    paintLa();
  }
  function listen() {
    if (!an || dead) return;
    if (bytes) { an.getByteTimeDomainData(bytes); for (let i = 0; i < bytes.length; i++) buf[i] = (bytes[i] - 128) / 128; } else an.getFloatTimeDomainData(buf);
    const p = pitch(buf, ac.sampleRate, 60, 1400);
    if (!p) { if (++quiet > 6) { last = []; show(null, 'Canta o toca una nota.'); } return; }
    quiet = 0;
    // Mediana de las últimas lecturas: quita saltos sueltos (el ataque de la nota, una octava equivocada).
    last.push(p.f);
    if (last.length > 5) last.shift();
    const f = last.slice().sort((a, b) => a - b)[last.length >> 1];
    show(f);
  }
  // Nota en grande, aguja de −50 a +50 cents y qué hacer.
  function show(f, text) {
    if (!f) { name.textContent = '—'; hz.textContent = ''; dot.style.left = '50%'; box.classList.remove('ok'); say.textContent = text || ''; return; }
    const n = nota(f, la()), c = n.cents, ok = Math.abs(c) <= 5;
    name.textContent = n.nombre;
    dot.style.left = (50 + c) + '%';
    box.classList.toggle('ok', ok);
    const poco = Math.abs(c) <= 20 ? ' un poco' : '';
    say.textContent = ok ? 'Afinado' : c > 0 ? 'Alto (+' + c + ' cents): baja' + poco : 'Bajo (' + c + ' cents): sube' + poco;
    hz.textContent = f.toFixed(1) + ' Hz';
  }
  // Diapasón: el La de referencia durante 2 s, con un sonido limpio.
  function giveLa() {
    let c;
    try { c = context(); } catch (e) { oops(e); return; }
    if (tone) { try { tone.stop(0); } catch (e) { /* ya */ } }
    const os = c.createOscillator(), g = c.createGain(), t = c.currentTime + 0.02;
    os.frequency.value = la();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25, t + 0.05); g.gain.setValueAtTime(0.25, t + 1.8); g.gain.linearRampToValueAtTime(0, t + 2);
    os.connect(g); g.connect(c.destination);
    os.start(t); os.stop(t + 2.05);
    tone = os;
  }

  start();
  return {
    refresh: () => null,
    destroy: () => {
      dead = true; stop();
      if (tone) { try { tone.stop(0); } catch (e) { /* ya */ } }
      if (box.parentNode) box.parentNode.removeChild(box);
      if (ac && ac.close) ac.close().catch(() => null);
    },
  };
}
