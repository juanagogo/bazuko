import { azarDeVoces } from './voces/azar.js';

const unit = n => Math.min(1, Math.max(0, n));

// Una sola toma de banda ancha compartida por las llantas y el escape de aire.
// La componente grave es la vibración del caucho. El filtro de cada rueda deja
// pasar más del siseo agudo al acercarse o encontrar asfalto mojado.
function roadNoise(ctx) {
  const rate = 16000;
  const buffer = ctx.createBuffer(1, 28800, rate);
  const data = buffer.getChannelData(0), random = azarDeVoces(0x7a331);
  let rubber = 0, low = 0, rough = 0;
  for (let i = 0; i < data.length; i++) {
    const noise = 2 * random() - 1;
    rubber += .27 * (noise - rubber);
    low += .036 * (rubber - low);
    rough += .003 * (noise - rough);
    data[i] = (rubber - low + .19 * (noise - rubber)) * (1 + rough * 3);
  }
  return buffer;
}

// El lado se mide respecto a la vista, sin mover el listener global de Howler.
function balance(entry, camera) {
  const e = camera?.matrixWorld?.elements;
  if (!e) return 0;
  const right = Math.hypot(e[0], e[2]);
  return right > .001 ? .82 * (entry.roadX * e[0] + entry.roadZ * e[2]) / (right * Math.max(2, entry.roadDistance)) : 0;
}

function release(voice) {
  voice.source.onended = null;
  voice.source.disconnect();
  voice.filter.disconnect();
  voice.pan?.disconnect();
  voice.gain.disconnect();
}

function stopVoice(voice) {
  voice.source.stop();
  release(voice);
}

/** Dos rodaduras civiles como máximo y un soplo breve al detenerse el bus.
 * Los motores y los pitos conservan sus rutas de Howler sin paneo. */
export class PassingTraffic {
  constructor(fx) {
    this.fx = fx;
    this.active = new Map();
    this.enabled = true;
    this.unavailable = false;
    this.wetness = 0;
  }

  begin() {
    this.first = this.second = this.brake = null;
    if (this.vent) this.vent.near = false;
  }

  offer(entry, state, listener) {
    const { source, car, bus } = entry;
    if (this.vent?.car === car && entry.voiceDistance < 24) this.vent.near = true;
    const stopped = bus && state.airReady && source.speed < .2;
    if (bus && source.speed > 2) state.airReady = true;
    if (stopped) state.airReady = false;
    if (!stopped && (source.speed < 1 || entry.voiceDistance > (bus ? 32 : 18))) return;
    let x = car.position.x - listener.x, z = car.position.z - listener.z;
    if (bus && car.length) {
      // El eje largo del articulado va de −Z a +Z local. Junto al extremo
      // de la carrocería se oye el juego de ruedas más próximo.
      const yaw = car.group?.rotation?.y ?? 0;
      const sx = Math.sin(yaw), sz = Math.cos(yaw), axle = car.length * .38;
      const along = Math.max(-axle, Math.min(axle, x * sx + z * sz));
      x -= sx * along;
      z -= sz * along;
    }
    entry.roadX = x;
    entry.roadZ = z;
    const distance = entry.roadDistance = bus ? Math.hypot(x, z, (car.position.y ?? 0) - (listener.y ?? 0)) : entry.voiceDistance;
    entry.roadPhase = state.phase;
    if (stopped) {
      if (distance < 15 && (!this.brake || distance < this.brake.roadDistance)) this.brake = entry;
      return;
    }
    const heavy = bus || car.kind === 'buseta';
    const near = unit(1 - (distance - 2) / (bus ? 22 : 16));
    const moving = unit((source.speed - 1) / (bus ? 4 : 11));
    entry.roadGain = near * near * moving * (heavy ? .2 : .16);
    const playing = this.active.has(car);
    if (entry.roadGain < (playing ? .002 : .004)) return;
    entry.roadRate = state.doppler * ((heavy ? .62 : .78) + .34 * moving);
    entry.brightness = (.42 + .58 * near) * (1150 + 1400 * moving + 2700 * this.wetness);
    // Una diferencia pequeña entre carriles no debe intercambiar las voces cada cuadro.
    entry.score = entry.roadGain * (playing ? 1.2 : 1);
    if (!this.first || entry.score > this.first.score) {
      this.second = this.first;
      this.first = entry;
    } else if (!this.second || entry.score > this.second.score) this.second = entry;
  }

