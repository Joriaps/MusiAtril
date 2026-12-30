// Sonido de diapasón, copiado de uno real (se midió la grabación CC0 «Tuning-fork-440Hz.ogg» de Wikimedia Commons): tono
// casi puro que tarda mucho en apagarse, la octava a −33 dB y el timbre del acero a 6,13 y 11,67 veces la nota, que muere
// en medio segundo (aquí un poco más presente). En las graves, la octava y la doceava suben: el altavoz del iPad apenas da
// el fundamental. Lo usan el afinador y «Dar los tonos».

export function newContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw new Error('este navegador no puede usar sonido');
  return new AC();
}
// Hace sonar f (Hz) en el momento t del contexto c. Devuelve {out, os: [[oscilador, veces la nota]]}.
export function strike(c, f, t) {
  const low = Math.max(0, Math.min(1, (350 - f) / 200)), out = c.createGain(), mine = { out, os: [] };
  out.gain.value = 1;
  out.connect(c.destination);
  // El de verdad suena casi medio minuto; aquí, 3 s como mucho: desde 1,8 s se apaga sin corte.
  out.gain.setValueAtTime(1, t + 1.8); out.gain.setTargetAtTime(0, t + 1.8, 0.25);
  // [veces la nota, volumen, cuánto tarda en apagarse (s)]
  [[1, 0.1, 5.8], [2, 0.0022 + 0.04 * low, 2.6], [3, 0.016 * low, 1.8], [6.13, 0.009, 0.36], [11.67, 0.0008, 0.28]].forEach((p) => {
    if (!p[1] || f * p[0] > 12000) return;
    const o1 = c.createOscillator(), g = c.createGain();
    o1.frequency.value = f * p[0];
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(p[1], t + 0.012); // entrada suave, sin golpe seco
    g.gain.setTargetAtTime(0, t + 0.014, p[2]);
    o1.connect(g); g.connect(out);
    o1.start(t); o1.stop(t + Math.min(3, p[2] * 7));
    mine.os.push([o1, p[0]]);
  });
  return mine;
}
// Apagar con la mano: se corta en un momento, sin chasquido.
export function damp(c, x) {
  const t = c.currentTime;
  x.out.gain.cancelScheduledValues(t);
  x.out.gain.setTargetAtTime(0, t, 0.02);
  x.os.forEach((p) => { try { p[0].stop(t + 0.15); } catch (e) { /* ya */ } });
}
