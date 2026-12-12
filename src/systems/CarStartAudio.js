import { azarDeVoces } from './voces/azar.js';

const RATE = 24000;
const FIRE = .305;

// El cilindro gira por dos muescas, entra el solenoide y la llave vuelve
// al soltarla. Un solo búfer mono incluye el esfuerzo entre compresiones
// y las primeras vueltas en las que el motor ya gira por sí solo.
function starterBuffer(ctx) {
  const buffer = ctx.createBuffer(1, RATE * .54, RATE);
  const data = buffer.getChannelData(0), random = azarDeVoces(0x331d);
  const tau = 2 * Math.PI;
  for (const [at, freq, level] of [[0, 1780, .074], [.042, 996, .081], [.089, 318, .11], [.369, 1340, .063]]) {
    const start = Math.round(at * RATE);
    for (let i = 0; i < RATE * .04; i++) {
      const p = tau * freq * i / RATE;
      const ring = Math.sin(p) + .46 * Math.sin(2.73 * p) + 1.1 * (random() - .5);
      data[start + i] += level * ring * Math.min(1, i / 12) * (1 - i / (RATE * .04)) ** 4;
    }
  }
  const start = Math.round(.097 * RATE);
  let phase = 0, gear = 0, rough = 0;
  for (let i = start; i < data.length; i++) {
    const t = i / RATE, crank = Math.min(1, (i - start) / (RATE * .13));
    const fire = Math.max(0, Math.min(1, (t - FIRE) / .06));
    const compression = .5 + .5 * Math.cos(phase);
    const rpm = (7 + 4.4 * crank) * (1 - .26 * compression);
    phase += tau / RATE * ((1 - fire) * rpm + fire * (32 + 16 * Math.exp(-12 * (t - FIRE))));
    gear += tau / RATE * (36 * rpm + 61 + 5 * (random() - .5));
    const noise = 2 * random() - 1;
    rough += .19 * (noise - rough);
    const whir = .033 * Math.sin(gear) + .014 * Math.sin(2 * gear) + .061 * rough + .014 * noise;
    const starter = whir * (1 - fire) * (.58 + .58 * compression);
    const body = Math.sin(phase) + .74 * Math.sin(2 * phase) + .44 * Math.sin(3 * phase) + 1.6 * rough;
    const engine = fire * .067 * body * (1 - (t - FIRE) / .24);
    data[i] += (starter + engine) * Math.min(1, (i - start) / 360, (data.length - 1 - i) / 860);
  }
  return buffer;
}

/** El arranque usa el canal de Tráfico y entrega el relevo a los bucles de Howler. */
export class CarStartAudio {
  play({ ctx, out }, car) {
    if (this.current?.car === car) return false;
    const model = car.vehicle.model;
    const diesel = model === 'buseta' || model === 'pickup' || model === 'furgon';
    const rate = diesel ? .84 : 1.07 - .12 * Math.min(1, Math.max(0, (car.length - 3.55) / 1.55));
    this.buffer ??= starterBuffer(ctx);
    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    source.playbackRate.value = rate;
    source.connect(out);
    this.stop();
    // Dejar pasar el golpe de la puerta. El reloj de audio tampoco avanza si
    // se suspende el contexto, y no quedan temporizadores al salir o pausar.
    const at = ctx.currentTime + .103;
    this.current = { car, ctx, source, fireAt: at + FIRE / rate };
    source.onended = () => {
      source.onended = null;
      source.disconnect();
      if (this.current?.source === source) this.current = null;
    };
    try { source.start(at); }
    catch { source.onended(); return false; }
    return true;
  }

  stop() {
    const source = this.current?.source;
    if (!source) return;
    source.stop();
    source.onended?.();
  }
}