  _start(entry, camera, loop) {
    const fx = this.fx();
    if (!fx?.ctx.createBuffer || !fx.ctx.createBiquadFilter) return null;
    const { ctx, out } = fx;
    this.buffer ??= roadNoise(ctx);
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    const pan = ctx.createStereoPanner?.();
    source.buffer = this.buffer;
    source.loop = loop;
    source.playbackRate.value = loop ? entry.roadRate : 1.24;
    filter.type = loop ? 'lowpass' : 'bandpass';
    filter.frequency.value = loop ? entry.brightness : 1750;
    filter.Q.value = loop ? 0 : .65;
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(pan ?? gain);
    if (pan) {
      pan.pan.value = balance(entry, camera);
      pan.connect(gain);
    }
    gain.connect(out);
    const voice = { source, filter, pan, gain, ctx };
    const t = ctx.currentTime;
    if (loop) {
      source.start(t, entry.roadPhase * this.buffer.duration);
      this.active.set(entry.car, voice);
    } else {
      voice.car = entry.car;
      const peak = .23 * ((15 - entry.roadDistance) / 13) ** 2;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(peak, t + .02);
      gain.gain.exponentialRampToValueAtTime(.0001, t + .52);
      filter.frequency.exponentialRampToValueAtTime(820, t + .48);
      source.onended = () => { release(voice); this.vent = null; };
      source.start(t);
      source.stop(t + .53);
      this.vent = voice;
    }
    return voice;
  }

  _roll(entry, camera, crowd) {
    if (!entry) return;
    const voice = this.active.get(entry.car) ?? this._start(entry, camera, true);
    if (!voice) return;
    const t = voice.ctx.currentTime;
    // La automatización interpola entre muestras de posición sin escalones audibles.
    if (t < voice.next) return;
    voice.next = t + 1 / 40;
    voice.gain.gain.setTargetAtTime(entry.roadGain * (1 + .28 * this.wetness) * crowd, t, .036);
    voice.source.playbackRate.setTargetAtTime(entry.roadRate, t, .048);
    voice.filter.frequency.setTargetAtTime(entry.brightness, t, .048);
    voice.pan?.pan.setTargetAtTime(balance(entry, camera), t, .034);
  }

  mix(camera, crowd) {
    if (!this.first && !this.brake && !this.vent && !this.active.size) return;
    if (this.vent && !this.vent.near) { stopVoice(this.vent); this.vent = null; }
    for (const [car, voice] of this.active) {
      if (car === this.first?.car || car === this.second?.car) continue;
      this.active.delete(car);
      // En relevos se conserva el ruido y se interpola la nueva posición.
      // Así no hay un corte en seco ni se abren fuentes extra al cruzarse.
      const next = this.active.has(this.first?.car) ? this.second : this.first;
      if (next && !this.active.has(next.car)) this.active.set(next.car, voice);
      else stopVoice(voice);
    }
    try {
      this._roll(this.first, camera, crowd);
      this._roll(this.second, camera, crowd);
      if (this.brake && !this.vent) this._start(this.brake, camera, false);
    } catch {
      // Un navegador sin los nodos necesarios conserva los motores de Howler.
      this.stop();
      this.unavailable = true;
    }
  }

  stop() {
    this.begin();
    for (const voice of this.active.values()) stopVoice(voice);
    this.active.clear();
    if (this.vent) { stopVoice(this.vent); this.vent = null; }
  }
}
