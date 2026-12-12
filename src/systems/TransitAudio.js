import { azarDeVoces } from './voces/azar.js';

const RATE = 16000, DURATION = 5.4, LOOP = 2.4;
const TAU = 2 * Math.PI;
const unit = x => Math.min(1, Math.max(0, x));
const ramp = x => { const u = unit(x); return u * u * (3 - 2 * u); };

// Pequeñas resonancias de la carrocería, el carril o el altavoz del salón.
function strike(left, right, at, duration, hz, level, pan, metal) {
  const start = Math.round(at * RATE), size = Math.round(duration * RATE);
  const step = TAU * hz / RATE;
  for (let i = 0; i < size; i++) {
    const t = i / size, phase = i * step;
    const partial = Math.sin(phase * (metal ? 2.71 : 1.63)) + .47 * Math.sin(phase * 4.18);
    const y = level * Math.min(1, i / 25) * (1 - t) ** 3 * (Math.sin(phase) + .66 * (1 - t) * partial);
    left[start + i] += y * (1 - pan);
    right[start + i] += y * (1 + pan);
  }
}

// Dos canales desde dentro del vehículo. El suelo vibra en el centro y los
// cristales de cada costado añaden ruido independiente, sin panners por rueda.
function motion(ctx, metro) {
  const random = azarDeVoces(metro ? 0x6221 : 0xb12);
  const length = RATE * LOOP, overlap = RATE * .06;
  const buffer = ctx.createBuffer(2, length, RATE);
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  let frame = 0, glassL = 0, glassR = 0, low = 0;
  for (let i = 0; i < length + overlap; i++) {
    const t = i / RATE, white = random() * 2 - 1;
    frame += .085 * (white - frame);
    low += .012 * (frame - low);
    glassL += .46 * (random() * 2 - 1 - glassL);
    glassR += .46 * (random() * 2 - 1 - glassR);
    const jitter = .032 * Math.sin(39 * t) + .12 * frame;
    const p = TAU * (metro ? 85 : 55) * t + jitter + .31 * Math.sin(12.8 * t);
    const motor = metro
      ? .019 * Math.sin(p) + .012 * Math.sin(3 * p) + .008 * Math.sin(9 * p + 1.2 * frame)
      : .038 * Math.sin(p) + .024 * Math.sin(2 * p + .6) + .016 * Math.sin(3 * p);
    const base = motor + (frame - low) * (metro ? .236 : .176);
    const hiss = (metro ? .054 : .043) * (1 + .21 * Math.sin(8 * t) + .26 * frame);
    // Fundir las muestras alrededor del empalme evita un clic al repetir.
    const index = i % length, weight = index < overlap ? ramp(index / overlap) : 1;
    const a = base + glassL * hiss, b = base + glassR * hiss;
    if (i < length) { left[index] = a; right[index] = b; }
    else {
      left[index] += (a - left[index]) * (1 - weight);
      right[index] += (b - right[index]) * (1 - weight);
    }
  }
  if (metro) {
    for (const [t, pan] of [[.18, -.31], [.97, .21], [1.76, -.19]]) {
      for (const delta of [0, .131]) {
        const gain = delta ? .76 : 1;
        strike(left, right, t + delta, .237, 113, .092 * gain, pan, false);
        strike(left, right, t + delta, .083, 721, .046 * gain, pan, true);
      }
    }
  } else {
    for (const [t, pan] of [[.26, .25], [.86, -.28], [1.79, .34]]) {
      strike(left, right, t, .24, 76, .085, pan, false);
      for (let j = 0; j < 4; j++) {
        strike(left, right, t + .014 + .037 * j, .07, 374 + 53 * random(), .051 * (1 - j * .18), pan, true);
      }
    }
  }
  return buffer;
}

// Avisos a tiempo de viaje. Cambiar la velocidad de las ruedas no afina la
// campana. El freno neumático queda a la derecha, junto a la puerta del B12.
function cabin(ctx, metro) {
  const buffer = ctx.createBuffer(2, RATE * DURATION, RATE);
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  const random = azarDeVoces(0x71e);
  const notes = metro ? [[3.28, 659.25], [3.53, 987.77], [3.8, 880]] : [[3.52, 1046.5], [3.74, 784]];
  for (const [at, hz] of notes) {
    strike(left, right, at, metro ? .78 : .42, hz, .081, -.18, metro);
    strike(left, right, at + .028, .43, hz * 1.001, .027, .32, metro);
  }
  if (metro) {
    // Al frenar baja el tono eléctrico y se oye el roce alto de las ruedas.
    let phase = 0;
    for (let i = 0; i < RATE * 1.21; i++) {
      const t = i / RATE, edge = ramp(t / .47) * ramp((1.21 - t) / .55);
      phase += TAU / RATE * (882 - t * 417 + 39 * (random() - .5));
      const sample = .017 * edge * (Math.sin(phase) + .41 * Math.sin(phase * 2.12));
      left[4 * RATE + i] += sample;
      right[4 * RATE + i] += sample * .68;
    }
  } else {
    for (const [at, length, level] of [[1.39, .28, .051], [4.65, .66, .109]]) {
      const start = Math.round(at * RATE);
      let low = 0, high = 0;
      for (let i = 0; i < RATE * length; i++) {
        const u = i / (RATE * length);
        high += (.84 - .47 * u) * (random() * 2 - 1 - high);
        low += .25 * (high - low);
        const sample = level * (high - low) * ramp(u * 9) * (1 - u) ** 2;
        left[start + i] += sample * .66;
        right[start + i] += sample;
      }
    }
    strike(left, right, 1.51, .21, 83, .073, -.21, false);
    strike(left, right, 4.64, .15, 235, .058, .3, true);
  }
  return buffer;
}

