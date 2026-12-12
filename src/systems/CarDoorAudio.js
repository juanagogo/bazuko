import { voicePan } from './voiceVariety.js';
import { azarDeVoces } from './voces/azar.js';

const RATE = 24000;

// Cada contacto excita la chapa y una banda de ruido. Al soltar la manija hay
// dos clics separados. Al cerrar, la goma amortigua la puerta antes de que
// encaje el pestillo y la carrocería siga vibrando unas décimas.
function doorBuffer(ctx, closing) {
  const buffer = ctx.createBuffer(1, RATE * (closing ? .27 : .18), RATE);
  const data = buffer.getChannelData(0);
  const random = azarDeVoces(closing ? 0x7ac3 : 0x5a93);
  function strike(offset, duration, frequency, body, rattle) {
    const start = Math.round(offset * RATE), count = Math.round(duration * RATE);
    const increment = 2 * Math.PI * frequency / RATE;
    let low = 0, high = 0;
    for (let i = 0; i < count; i++) {
      const u = i / count, phase = increment * i * (1 - .08 * u);
      const pressure = Math.min(1, i / 18) * (1 - u) ** 4;
      const noise = 2 * random() - 1;
      high += .56 * (noise - high);
      low += .11 * (high - low);
      const panel = .6 * Math.sin(phase) + .34 * Math.sin(1.63 * phase) + .21 * Math.sin(2.77 * phase);
      data[start + i] += pressure * (body * (panel + low) + rattle * (high - low) * (1 - u) ** 2);
    }
  }
  if (closing) {
    strike(0, .093, 176, .12, .22);
    strike(.009, .255, 87, .23, .12);
    strike(.014, .054, 828, .095, .32);
    strike(.046, .068, 397, .045, .13);
  } else {
    strike(0, .045, 1170, .08, .24);
    strike(.032, .068, 568, .135, .28);
    strike(.038, .135, 164, .09, .12);
    strike(.083, .055, 830, .03, .065);
  }
  return buffer;
}

/** Dos búferes mono para toda la flota, una sola fuente para la puerta del jugador. */
export class CarDoorAudio {
  play({ ctx, out }, car, action, listener, camera) {
    if (this.current?.car === car && this.current.action === action) return false;
    // Si el conductor cruzó al otro asiento, la hoja activa lleva la manija opuesta.
    const passenger = car.puerta && car.puerta.lado !== car.vehicle?.driverDoor?.side;
    const point = passenger ? car.puerta.tirador(car.position.clone()) : car.driverDoorHandle?.() ?? car.position;
    const distance = point && listener ? Math.hypot(point.x - listener.x, (point.y ?? 0) - (listener.y ?? 0), point.z - listener.z) : 0;
    if (!(distance < 16)) return false;
    const closing = action === 'close';
    const size = Math.min(1, Math.max(0, ((car.length ?? 4.25) - 3.4) / 1.8));
    const buffer = this[action] ??= doorBuffer(ctx, closing);
    const source = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner?.();
    source.buffer = buffer;
    // La puerta de un carro grande responde más grave y tarda más en apagarse.
    if (source.playbackRate) source.playbackRate.value = closing ? 1.11 - .23 * size : 1.06 - .12 * size;
    gain.gain.value = (.88 + .16 * size) * Math.min(1, (16 - distance) / 14) ** 2;
    source.connect(pan ?? gain);
    if (pan) {
      pan.pan.value = voicePan(listener, camera, point) * 1.4;
      pan.connect(gain);
    }
    gain.connect(out);
    this.stop();
    source.onended = () => {
      source.onended = null;
      source.disconnect();
      pan?.disconnect();
      gain.disconnect();
      if (this.current?.source === source) this.current = null;
    };
    this.current = { car, action, source };
    try { source.start(ctx.currentTime); }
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
