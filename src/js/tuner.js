// Afinador: escucha el micrófono y dice qué nota suena y si está alta o baja. «Dar la nota» hace sonar la elegida (el La, al abrir).
import { h, clear } from './util.js';
import { lib, pref } from './lib.js';
import { oops } from './ui.js';
import { pitch, nota } from './pitch.js';
import { newContext, strike, damp } from './fork.js';

// o: {resized(alto), close()}
export function tunerPanel(view, o) {
  const box = h('div', { class: 'panel tuner' });
  view.appendChild(box);
  let dead = false, ac = null, an = null, src = null, stream = null, timer = 0, buf = null, bytes = null, last = [], quiet = 0, tone = null, asking = false, back = false;
  const LA = 440, la = () => lib.prefs.la || LA;
  let dar = 69; // nota que se da (69 = La)
  const hzDe = (m) => la() * Math.pow(2, (m - 69) / 12);

  const name = h('div', { class: 'tname', text: '—' });
  const dot = h('i', { class: 'tdot' }), meter = h('div', { class: 'tmeter' }, h('b', { class: 'tmid' }), dot);
  const say = h('div', { class: 'tsay', text: 'Escuchando…' }), hz = h('small', { class: 'thz' });
  const laTxt = h('b', { class: 'tval' }), darTxt = h('b', { class: 'tval' });
  const reset = h('button', { click: () => setLa(LA) }, 'Restablecer ' + LA);
  const listenBtn = h('button', { class: 'main', click: () => (stream ? stop() : start()) });

  clear(box).appendChild(h('div', null,
    h('div', { class: 'prow' }, h('b', { class: 'ttitle', text: 'Afinador' }), h('span', { class: 'grow' }), listenBtn, h('button', { click: o.close }, 'Cerrar')),
    h('div', { class: 'tbig' }, name, meter, say, hz),
    h('div', { class: 'prow' },
      h('span', { class: 'tlab', text: 'Dar una nota' }),
      h('button', { 'aria-label': 'Nota más grave', click: () => setDar(dar - 1) }, '−'), darTxt,
      h('button', { 'aria-label': 'Nota más aguda', click: () => setDar(dar + 1) }, '+'),
      h('button', { click: give }, '♪ Dar la nota')),
    h('div', { class: 'prow' },
      h('span', { class: 'tlab', text: 'La de referencia' }),
      h('button', { 'aria-label': 'Bajar el La', click: () => setLa(la() - 1) }, '−'), laTxt,
      h('button', { 'aria-label': 'Subir el La', click: () => setLa(la() + 1) }, '+'),
      reset, h('small', { text: 'Lo normal es ' + LA + ' Hz' }))));
  paintLa();
  resized();

  function resized() { if (!dead) o.resized(box.offsetHeight); }
  function paintLa() {
    laTxt.textContent = la() + ' Hz';
    darTxt.textContent = nota(hzDe(dar), la()).nombre + ' · ' + Math.round(hzDe(dar)) + ' Hz';
    reset.classList.toggle('hidden', la() === LA);
    listenBtn.textContent = stream ? '■ Dejar de escuchar' : '🎤 Escuchar';
  }
  // Al cambiar el La cambian todas las notas: la que esté sonando se mueve con él.
  function setLa(v) { pref('la', Math.max(415, Math.min(466, v))).catch(oops); paintLa(); if (tone) tone.os.forEach((p) => { p[0].frequency.value = hzDe(dar) * p[1]; }); }
  function setDar(m) { dar = Math.max(48, Math.min(84, m)); paintLa(); give(); }
  function context() {
    if (!ac) ac = newContext();
    if (ac.resume && ac.state !== 'running') ac.resume();
    return ac;
  }

  function start() {
    if (asking || stream) return;
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) { show(null, 'Este iPad no deja que Atril use el micrófono.'); return; }
    let c;
    try { c = context(); } catch (e) { oops(e); return; }
    asking = true;
    say.textContent = 'Pidiendo permiso para el micrófono…';
    md.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then((s) => {
      asking = false;
      // Cerrado o en segundo plano mientras se pedía permiso: no se deja el micrófono abierto.
      if (!dead && document.hidden) back = true;
      if (dead || document.hidden) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s;
      // iOS para el sonido mientras sale la pregunta del permiso: se reanuda.
      context();
      s.getTracks().forEach((t) => { t.onended = () => { if (stream === s) { stop(); show(null, 'El micrófono se ha cortado. Pulsa «Escuchar».'); } }; });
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
    }).catch((e) => {
      asking = false;
      if (dead) return;
      if (stream) stop();
      const no = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      show(null, no ? 'No hay permiso para el micrófono. Pulsa «Escuchar» y elige «Permitir». Si no lo pregunta, míralo en los Ajustes del iPad, en Safari › Micrófono.' : 'No se puede usar el micrófono: ' + (e && e.message || e));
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
    // Una llamada o Siri interrumpen el sonido: se intenta seguir.
    if (ac.state !== 'running') { if (ac.resume) ac.resume().catch(() => null); return; }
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
  function give() {
    let c;
    try { c = context(); } catch (e) { oops(e); return; }
    hush();
    const mine = strike(c, hzDe(dar), c.currentTime + 0.02);
    mine.os[0][0].onended = () => { if (tone === mine) tone = null; };
    tone = mine;
  }
  function hush() { if (tone) { damp(ac, tone); tone = null; } }

  // Al salir de Atril se apaga el micrófono; al volver, si estaba escuchando, sigue.
  function onHide() {
    if (document.hidden) { if (stream) { back = true; stop(); } } else if (back) { back = false; start(); }
  }
  document.addEventListener('visibilitychange', onHide);

  start();
  return {
    refresh: () => null,
    destroy: () => {
      dead = true; stop();
      document.removeEventListener('visibilitychange', onHide);
      if (box.parentNode) box.parentNode.removeChild(box);
      if (ac && ac.close) ac.close().catch(() => null);
    },
  };
}