export class TransitAudio {
  constructor(audio) {
    this.audio = audio;
    this.buffers = new Map();
    this.current = null;
  }

  _start(kind, time) {
    this.audio._activeTransit?.stop(true);
    const fx = this.audio?._fx?.('traffic', 'transit');
    if (!fx) return;
    const { ctx, out } = fx;
    const metro = kind === 'metro';
    if (!this.buffers.has(kind)) this.buffers.set(kind, { roll: motion(ctx, metro), cabin: cabin(ctx, metro) });
    const data = this.buffers.get(kind);
    const roll = ctx.createBufferSource(), cues = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter(), gain = ctx.createGain(), level = ctx.createGain();
    roll.loop = true;
    roll.buffer = data.roll;
    cues.buffer = data.cabin;
    filter.type = 'lowpass';
    filter.Q.value = 0;
    level.gain.value = 0;
    roll.connect(filter);
    filter.connect(gain);
    gain.connect(level);
    cues.connect(level);
    level.connect(out);
    this.audio._activeTransit = this;
    this.current = { ctx, kind, roll, cues, filter, gain, level, time, next: 0, limit: 0, announced: false };
    roll.onended = () => {
      roll.onended = null;
      roll.disconnect(); cues.disconnect(); filter.disconnect(); gain.disconnect(); level.disconnect();
      if (this.current?.roll === roll) {
        this.current = null;
        if (this.audio._activeTransit === this) this.audio._activeTransit = null;
      }
    };
    roll.start(ctx.currentTime, time % LOOP);
  }

  update(kind, time, speed, wetness = 0) {
    const audio = this.audio;
    if ((kind !== 'b12' && kind !== 'metro') || !(time >= 0 && time < DURATION)
      || !audio?._paused || audio.muted || !audio.volume || !audio.getMix('traffic')
      || globalThis.document?.hidden || audio.howler?.ctx?.state !== 'running') return this.stop();
    try {
      if (this.current && (kind !== this.current.kind || time < this.current.time ||
        this.current.ctx !== audio.howler.ctx)) this.stop(true);
      if (this.failed === audio.howler.ctx) return;
      if (!this.current) this._start(kind, time);
      const v = this.current;
      if (!v) return;
      v.time = time;
      const now = v.ctx.currentTime;
      if (now < v.next) return;
      const metro = kind === 'metro', moving = unit(speed / (metro ? 15 : 13)), wet = unit(wetness);
      // El reloj de audio sigue durante un cuadro largo de carga y la vista
      // avanza como máximo 100 ms. Reajustar el corte de seguridad solo si se
      // desfasan. La llegada o el salto siguen deteniendo las dos fuentes.
      const arrival = now + DURATION - time;
      if (arrival + .33 > v.limit) {
        v.limit = arrival + .5;
        v.roll.stop(v.limit);
      }
      // El inicio del búfer de avisos es silencio. Tomar la referencia del
      // viaje cerca del primer sonido evita adelantarlo al cargar la cabina.
      if (!v.announced && time >= (metro ? 3 : 1.1)) {
        v.cues.start(now, time);
        v.announced = true;
      }
      const shift = metro ? 0 : ramp((time - 1.36) / .19);
      const rate = metro ? .51 + .55 * moving : .78 + .46 * moving - .21 * shift;
      const volume = (.47 + .53 * moving) * (1 - 1.15 * shift * (1 - shift)) * (1 + wet * .09);
      const cutoff = 1350 + 2170 * moving + wet * (metro ? 860 : 2350);
      if (!v.next) {
        v.roll.playbackRate.value = rate;
        v.filter.frequency.value = cutoff;
        v.gain.gain.value = volume;
      } else {
        v.roll.playbackRate.setTargetAtTime(rate, now, metro ? .16 : .083);
        v.filter.frequency.setTargetAtTime(cutoff, now, .13);
        v.gain.gain.setTargetAtTime(volume, now, .064);
      }
      v.level.gain.setTargetAtTime(ramp((DURATION - time) / .38), now, .037);
      v.next = now + 1 / 35;
    } catch {
      this.failed = audio.howler.ctx;
      this.stop(true);
    } // Un contexto limitado no interrumpe el recorrido.
  }

  stop(immediate = false) {
    const v = this.current;
    if (!v) return;
    this.current = null;
    if (this.audio._activeTransit === this) this.audio._activeTransit = null;
    const { ctx, roll, cues, level } = v;
    const fade = !immediate && ctx.state === 'running' && !globalThis.document?.hidden && !this.audio.muted && this.audio.volume > 0;
    const now = ctx.currentTime, end = now + (fade ? .024 : 0);
    if (fade) {
      level.gain.setTargetAtTime(0, now, .004);
      this.audio._transitReleaseAt = end;
      this.audio._transitBus?.gain.setValueAtTime(0, end);
    }
    try {
      roll.stop(end);
      if (v.announced) cues.stop(end);
    } catch { roll.onended?.(); return; }
    if (!fade) roll.onended?.();
  }
}
