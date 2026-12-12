import { azarDeVoces } from './voces/azar.js';

const RATE = 20000, DURATION = 3.2;
const TAU = 2 * Math.PI;
const pot = [[426, 1, .24], [963, .68, .18], [1817, .46, .12], [3013, .21, .068]];
const tray = [[168, .93, .13], [473, .72, .117], [814, .49, .08], [1651, .27, .05]];

// Una sola toma para todo el gesto. El cucharón parte a la izquierda del
// mostrador y la taza, un poco a la derecha, se acerca con la bandeja.
function serving(ctx) {
  const buffer = ctx.createBuffer(2, RATE * DURATION, RATE);
  const l = buffer.getChannelData(0), r = buffer.getChannelData(1);
  const random = azarDeVoces(0x5ac0c0);
  function add(i, x, pan) {
    l[i] += x * (1 - pan);
    r[i] += x * (1 + pan);
  }

  // Los modos de la lámina no son armónicos. El borde agudo pierde energía
  // antes que el cuerpo metálico y el primer contacto lleva un ataque seco.
  function touch(at, pan, level, modes, pitch = 1) {
    const start = Math.round(at * RATE);
    for (const [hz, weight, duration] of modes) {
      const n = Math.round(duration * RATE), step = TAU * hz * pitch / RATE;
      for (let i = 0; i < n && start + i < l.length; i++) {
        const envelope = Math.min(1, i / 16) * (1 - i / n) ** 4;
        add(start + i, level * weight * Math.sin(i * step) * envelope, pan);
      }
    }
    for (let i = 0; i < 240; i++) {
      add(start + i, (random() - .5) * level * Math.min(1, i / 8) * (1 - i / 240) ** 3, pan);
    }
  }

  // El caldo se desprende del cucharón y rompe en burbujas al golpear la
  // taza. Cada una sube de tono y las pequeñas se extinguen más rápido.
  function liquid(at, length, pan, level, count) {
    const start = Math.round(at * RATE), size = Math.round(length * RATE);
    let low = 0, high = 0, grain = 0;
    for (let i = 0; i < size; i++) {
      const u = i / size;
      high += (.32 + .21 * u) * (random() * 2 - 1 - high);
      low += .077 * (high - low);
      grain += .015 * (random() - .5 - grain);
      const flow = Math.min(1, i / 920, (size - i) / 2370) * (1 + 7 * grain);
      add(start + i, level * flow * (high - low), pan);
    }
    for (let j = 0; j < count; j++) {
      const u = random(), offset = start + Math.round(u * (size - 430));
      const hz = (346 + 1340 * random() ** 2) * (1 + .54 * u);
      const n = Math.round(410 - hz * .11);
      const gain = level * (.42 + .73 * random());
      const side = pan + (random() - .5) * .24;
      for (let i = 0; i < n; i++) {
        const v = i / n, phase = TAU * hz * i / RATE * (1 + .21 * v);
        add(offset + i, gain * Math.sin(phase) * Math.min(1, i / 9) * (1 - v) ** 3, side);
      }
    }
  }

  // Un roce corto precede al golpe del cucharón contra el labio de la olla.
  const rubAt = Math.round(.092 * RATE);
  let rub = 0;
  for (let i = 0; i < RATE * .109; i++) {
    const white = 2 * random() - 1;
    rub += .52 * (white - rub);
    add(rubAt + i, .024 * (white - rub) * Math.sin(Math.PI * i / (RATE * .109)), -.24);
  }
  touch(.13, -.24, .061, pot);
  touch(.157, -.22, .022, pot, 1.038);
  liquid(.27, .208, -.21, .048, 18);
  liquid(1.34, .66, .128, .068, 73);

  // La fricción aumenta cuando la bandeja coge velocidad. Los pequeños
  // enganches hacen vibrar la chapa y la vajilla hasta que vuelve a apoyarse.
  touch(2.224, .15, .041, tray);
  const slideAt = Math.round(2.22 * RATE);
  let low = 0, high = 0, grain = 0;
  for (let i = 0; i < RATE * .86; i++) {
    const u = i / (RATE * .86), speed = Math.sin(Math.PI * u);
    high += (.29 + .21 * speed) * (random() * 2 - 1 - high);
    low += .108 * (high - low);
    grain *= .974;
    if (random() < .008) grain = random();
    const slide = speed * (.035 + .059 * grain) * (high - low);
    add(slideAt + i, slide, .15 - .11 * u);
  }
  for (const t of [2.32, 2.57, 2.64, 2.86]) touch(t, .1, .016, tray, .97 + .06 * random());
  touch(3.02, -.24, .056, pot, .993);
  touch(3.078, .038, .073, tray);
  touch(3.101, .055, .032, tray, 1.04);
  // Primera reflexión sobre el mesón, muy corta y en el lado opuesto.
  for (let i = l.length - 1; i >= 258; i--) {
    l[i] += .106 * r[i - 249];
    r[i] += .093 * l[i - 258];
    const tail = Math.min(1, (l.length - 1 - i) / 300);
    l[i] *= tail;
    r[i] *= tail;
  }
  return buffer;
}

export class LunchAudio {
  play(audio) {
    const { howler } = audio, ctx = howler?.ctx;
    if (this.source || this.pending || !ctx?.createBuffer || !howler.masterGain) return false;
    const start = performance.now();
    // Howler solo contabiliza sus propios bancos. Devolverle el reposo del
    // menú también si la entrega se canceló durante el desbloqueo del audio.
    const rest = () => {
      if (audio._paused && !this.source && !this.pending) howler._autoSuspend?.();
    };
    const begin = () => {
      const fx = audio._fx('effects', 'lunch');
      if (!fx || fx.ctx !== ctx) return false;
      this.buffer ??= serving(ctx);
      const source = ctx.createBufferSource();
      source.buffer = this.buffer;
      source.connect(fx.out);
      source.onended = () => {
        source.onended = null;
        source.disconnect();
        if (this.source === source) this.source = null;
        rest();
      };
      this.source = source;
      try { source.start(ctx.currentTime, (performance.now() - start) / 1000); }
      catch { source.onended(); return false; }
      return true;
    };

    // En el menú Howler puede haber suspendido su contexto compartido.
    // Reanudar en el clic y descartar respuestas tardías o canceladas.
    if (ctx.state === 'running') {
      howler._autoResume?.();
      return begin();
    }
    if (ctx.state !== 'suspended' || !ctx.resume) return false;
    const wake = ctx.resume(), request = {};
    this.pending = request;
    wake.then(() => {
      if (this.pending !== request) return rest();
      this.pending = null;
      if (performance.now() - start >= 280 || !begin()) rest();
    }).catch(() => { if (this.pending === request) this.pending = null; });
    return true;
  }

  stop() {
    this.pending = null;
    const source = this.source;
    if (!source) return;
    source.stop();
    source.onended?.();
  }
}
